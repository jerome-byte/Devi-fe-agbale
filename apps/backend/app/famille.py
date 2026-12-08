"""Espace famille : le carnet de l'enfant, ouvert par un lien envoyé sur WhatsApp (sql/32_espace_famille.sql).

- L'agent crée le lien depuis le carnet : il part sur WhatsApp si la fenêtre de 24 h est
  ouverte, sinon l'application le lui donne pour l'envoyer lui-même.
- La famille peut aussi écrire « carnet » au numéro du projet : elle reçoit un lien par enfant
  inscrit avec ce numéro (sa fenêtre est forcément ouverte puisqu'elle vient d'écrire).
- La page publique de l'application (/famille/{jeton}) lit GET /famille/{jeton} avec le jeton
  du backend : seulement le prénom, les vaccins et les mesures.
"""

import hashlib
import logging
import secrets
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from psycopg_pool import AsyncConnectionPool

from .config import Settings, chiffres
from .journal import journaliser
from .routes_app import enfant_accessible
from .securite import admin, roles_permis
from .whatsapp import ClientWhatsApp, ErreurWhatsApp

log = logging.getLogger("devi.famille")

router_public = APIRouter(prefix="/famille", dependencies=[Depends(admin)])
router_app = APIRouter(prefix="/app", dependencies=[Depends(admin), Depends(roles_permis("agent"))])

Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]

# Jeton de 32 caractères (24 octets aléatoires, base64 sans remplissage).
JETON_LONGUEUR = 32
ENFANTS_PAR_NUMERO = 5


def empreinte(jeton: str) -> str:
    return hashlib.sha256(jeton.encode()).hexdigest()


def lien(settings: Settings, jeton: str) -> str:
    return f"{settings.app_url.rstrip('/')}/famille/{jeton}"


def texte_du_lien(prenom: str, url: str, jours: int) -> str:
    return (
        f"Carnet de {prenom} : {url}\n"
        f"Vaccins et croissance, mis à jour à chaque visite. Lien valable {jours} jours : "
        "ne le partagez qu'avec la famille."
    )


async def creer_lien(conn, settings: Settings, enfant_id: UUID, guardian_id: UUID | None, cree_par: UUID | None) -> tuple[str, datetime]:
    """Nouveau lien ; les liens encore valides de cet enfant sont révoqués."""
    jeton = secrets.token_urlsafe(24)
    await conn.execute(
        "update liens_famille set revoque_le = now() where child_id = %s and revoque_le is null", (enfant_id,)
    )
    ligne = await (
        await conn.execute(
            """insert into liens_famille (empreinte, child_id, guardian_id, cree_par, expire_le)
               values (%s, %s, %s, (select id from profiles where id = %s), now() + make_interval(days => %s))
               returning expire_le""",
            (empreinte(jeton), enfant_id, guardian_id, cree_par, settings.lien_famille_jours),
        )
    ).fetchone()
    return jeton, ligne["expire_le"]


# ---------- Agent : envoyer le lien depuis le carnet --------------------------------


SQL_TUTEUR = r"""
select g.id, g.phone, regexp_replace(g.phone, '\D', '', 'g') as chiffres, c.is_demo,
       coalesce(w.last_inbound_at > now() - interval '23 hours 55 minutes', false) as fenetre_ouverte
  from guardians g join children c on c.id = g.child_id
  left join whatsapp_contacts w on w.phone = regexp_replace(g.phone, '\D', '', 'g')
 where g.child_id = %s
 order by g.is_primary desc
 limit 1
"""


@router_app.post("/enfants/{enfant_id}/lien-famille")
async def envoyer_lien(request: Request, enfant_id: UUID, utilisateur: Utilisateur = None):
    """Crée le lien de l'espace famille et l'envoie sur WhatsApp quand c'est possible.

    `envoye` : parti du numéro du projet. Sinon `raison` (« simulation », « fenetre »,
    « non_autorise », « erreur ») et l'agent l'envoie depuis son téléphone.
    """
    s = request.app.state
    settings: Settings = s.settings
    async with s.pool.connection() as conn, conn.transaction():
        enfant = await enfant_accessible(conn, utilisateur, enfant_id, ("agent",))
        tuteur = await (await conn.execute(SQL_TUTEUR, (enfant_id,))).fetchone()
        if tuteur is None:
            raise HTTPException(422, "aucun numéro de téléphone pour cet enfant")
        jeton, expire = await creer_lien(conn, settings, enfant_id, tuteur["id"], utilisateur)
        await journaliser(conn, utilisateur, "lien_famille", enfant_id, {"expire_le": expire.date().isoformat()})

    url = lien(settings, jeton)
    texte = texte_du_lien(enfant["first_name"], url, settings.lien_famille_jours)
    raison = None
    if settings.simulation:
        raison = "simulation"
    elif not settings.destinataire_autorise(tuteur["chiffres"], tuteur["is_demo"]):
        raison = "non_autorise"
    elif not tuteur["fenetre_ouverte"]:
        raison = "fenetre"
    else:
        try:
            await s.client.envoyer_texte(tuteur["chiffres"], texte)
        except ErreurWhatsApp as e:
            log.warning("lien famille non envoyé : %s", e)
            raison = "erreur"
    return {
        "url": url,
        "expire_le": expire,
        "envoye": raison is None,
        "raison": raison,
        "telephone": chiffres(tuteur["phone"]),
        "texte": texte,
    }


# ---------- Famille : « carnet » écrit au numéro du projet ---------------------------


SQL_ENFANTS_DU_NUMERO = r"""
select distinct on (c.id) c.id, c.first_name, c.is_demo, g.id as guardian_id
  from guardians g join children c on c.id = g.child_id
 where regexp_replace(g.phone, '\D', '', 'g') = %s
 order by c.id, g.is_primary desc
 limit %s
"""


async def repondre_demandes_carnet(
    pool: AsyncConnectionPool, client: ClientWhatsApp, settings: Settings, telephones: list[str]
) -> int:
    """Envoie un lien par enfant inscrit avec ce numéro. Renvoie le nombre de liens envoyés."""
    envoyes = 0
    for telephone in telephones:
        async with pool.connection() as conn, conn.transaction():
            enfants = await (await conn.execute(SQL_ENFANTS_DU_NUMERO, (telephone, ENFANTS_PAR_NUMERO))).fetchall()
            # Même règle que les vocaux : vrais enfants, ou numéro de l'équipe pour la démo.
            enfants = [e for e in enfants if settings.destinataire_autorise(telephone, e["is_demo"])]
            liens = []
            for e in enfants:
                jeton, _ = await creer_lien(conn, settings, e["id"], e["guardian_id"], None)
                await journaliser(conn, None, "lien_famille", e["id"], {"demande": "famille"})
                liens.append((e["first_name"], lien(settings, jeton)))
        for prenom, url in liens:
            try:
                await client.envoyer_texte(telephone, texte_du_lien(prenom, url, settings.lien_famille_jours))
                envoyes += 1
            except ErreurWhatsApp as e:
                log.warning("lien famille non envoyé : %s", e)
    return envoyes


# ---------- Page publique de l'application --------------------------------------------


SQL_LIEN = """
update liens_famille set ouvert_le = now(), ouvertures = ouvertures + 1
 where empreinte = %s and revoque_le is null and expire_le > now()
returning child_id, expire_le
"""

SQL_ENFANT = """
select c.first_name, c.sex, c.birth_date, h.name as centre
  from children c left join health_centers h on h.id = c.center_id where c.id = %s
"""

SQL_DOSES = """
select s.vaccine_code, s.dose, a.done_at
  from appointments a join vaccine_schedule s on s.id = a.schedule_id
 where a.child_id = %s and a.status = 'done' and a.done_at is not null
"""

SQL_MESURES = """
select measured_at, weight_kg, height_cm from weigh_ins where child_id = %s order by measured_at
"""


@router_public.get("/{jeton}")
async def carnet(request: Request, jeton: str):
    """Le carnet vu par la famille. 404 pour un lien inconnu, expiré ou remplacé."""
    if len(jeton) != JETON_LONGUEUR:
        raise HTTPException(404, "lien inconnu ou expiré")
    async with request.app.state.pool.connection() as conn, conn.transaction():
        acces = await (await conn.execute(SQL_LIEN, (empreinte(jeton),))).fetchone()
        if acces is None:
            raise HTTPException(404, "lien inconnu ou expiré")
        enfant = await (await conn.execute(SQL_ENFANT, (acces["child_id"],))).fetchone()
        doses = await (await conn.execute(SQL_DOSES, (acces["child_id"],))).fetchall()
        mesures = await (await conn.execute(SQL_MESURES, (acces["child_id"],))).fetchall()
    return {
        "prenom": enfant["first_name"],
        "sexe": enfant["sex"],
        "naissance": enfant["birth_date"],
        "centre": enfant["centre"],
        "expire_le": acces["expire_le"],
        "doses": doses,
        "mesures": mesures,
    }
