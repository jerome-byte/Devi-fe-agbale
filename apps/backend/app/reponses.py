"""Étape 3 du circuit : ce que WhatsApp renvoie au webhook.

- Réponse de la famille « 1 » / « 2 » à `manque_3j` : enregistrée sur la ligne MISSED_3,
  puis `reponse_vient` ou `reponse_empechement` est mis en file d'envoi.
- Réponse « 1 » / « 2 » à « Avez-vous pu le faire ? » (NUTRITION_SUIVI, conseil nutrition de
  la semaine) : enregistrée sur ce message, sans message en retour ni alerte.
- Réponse « 0 » : la famille ne veut plus recevoir les annonces de masse (désabonnement,
  sql/19_annonces.sql). Les rappels de vaccins de son enfant continuent.
- Retour sur un vocal d'information (« J'ai compris », « J'ai une question »,
  « J'ai besoin d'aide ») : enregistré sur le message ; une question ou une demande
  d'aide crée une demande pour l'agent du centre de l'enfant (`family_requests`).
- Accusés (distribué, lu, échec) : mettent à jour le statut de la ligne.
- Tout message reçu, quel qu'il soit, ouvre la fenêtre de 24 h de ce numéro.
- Réponse à la demande d'autorisation d'appel, et événements des appels
  (connexion, sonnerie, décroché, fin) : traités par `relance.py`.
"""

import hashlib
import hmac
import logging
from dataclasses import dataclass, field

from psycopg_pool import AsyncConnectionPool

from .catalogue import REPONSES, RETOURS, normaliser
from .config import chiffres

log = logging.getLogger("devi.reponses")


@dataclass(frozen=True)
class Reponse:
    telephone: str
    cle: int
    contexte: str | None = None  # id WhatsApp du message auquel la famille répond


@dataclass(frozen=True)
class Retour:
    telephone: str
    retour: str  # compris | question | aide
    contexte: str | None = None  # id WhatsApp du message à boutons


@dataclass(frozen=True)
class PermissionAppel:
    telephone: str
    acceptee: bool
    permanente: bool = False
    expiration: int | None = None  # secondes, autorisation temporaire seulement


@dataclass(frozen=True)
class EvenementAppel:
    call_id: str
    evenement: str  # connect | ringing | accepted | rejected | terminate
    sdp: str | None = None  # réponse SDP (connect)
    echec: bool = False  # terminate : FAILED
    duree: int | None = None  # terminate : secondes, seulement si la famille a décroché
    erreur: str | None = None


@dataclass(frozen=True)
class Accuse:
    wa_message_id: str
    statut: str  # statut de notre table messages
    erreur: str | None = None


@dataclass
class Evenements:
    reponses: list[Reponse] = field(default_factory=list)
    retours: list[Retour] = field(default_factory=list)
    accuses: list[Accuse] = field(default_factory=list)
    permissions: list[PermissionAppel] = field(default_factory=list)
    appels: list[EvenementAppel] = field(default_factory=list)
    # Numéro -> horodatage (secondes) de son dernier message dans ce lot
    entrants: dict[str, int] = field(default_factory=dict)
    # Numéros qui ont écrit « carnet » : ils reçoivent le lien de l'espace famille (famille.py).
    demandes_carnet: list[str] = field(default_factory=list)


IDS_RETOUR = {i for i, _ in RETOURS}
# Demandes transmises à l'agent du centre ; « compris » est seulement enregistré.
DEMANDES = {"question", "aide"}

# Mots qui demandent le lien de l'espace famille, une fois normalisés (« ɖevi ƒe agbalẽ » devient
# « evi e agbale » : ɖ et ƒ n'ont pas de forme sans accent).
MOTS_CARNET = {"carnet", "agbale", "devi fe agbale", "evi e agbale", "lien"}

# Statuts WhatsApp -> statuts de la table messages (Cherif)
STATUTS = {"sent": "sent", "delivered": "delivered", "read": "listened", "played": "listened", "failed": "failed"}


def signature_valide(secret: str, corps: bytes, entete: str | None) -> bool:
    if not entete or not entete.startswith("sha256="):
        return False
    attendu = hmac.new(secret.encode(), corps, hashlib.sha256).hexdigest()
    return hmac.compare_digest(attendu, entete.removeprefix("sha256="))


def _valeur(message: dict) -> str:
    """Identifiant du bouton touché, ou texte tapé."""
    match message.get("type"):
        case "interactive":
            valeur = message.get("interactive", {}).get("button_reply", {}).get("id")
        case "button":
            valeur = message.get("button", {}).get("payload") or message.get("button", {}).get("text")
        case "text":
            valeur = message.get("text", {}).get("body")
        case _:
            valeur = None
    return (valeur or "").strip()


def _erreurs(objet: dict) -> str | None:
    erreurs = objet.get("errors") or []
    return "; ".join(e.get("title") or e.get("message", "") for e in erreurs) or None


def _permission(telephone: str, reponse: dict) -> PermissionAppel:
    expiration = reponse.get("expiration_timestamp")
    return PermissionAppel(
        telephone,
        acceptee=reponse.get("response") == "accept",
        permanente=bool(reponse.get("is_permanent")),
        expiration=int(expiration) if expiration else None,
    )


def _appel(appel: dict) -> EvenementAppel | None:
    match appel.get("event"):
        case "connect":
            return EvenementAppel(appel["id"], "connect", sdp=appel.get("session", {}).get("sdp"))
        case "terminate":
            return EvenementAppel(
                appel["id"],
                "terminate",
                echec=str(appel.get("status", "")).upper() == "FAILED",
                duree=int(appel["duration"]) if appel.get("duration") is not None else None,
                erreur=_erreurs(appel),
            )
    return None


def lire_evenements(payload: dict) -> Evenements:
    ev = Evenements()
    for entree in payload.get("entry", []):
        for changement in entree.get("changes", []):
            valeur = changement.get("value", {})
            for message in valeur.get("messages", []):
                telephone = chiffres(message.get("from", ""))
                if telephone:
                    horodatage = int(message.get("timestamp") or 0)
                    ev.entrants[telephone] = max(ev.entrants.get(telephone, 0), horodatage)
                interactif = message.get("interactive", {})
                if interactif.get("type") == "call_permission_reply":
                    ev.permissions.append(_permission(telephone, interactif.get("call_permission_reply", {})))
                    continue
                bouton = _valeur(message)
                contexte = message.get("context", {}).get("id")
                if bouton in ("0", "1", "2"):
                    # Boutons 1 / 2 d'une question, chiffre tapé, ou 0 (désabonnement des annonces).
                    ev.reponses.append(Reponse(telephone, int(bouton), contexte))
                elif message.get("type") == "interactive" and bouton in IDS_RETOUR:
                    # Bouton seulement : un mot tapé (« aide »...) n'est pas un retour fiable.
                    ev.retours.append(Retour(telephone, bouton, contexte))
                elif message.get("type") == "text" and normaliser(bouton) in MOTS_CARNET:
                    if telephone not in ev.demandes_carnet:
                        ev.demandes_carnet.append(telephone)
                else:
                    log.info("message entrant sans réponse reconnue (type %s)", message.get("type"))
            for appel in valeur.get("calls", []):
                evenement = _appel(appel)
                if evenement:
                    ev.appels.append(evenement)
            for statut in valeur.get("statuses", []):
                if statut.get("type") == "call":
                    # RINGING, ACCEPTED, REJECTED
                    ev.appels.append(EvenementAppel(statut["id"], str(statut.get("status", "")).lower()))
                    continue
                notre_statut = STATUTS.get(statut.get("status", ""))
                if notre_statut is None:
                    continue
                ev.accuses.append(Accuse(statut["id"], notre_statut, _erreurs(statut)))
    return ev


# Messages qui attendent une réponse 1 / 2.
QUESTIONS = ("MISSED_3", "NUTRITION_SUIVI")

# Dernière question envoyée à ce numéro ; celle citée par la réponse passe en premier.
SQL_REPONSE = r"""
with cible as (
  select m.id
  from messages m
  join guardians g on g.id = m.guardian_id
  where m.template_code = any(%(questions)s::text[])
    and m.status in ('sent', 'delivered', 'listened')
    and regexp_replace(g.phone, '\D', '', 'g') = %(tel)s
    and m.sent_at >= now() - interval '30 days'
  order by (%(contexte)s::text in (m.buttons_wa_id, m.wa_message_id)) is true desc, m.sent_at desc
  limit 1
  for update of m
)
update messages m
set response_key = %(cle)s, responded_at = now()
from cible
where m.id = cible.id
returning m.id, m.child_id, m.guardian_id, m.appointment_id, m.language, m.template_code
"""

# Dernier vocal à boutons de retour envoyé à ce numéro ; celui cité par la réponse passe en premier.
# Un nouveau retour sur le même message remplace le précédent.
SQL_RETOUR = r"""
with cible as (
  select m.id
  from messages m
  join lateral (
    select g.phone from guardians g
    where (m.guardian_id is not null and g.id = m.guardian_id)
       or (m.guardian_id is null and g.child_id = m.child_id and g.is_primary)
    limit 1
  ) g on true
  where m.buttons_wa_id is not null
    and m.template_code <> all(%(questions)s::text[])
    and m.status in ('sent', 'delivered', 'listened')
    and regexp_replace(g.phone, '\D', '', 'g') = %(tel)s
    and m.sent_at >= now() - interval '30 days'
  order by (m.buttons_wa_id = %(contexte)s::text) is true desc, m.sent_at desc
  limit 1
  for update of m
)
update messages m
set feedback = %(retour)s, feedback_at = now()
from cible
where m.id = cible.id
returning m.id, m.child_id, m.guardian_id
"""

# Le même bouton touché deux fois (ou renvoyé par WhatsApp) ne crée qu'une demande.
SQL_DEMANDE = """
insert into family_requests (child_id, guardian_id, message_id, kind)
values (%(child_id)s, %(guardian_id)s, %(id)s, %(retour)s)
on conflict (message_id, kind) do nothing
returning id
"""

# Une seule réponse « vient » / « empêchement » par rendez-vous (contrainte unique de la table).
SQL_FILE_REPONSE = """
insert into messages (child_id, guardian_id, appointment_id, template_code, channel, language,
                      scheduled_for, status)
values (%(child_id)s, %(guardian_id)s, %(appointment_id)s, %(code)s, 'whatsapp', %(language)s,
        now(), 'scheduled')
on conflict (appointment_id, template_code, channel) do nothing
"""

# On ne revient jamais en arrière (un « distribué » tardif n'efface pas un « lu »).
SQL_ACCUSE = """
update messages
set status = %(statut)s, error = coalesce(%(erreur)s, error)
where wa_message_id = %(wa_id)s
  and status <> 'listened'
  and (%(statut)s::text = 'failed'
       or array_position(array['scheduled','sent','delivered','listened'], status)
          < array_position(array['scheduled','sent','delivered','listened'], %(statut)s::text))
"""


# Horodatage de Meta, borné à maintenant ; 0 (absent) vaut maintenant.
SQL_ENTRANT = """
insert into whatsapp_contacts (phone, last_inbound_at)
values (%(tel)s, case when %(ts)s > 0 then least(to_timestamp(%(ts)s), now()) else now() end)
on conflict (phone) do update
set last_inbound_at = greatest(whatsapp_contacts.last_inbound_at, excluded.last_inbound_at)
"""

# L'invitation n'a pas pu être remise : les vocaux qui l'attendaient ne partiront pas.
SQL_INVITATION_ECHEC = """
update messages
set status = 'failed', error = %(erreur)s
where invitation_wa_id = %(wa_id)s and status = 'scheduled'
"""


async def enregistrer_entrants(pool: AsyncConnectionPool, entrants: dict[str, int]) -> None:
    if not entrants:
        return
    async with pool.connection() as conn, conn.cursor() as cur:
        await cur.executemany(SQL_ENTRANT, [{"tel": t, "ts": ts} for t, ts in entrants.items()])


# Désabonnement des annonces : tous les responsables qui ont ce numéro.
SQL_DESABONNEMENT = r"""
update guardians set annonces_refusees_at = coalesce(annonces_refusees_at, now())
where right(regexp_replace(phone, '\D', '', 'g'), 8) = right(%(tel)s, 8)
returning child_id
"""


async def traiter_reponse(pool: AsyncConnectionPool, reponse: Reponse) -> dict | None:
    if reponse.cle == 0:
        async with pool.connection() as conn:
            lignes = await (await conn.execute(SQL_DESABONNEMENT, {"tel": reponse.telephone})).fetchall()
        if not lignes:
            log.info("désabonnement de %s : numéro inconnu", reponse.telephone)
            return None
        log.info("désabonnement des annonces pour %s (%d responsables)", reponse.telephone, len(lignes))
        return {"desabonnement": True, "responsables": len(lignes), "reponse": 0}
    async with pool.connection() as conn, conn.transaction():
        ligne = await (
            await conn.execute(
                SQL_REPONSE,
                {"tel": reponse.telephone, "cle": reponse.cle, "contexte": reponse.contexte, "questions": list(QUESTIONS)},
            )
        ).fetchone()
        if ligne is None:
            log.info("réponse %s de %s : aucune question en attente", reponse.cle, reponse.telephone)
            return None
        # Seule la relance du vaccin manqué reçoit un vocal en retour (viendra / empêchement).
        code = REPONSES[reponse.cle] if ligne["template_code"] == "MISSED_3" else None
        if code:
            await conn.execute(SQL_FILE_REPONSE, {**ligne, "code": code})
    log.info("réponse %s enregistrée pour le message %s (%s)", reponse.cle, ligne["id"], ligne["template_code"])
    return {
        "message_id": str(ligne["id"]),
        "child_id": str(ligne["child_id"]),
        "question": ligne["template_code"],
        "reponse": reponse.cle,
        "renvoi": code,
    }


async def traiter_retour(pool: AsyncConnectionPool, retour: Retour) -> dict | None:
    async with pool.connection() as conn, conn.transaction():
        ligne = await (
            await conn.execute(
                SQL_RETOUR,
                {
                    "tel": retour.telephone,
                    "retour": retour.retour,
                    "contexte": retour.contexte,
                    "questions": list(QUESTIONS),
                },
            )
        ).fetchone()
        if ligne is None:
            log.info("retour %s de %s : aucun vocal à boutons envoyé", retour.retour, retour.telephone)
            return None
        demande = None
        if retour.retour in DEMANDES:
            demande = await (await conn.execute(SQL_DEMANDE, {**ligne, "retour": retour.retour})).fetchone()
    log.info("retour %s enregistré pour le message %s", retour.retour, ligne["id"])
    return {
        "message_id": str(ligne["id"]),
        "child_id": str(ligne["child_id"]),
        "retour": retour.retour,
        "demande_id": str(demande["id"]) if demande else None,
    }


async def traiter_accuse(pool: AsyncConnectionPool, accuse: Accuse) -> None:
    async with pool.connection() as conn:
        await conn.execute(
            SQL_ACCUSE, {"wa_id": accuse.wa_message_id, "statut": accuse.statut, "erreur": accuse.erreur}
        )
        if accuse.statut == "failed":
            erreur = f"invitation non remise : {accuse.erreur or 'refusée par WhatsApp'}"
            await conn.execute(SQL_INVITATION_ECHEC, {"wa_id": accuse.wa_message_id, "erreur": erreur})
