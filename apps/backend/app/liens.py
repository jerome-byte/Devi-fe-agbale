"""Lien de l'espace famille : création du jeton et texte envoyé sur WhatsApp (famille.py)."""

import hashlib
import secrets
from datetime import datetime
from uuid import UUID

from .config import Settings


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
