import secrets
from typing import Annotated
from uuid import UUID

from fastapi import Header, HTTPException, Request


def admin(request: Request, authorization: Annotated[str | None, Header()] = None) -> None:
    """Exige `Authorization: Bearer <ADMIN_TOKEN>`. Le jeton ne doit vivre que sur des serveurs."""
    jeton = request.app.state.settings.admin_token
    if not jeton:
        raise HTTPException(503, "ADMIN_TOKEN non configuré")
    # Comparaison à temps constant : la durée ne trahit pas le début du jeton.
    if not authorization or not secrets.compare_digest(authorization.encode(), f"Bearer {jeton}".encode()):
        raise HTTPException(401, "jeton invalide")


def roles_permis(*roles: str):
    """Dépendance : l'utilisateur transmis par le relais de l'application doit avoir l'un de ces rôles.

    Le relais (apps/frontend, /api/backend) vérifie déjà le rôle ; le backend le revérifie dans
    la base, pour ne pas dépendre d'un seul contrôle. Sans en-tête utilisateur, l'appel vient
    d'un serveur de confiance (jeton du backend seul) et passe.
    """

    async def verifier(
        request: Request, utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None
    ) -> None:
        if utilisateur is None:
            return
        async with request.app.state.pool.connection() as conn:
            p = await (
                await conn.execute(
                    "select role from profiles where id = %s and coalesce(active, true)", (utilisateur,)
                )
            ).fetchone()
        if p is None or p["role"] not in roles:
            raise HTTPException(403, "action non permise pour ce compte")

    return verifier
