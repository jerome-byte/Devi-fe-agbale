"""Lien de l'espace famille et carte QR, envoyés sur WhatsApp.

Séparé de famille.py pour que la boucle d'envoi (envoi.py) puisse s'en servir :
famille.py dépend des routes de l'application, qui dépendent elles-mêmes d'envoi.py.
"""

import hashlib
import io
import logging
import secrets
from datetime import datetime
from uuid import UUID

import psycopg
import segno

from .config import Settings
from .journal import journaliser
from .whatsapp import ClientWhatsApp, ErreurWhatsApp

log = logging.getLogger("devi.famille")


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


def carte_qr(enfant_id: UUID) -> bytes:
    """Même contenu que la carte imprimée : l'identifiant seul, sans donnée personnelle."""
    tampon = io.BytesIO()
    segno.make_qr(str(enfant_id), error="m").save(tampon, kind="png", scale=12, border=4)
    return tampon.getvalue()


async def envoyer_carnet(
    conn, client: ClientWhatsApp, settings: Settings, enfant_id: UUID, guardian_id: UUID | None, prenom: str, telephone: str
) -> None:
    """Après le message de bienvenue : le lien du carnet, puis la carte QR.

    Un échec n'annule pas la bienvenue déjà partie : l'agent peut renvoyer le lien depuis le carnet.
    """
    # Point de sauvegarde : une erreur ici ne doit pas annuler le statut « envoyé » de la bienvenue,
    # sinon la boucle renverrait le vocal à chaque passage.
    try:
        async with conn.transaction():
            jeton, _ = await creer_lien(conn, settings, enfant_id, guardian_id, None)
            await journaliser(conn, None, "lien_famille", enfant_id, {"demande": "inscription"})
    except psycopg.Error as e:
        log.warning("lien famille de l'enfant %s non créé : %s", enfant_id, e)
        return
    try:
        await client.envoyer_texte(telephone, texte_du_lien(prenom, lien(settings, jeton), settings.lien_famille_jours))
        await client.envoyer_image(
            telephone,
            carte_qr(enfant_id),
            f"Carte de suivi de {prenom} ({str(enfant_id)[:8].upper()}). Montrez ce code à chaque visite au centre de santé.",
        )
    except ErreurWhatsApp as e:
        log.warning("carnet de l'enfant %s non envoyé : %s", enfant_id, e)
