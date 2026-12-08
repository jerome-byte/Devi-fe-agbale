"""Relance par appel WhatsApp d'un vocal non écouté.

1. Dès que la famille écrit (fenêtre de 24 h ouverte), le backend lui demande
   l'autorisation de l'appeler. Sa réponse arrive par le webhook.
2. Un vocal toujours pas écouté `RELANCE_APPEL_DELAI_H` heures après l'envoi est
   relancé par un appel, en journée, une fois par vocal et une fois par jour au plus
   par numéro.
3. Pendant l'appel : silence jusqu'au décroché, puis le vocal deux fois, puis le
   backend raccroche. Si la famille a décroché, le vocal passe à « écouté ».

Les connexions WebRTC vivent dans ce processus : un seul worker uvicorn.
"""

import asyncio
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol

from psycopg_pool import AsyncConnectionPool

from .catalogue import AudioIntrouvable, Catalogue
from .config import Settings, condition_destinataire
from .reponses import EvenementAppel, PermissionAppel
from .webrtc import Session, decouper
from .whatsapp import (
    PERMISSION_APPEL_ABSENTE,
    PERMISSION_APPEL_LIMITE,
    PERMISSION_APPEL_PERMANENTE,
    ErreurWhatsApp,
)

log = logging.getLogger("devi.relance")

# Au-delà, l'appel est coupé même si le vocal n'est pas fini (sonnerie sans réponse comprise).
DUREE_MAX_S = 180

# Messages qui terminent un échange : jamais relancés.
SANS_RELANCE = ["reponse_vient", "reponse_empechement"]


class Telephonie(Protocol):
    async def appeler(self, telephone: str, sdp: str, opaque: str) -> str: ...

    async def raccrocher(self, call_id: str) -> None: ...

    async def demander_permission_appel(self, telephone: str, texte: str) -> str: ...


class Appels:
    """Appels en cours de ce processus, par identifiant WhatsApp de l'appel."""

    def __init__(self, telephonie: Telephonie, serveurs_stun: list[str]):
        self.telephonie = telephonie
        self.serveurs_stun = serveurs_stun
        self.sessions: dict[str, Session] = {}
        self._minuteries: dict[str, asyncio.Task] = {}

    async def lancer(self, telephone: str, chemin: Path, opaque: str) -> str:
        session = await Session.ouvrir(decouper(chemin), self.serveurs_stun)
        try:
            call_id = await self.telephonie.appeler(telephone, session.offre, opaque)
        except Exception:
            await session.fermer()
            raise
        self.sessions[call_id] = session
        self._minuteries[call_id] = asyncio.create_task(self._raccrocher_a_la_fin(call_id, session))
        return call_id

    async def _raccrocher_a_la_fin(self, call_id: str, session: Session) -> None:
        try:
            await asyncio.wait_for(session.piste.terminee.wait(), DUREE_MAX_S)
        except TimeoutError:
            log.info("appel %s : durée maximale atteinte", call_id)
        await self.raccrocher(call_id)

    async def connecter(self, call_id: str, sdp: str) -> None:
        if session := self.sessions.get(call_id):
            await session.repondre(sdp)

    def decroche(self, call_id: str) -> None:
        if session := self.sessions.get(call_id):
            session.piste.demarrer()

    async def raccrocher(self, call_id: str) -> None:
        if call_id not in self.sessions:
            return
        try:
            await self.telephonie.raccrocher(call_id)
        except ErreurWhatsApp as e:
            # Appel déjà terminé côté famille : rien à facturer de plus.
            log.info("appel %s : raccrochage refusé (%s)", call_id, e)
        await self.terminer(call_id)

    async def terminer(self, call_id: str) -> None:
        session = self.sessions.pop(call_id, None)
        minuterie = self._minuteries.pop(call_id, None)
        if minuterie and minuterie is not asyncio.current_task():
            minuterie.cancel()
        if session:
            await session.fermer()

    async def fermer(self) -> None:
        for call_id in list(self.sessions):
            await self.raccrocher(call_id)


# ---------- Autorisations d'appel ----------------------------------------------

# Fenêtre ouverte, autorisation absente ou expirée, pas de demande depuis 7 jours
# (30 jours après un refus). WhatsApp limite à 1 demande par 24 h et 2 par 7 jours.
SQL_PERMISSIONS_A_DEMANDER = r"""
select w.phone
from whatsapp_contacts w
where w.last_inbound_at > now() - interval '23 hours 55 minutes'
  and (w.call_permission is null
       or (w.call_permission = 'temporary' and w.call_permission_expires_at <= now())
       or (w.call_permission = 'rejected' and w.call_permission_requested_at < now() - interval '30 days'))
  and (w.call_permission_requested_at is null or w.call_permission_requested_at < now() - interval '7 days')
  and exists (select 1 from guardians g join children c on c.id = g.child_id
               where regexp_replace(g.phone, '\D', '', 'g') = w.phone
                 and DESTINATAIRE)
limit 20
""".replace("DESTINATAIRE", condition_destinataire("w.phone", "c.is_demo"))

SQL_PERMISSION_DEMANDEE = """
update whatsapp_contacts set call_permission_requested_at = now() where phone = %(tel)s
"""

SQL_PERMISSION = """
insert into whatsapp_contacts (phone, call_permission, call_permission_expires_at)
values (%(tel)s, %(permission)s, %(expiration)s)
on conflict (phone) do update
set call_permission = excluded.call_permission, call_permission_expires_at = excluded.call_permission_expires_at
"""


async def demander_permissions(pool: AsyncConnectionPool, telephonie: Telephonie, settings: Settings) -> int:
    async with pool.connection() as conn:
        lignes = await (
            await conn.execute(SQL_PERMISSIONS_A_DEMANDER, settings.params_destinataires)
        ).fetchall()
    demandes = 0
    for ligne in lignes:
        telephone = ligne["phone"]
        try:
            await telephonie.demander_permission_appel(telephone, settings.appel_permission_texte)
            demandes += 1
        except ErreurWhatsApp as e:
            if e.code == PERMISSION_APPEL_PERMANENTE:
                await enregistrer_permission(pool, PermissionAppel(telephone, acceptee=True, permanente=True))
                continue
            if e.code != PERMISSION_APPEL_LIMITE:
                log.warning("autorisation d'appel non demandée à %s : %s", telephone, e)
                continue
        async with pool.connection() as conn:
            await conn.execute(SQL_PERMISSION_DEMANDEE, {"tel": telephone})
    return demandes


async def enregistrer_permission(pool: AsyncConnectionPool, permission: PermissionAppel) -> None:
    if not permission.acceptee:
        valeur, expiration = "rejected", None
    elif permission.permanente:
        valeur, expiration = "permanent", None
    else:
        valeur = "temporary"
        expiration = datetime.fromtimestamp(permission.expiration, UTC) if permission.expiration else None
    async with pool.connection() as conn:
        await conn.execute(
            SQL_PERMISSION, {"tel": permission.telephone, "permission": valeur, "expiration": expiration}
        )
    log.info("autorisation d'appel de %s : %s", permission.telephone, valeur)


# ---------- Relance ------------------------------------------------------------

# Vocal envoyé, pas écouté, jamais relancé, envoyé il y a entre `delai` et `delai + 24` heures.
SQL_A_RELANCER = r"""
select m.id, m.template_code, g.chiffres, c.first_name, hc.name as centre
from messages m
join children c on c.id = m.child_id
left join health_centers hc on hc.id = c.center_id
join lateral (
  select regexp_replace(g.phone, '\D', '', 'g') as chiffres from guardians g
  where (m.guardian_id is not null and g.id = m.guardian_id)
     or (m.guardian_id is null and g.child_id = m.child_id and g.is_primary)
  limit 1
) g on true
join whatsapp_contacts w on w.phone = g.chiffres
where m.status in ('sent', 'delivered')
  and not m.is_simulated
  and m.called_at is null
  and m.template_code <> all(%(exclus)s::text[])
  and m.sent_at <= now() - make_interval(hours => %(delai_h)s)
  and m.sent_at >= now() - make_interval(hours => %(delai_h)s + 24)
  and (w.call_permission = 'permanent'
       or (w.call_permission = 'temporary' and w.call_permission_expires_at > now()))
  and (w.last_call_at is null or w.last_call_at < now() - interval '20 hours')
  and DESTINATAIRE
  and m.id <> all(%(deja_vus)s::uuid[])
order by m.sent_at
limit 1
for update of m skip locked
""".replace("DESTINATAIRE", condition_destinataire("g.chiffres", "c.is_demo"))

SQL_APPEL_LANCE = """
update messages set call_id = %(call_id)s, called_at = now(), call_status = 'initiated', call_error = null
where id = %(id)s
"""

SQL_APPEL_ECHEC = """
update messages set called_at = now(), call_status = 'failed', call_error = %(erreur)s where id = %(id)s
"""

SQL_DERNIER_APPEL = """
update whatsapp_contacts set last_call_at = now() where phone = %(tel)s
"""

SQL_PERMISSION_PERDUE = """
update whatsapp_contacts set call_permission = null, call_permission_expires_at = null where phone = %(tel)s
"""


@dataclass
class RapportRelance:
    permissions_demandees: int = 0
    appels: int = 0
    echecs: int = 0
    details: list[dict] = field(default_factory=list)


def heure_d_appel(settings: Settings, maintenant: datetime | None = None) -> bool:
    heure = (maintenant or datetime.now(UTC)).hour
    return settings.appel_heure_debut <= heure < settings.appel_heure_fin


async def relancer_lot(
    pool: AsyncConnectionPool,
    catalogue: Catalogue,
    appels: Appels,
    settings: Settings,
    delai_h: int | None = None,
    maximum: int = 20,
) -> RapportRelance:
    rapport = RapportRelance()
    rapport.permissions_demandees = await demander_permissions(pool, appels.telephonie, settings)
    if delai_h is None and not heure_d_appel(settings):
        return rapport

    params = {
        "exclus": SANS_RELANCE,
        "delai_h": settings.relance_appel_delai_h if delai_h is None else delai_h,
        **settings.params_destinataires,
    }
    deja_vus: list = []
    for _ in range(maximum):
        if len(appels.sessions) >= settings.appels_simultanes_max:
            break
        async with pool.connection() as conn, conn.transaction():
            ligne = await (await conn.execute(SQL_A_RELANCER, {**params, "deja_vus": deja_vus})).fetchone()
            if ligne is None:
                break
            deja_vus.append(ligne["id"])
            detail = {"id": str(ligne["id"]), "code": ligne["template_code"]}
            try:
                audio = catalogue.resoudre(ligne["template_code"], ligne["first_name"], ligne["centre"])
                call_id = await appels.lancer(ligne["chiffres"], audio.chemin, str(ligne["id"]))
            except (AudioIntrouvable, ErreurWhatsApp) as e:
                await conn.execute(SQL_APPEL_ECHEC, {"id": ligne["id"], "erreur": str(e)})
                if isinstance(e, ErreurWhatsApp) and e.code == PERMISSION_APPEL_ABSENTE:
                    await conn.execute(SQL_PERMISSION_PERDUE, {"tel": ligne["chiffres"]})
                rapport.echecs += 1
                rapport.details.append({**detail, "resultat": "échec", "erreur": str(e)})
                log.warning("relance du message %s par appel : %s", ligne["id"], e)
                continue
            await conn.execute(SQL_APPEL_LANCE, {"id": ligne["id"], "call_id": call_id})
            await conn.execute(SQL_DERNIER_APPEL, {"tel": ligne["chiffres"]})
            rapport.appels += 1
            rapport.details.append({**detail, "resultat": "appel", "call_id": call_id})
            log.info("message %s (%s) relancé par l'appel %s", ligne["id"], ligne["template_code"], call_id)
    return rapport


# ---------- Événements des appels (webhook « calls ») --------------------------

SQL_ETAT_APPEL = """
update messages set call_status = %(etat)s
where call_id = %(call_id)s and call_status in ('initiated', 'ringing')
"""

# Décroché (durée connue) : la famille a entendu le vocal.
SQL_FIN_APPEL = """
update messages
set call_status = case
      when %(duree)s::int > 0 then 'completed'
      when %(echec)s then 'failed'
      when call_status = 'rejected' then 'rejected'
      else 'unanswered'
    end,
    call_duration_s = %(duree)s::int,
    call_error = coalesce(%(erreur)s, call_error),
    status = case when %(duree)s::int > 0 and status in ('sent', 'delivered') then 'listened' else status end
where call_id = %(call_id)s
"""


async def traiter_evenement_appel(pool: AsyncConnectionPool, appels: Appels, ev: EvenementAppel) -> None:
    match ev.evenement:
        case "connect" if ev.sdp:
            await appels.connecter(ev.call_id, ev.sdp)
        case "ringing" | "accepted" | "rejected":
            if ev.evenement == "accepted":
                appels.decroche(ev.call_id)
            async with pool.connection() as conn:
                await conn.execute(SQL_ETAT_APPEL, {"call_id": ev.call_id, "etat": ev.evenement})
            if ev.evenement == "rejected":
                await appels.terminer(ev.call_id)
        case "terminate":
            await appels.terminer(ev.call_id)
            async with pool.connection() as conn:
                await conn.execute(
                    SQL_FIN_APPEL,
                    {"call_id": ev.call_id, "duree": ev.duree or 0, "echec": ev.echec, "erreur": ev.erreur},
                )
            log.info("appel %s terminé (%s s)", ev.call_id, ev.duree or 0)
