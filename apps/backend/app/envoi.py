"""Étape 2 du circuit : lire les messages « à envoyer » écrits par la base et les envoyer.

La base (moteur run_rules de Cherif) décide quel message part et quand.
Ici on ne fait qu'envoyer, puis noter le résultat sur la ligne.

Fenêtre de 24 h : si la famille n'a pas écrit depuis 24 h, WhatsApp refuse le vocal.
Le backend envoie alors le modèle texte approuvé (un seul par numéro tant que la
famille n'a pas répondu) et laisse le message en « scheduled » avec `invited_at`.
Dès qu'elle répond, le webhook relance l'envoi et le vocal part.
"""

import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime

from psycopg_pool import AsyncConnectionPool

from .audio import MODELE_ENREGISTRE, vocal_annonce
from .catalogue import Audio, AudioIntrouvable, Catalogue
from .config import Settings, chiffres, condition_destinataire
from .liens import envoyer_carnet
from .whatsapp import FENETRE_FERMEE, ClientWhatsApp, ErreurWhatsApp

log = logging.getLogger("devi.envoi")

# Messages automatiques (règles de run_rules, sql/04) : ils partent à leur heure, jamais la nuit
# (ENVOI_HEURE_DEBUT / ENVOI_HEURE_FIN, heure de Lomé). Les annonces aussi. La bienvenue, les
# réponses aux boutons et un vocal que la maman vient de demander (« Écouter ») partent tout de suite.
AUTOMATIQUES = ["J-2", "J-1", "J0", "MISSED_3", "BIRTH_CERT", "PESEE", "CROISSANCE", "VITAMINE_A", "DEPARASITAGE"]
# Rappels datés : « dans deux jours », « demain », « aujourd'hui ». Le lendemain, ils seraient faux.
DU_JOUR = ["J-2", "J-1", "J0"]

# La bienvenue passe toujours en premier : un message des règles daté de ce matin (9 h) ne doit
# jamais arriver avant elle (bug du 8 déc. : vocal « pesée » reçu avant la bienvenue).
# Un message à la fois, verrouillé pendant l'envoi : deux boucles ne peuvent pas l'envoyer deux fois.
# Un message déjà invité n'est repris que lorsque la fenêtre est rouverte.
# Marge de 5 minutes sur les 24 h : un envoi accepté de justesse peut être refusé à la remise.
SQL_PROCHAIN = r"""
select m.id, m.child_id, m.scheduled_for, m.template_code, m.annonce_id, m.attempts,
       g.id as guardian_id, g.phone, c.first_name, hc.name as centre,
       coalesce(w.last_inbound_at > now() - interval '23 hours 55 minutes', false) as fenetre_ouverte,
       case when w.last_invitation_at > coalesce(w.last_inbound_at, '-infinity')
             and w.last_invitation_at >= now() - make_interval(hours => %(retard_h)s)
            then w.last_invitation_wa_id end as invitation_en_cours
from messages m
join children c on c.id = m.child_id
left join health_centers hc on hc.id = c.center_id
join lateral (
  select g.id, g.phone, regexp_replace(g.phone, '\D', '', 'g') as chiffres from guardians g
  where (m.guardian_id is not null and g.id = m.guardian_id)
     or (m.guardian_id is null and g.child_id = m.child_id and g.is_primary)
  limit 1
) g on true
left join whatsapp_contacts w on w.phone = g.chiffres
where m.status = 'scheduled'
  and not m.is_simulated
  and coalesce(m.scheduled_for, now()) <= now()
  and coalesce(m.scheduled_for, now()) >= now() - make_interval(hours => %(retard_h)s)
  and (m.invited_at is null or w.last_inbound_at > now() - interval '23 hours 55 minutes')
  and (m.template_code <> all(%(du_jour)s::text[]) or m.scheduled_for::date = current_date)
  and (%(heure_d_envoi)s
       or m.invited_at is not null
       or not (m.template_code = any(%(automatiques)s::text[])
               or m.template_code like 'NUTRITION%%'
               or m.annonce_id is not null))
  and DESTINATAIRE
  and m.id <> all(%(deja_vus)s::uuid[])
order by (m.template_code = 'WELCOME') desc, m.scheduled_for nulls first
limit 1
for update of m skip locked
""".replace("DESTINATAIRE", condition_destinataire("g.chiffres", "c.is_demo"))

SQL_ENVOYE = """
update messages
set status = 'sent', sent_at = now(), wa_message_id = %(wa_id)s, buttons_wa_id = %(boutons_id)s,
    audio_url = %(audio)s, is_simulated = %(simulation)s, attempts = attempts + 1, error = null
where id = %(id)s
"""

SQL_INVITE = """
update messages
set invited_at = now(), invitation_wa_id = %(invitation)s, error = null
where id = %(id)s
"""

SQL_CONTACT_INVITE = """
insert into whatsapp_contacts (phone, last_invitation_at, last_invitation_wa_id)
values (%(tel)s, now(), %(invitation)s)
on conflict (phone) do update
set last_invitation_at = excluded.last_invitation_at, last_invitation_wa_id = excluded.last_invitation_wa_id
"""

SQL_ECHEC = """
update messages
set status = %(statut)s, attempts = attempts + 1, error = %(erreur)s
where id = %(id)s
"""


@dataclass
class Rapport:
    envoyes: int = 0
    invites: int = 0
    echecs: int = 0
    reportes: int = 0
    details: list[dict] = field(default_factory=list)


async def _envoyer_vocal(client: ClientWhatsApp, telephone: str, audio: Audio) -> tuple[str, str | None]:
    """Vocal, puis message à boutons s'il y en a. Renvoie les deux identifiants WhatsApp."""
    wa_id = await client.envoyer_audio(telephone, audio.chemin)
    boutons_id = None
    if audio.boutons:
        boutons_id = await client.envoyer_boutons(telephone, audio.texte, audio.boutons)
    return wa_id, boutons_id


def heure_d_envoi(settings: Settings, maintenant: datetime | None = None) -> bool:
    """Heure où les messages automatiques peuvent partir (heure de Lomé = UTC)."""
    heure = (maintenant or datetime.now(UTC)).hour
    return settings.envoi_heure_debut <= heure < settings.envoi_heure_fin


async def envoyer_lot(
    pool: AsyncConnectionPool,
    catalogue: Catalogue,
    client: ClientWhatsApp,
    settings: Settings,
    maximum: int = 50,
) -> Rapport:
    rapport = Rapport()
    deja_vus: list = []
    params = {
        "retard_h": settings.retard_max_h,
        "automatiques": AUTOMATIQUES,
        "du_jour": DU_JOUR,
        "heure_d_envoi": heure_d_envoi(settings),
        **settings.params_destinataires,
    }
    modele = settings.whatsapp_modele_invitation

    for _ in range(maximum):
        async with pool.connection() as conn, conn.transaction():
            ligne = await (await conn.execute(SQL_PROCHAIN, {**params, "deja_vus": deja_vus})).fetchone()
            if ligne is None:
                break
            deja_vus.append(ligne["id"])
            detail = {"id": str(ligne["id"]), "code": ligne["template_code"]}
            telephone = chiffres(ligne["phone"])
            wa_id = boutons_id = invitation = None

            try:
                if ligne["template_code"] == MODELE_ENREGISTRE:
                    audio = await vocal_annonce(conn, ligne["annonce_id"])
                else:
                    audio = catalogue.resoudre(ligne["template_code"], ligne["first_name"], ligne["centre"])
                inviter = bool(modele) and not ligne["fenetre_ouverte"]
                if not inviter:
                    try:
                        wa_id, boutons_id = await _envoyer_vocal(client, telephone, audio)
                    except ErreurWhatsApp as e:
                        # Fenêtre fermée alors que la base la croyait ouverte (message reçu avant
                        # la mise en service du suivi, horloge...) : on se rabat sur l'invitation.
                        if not (modele and e.code == FENETRE_FERMEE):
                            raise
                        inviter = True
                if inviter:
                    invitation = ligne["invitation_en_cours"]
                    if invitation is None:
                        invitation = await client.envoyer_modele(telephone, modele, settings.whatsapp_modele_langue)
                        await conn.execute(SQL_CONTACT_INVITE, {"tel": telephone, "invitation": invitation})
            except AudioIntrouvable as e:
                await conn.execute(SQL_ECHEC, {"id": ligne["id"], "statut": "failed", "erreur": str(e)})
                rapport.echecs += 1
                rapport.details.append({**detail, "resultat": "échec", "erreur": str(e)})
                log.warning("message %s non envoyé : %s", ligne["id"], e)
                continue
            except ErreurWhatsApp as e:
                abandon = e.definitive or ligne["attempts"] + 1 >= settings.tentatives_max
                statut = "failed" if abandon else "scheduled"
                await conn.execute(SQL_ECHEC, {"id": ligne["id"], "statut": statut, "erreur": str(e)})
                if abandon:
                    rapport.echecs += 1
                else:
                    rapport.reportes += 1
                rapport.details.append({**detail, "resultat": "échec" if abandon else "reporté", "erreur": str(e)})
                log.warning("message %s : %s", ligne["id"], e)
                continue

            if invitation is not None:
                await conn.execute(SQL_INVITE, {"id": ligne["id"], "invitation": invitation})
                rapport.invites += 1
                rapport.details.append({**detail, "resultat": "invité", "invitation": invitation})
                log.info("message %s (%s) en attente de la fenêtre de 24 h", ligne["id"], ligne["template_code"])
                continue

            await conn.execute(
                SQL_ENVOYE,
                {
                    "id": ligne["id"],
                    "wa_id": wa_id,
                    "boutons_id": boutons_id,
                    "audio": audio.relatif,
                    "simulation": client.simulation,
                },
            )
            rapport.envoyes += 1
            rapport.details.append({**detail, "resultat": "envoyé", "audio": audio.relatif})
            log.info(
                "message %s (%s) envoyé : enfant %s, prévu %s, boutons %s",
                ligne["id"], ligne["template_code"], ligne["child_id"], ligne["scheduled_for"],
                "oui" if boutons_id else "non",
            )
            if ligne["template_code"] == "WELCOME":
                # La fenêtre de 24 h est ouverte puisque la bienvenue vient de partir.
                await envoyer_carnet(
                    conn, client, settings, ligne["child_id"], ligne["guardian_id"], ligne["first_name"], telephone
                )

    return rapport
