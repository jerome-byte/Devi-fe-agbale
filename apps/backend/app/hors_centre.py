"""Enfant reçu dans un autre centre de santé (sql/31_acces_hors_centre.sql).

1. L'agent scanne la carte d'un enfant suivi ailleurs : POST /app/hors-centre ouvre le carnet
   pour la journée, et l'écrit au journal (le centre d'origine le voit).
2. Pendant l'accès, l'agent agit sur le carnet comme sur ceux de son centre (enfant_accessible).
3. Si la famille s'installe : POST /app/enfants/{id}/transfert passe le suivi dans son centre.
   Enfant inscrit par une garderie, sans centre de santé : la même route le « rattache » au centre
   de l'agent ; son suivi de santé commence alors (sql/38_suivi_premier_passage.sql).

Réservé aux agents. Un code incomplet (saisi à la main) doit faire au moins 8 caractères et ne
désigner qu'un enfant : on ne parcourt pas les dossiers des autres centres.
"""

import re
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from .journal import journaliser
from .securite import admin, roles_permis

router = APIRouter(prefix="/app", dependencies=[Depends(admin), Depends(roles_permis("agent"))])

Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]

CODE = re.compile(r"^[0-9a-f][0-9a-f-]{7,35}$")


class Ouverture(BaseModel):
    code: str = Field(min_length=8, max_length=36)
    motif: Literal["vaccination", "pesee", "consultation", "autre"] = "consultation"


# Code complet ou début de code ; une carte d'un dossier réuni (anti-doublon) mène au dossier gardé.
SQL_ENFANT_PAR_CODE = """
select c.id, c.first_name, c.center_id, h.name as centre
  from children c left join health_centers h on h.id = c.center_id
 where c.id::text like %(code)s || '%%'
    or c.id = (select f.nouveau_id from enfants_fusionnes f where f.ancien_id::text = %(code)s)
 limit 2
"""

SQL_OUVRIR = """
insert into acces_hors_centre (child_id, profile_id, center_id, motif, expire_le)
values (%(enfant)s, %(agent)s, %(centre)s, %(motif)s,
        now() + make_interval(hours => coalesce(
          (select valeur::int from parametres where cle = 'acces_hors_centre_h'), 12)))
returning expire_le
"""


async def _agent(conn, utilisateur: UUID | None) -> dict:
    if utilisateur is None:
        raise HTTPException(400, "action réservée à un agent connecté")
    p = await (
        await conn.execute(
            """select p.center_id, h.name as centre from profiles p
                 left join health_centers h on h.id = p.center_id
                where p.id = %s and p.role = 'agent' and coalesce(p.active, true)""",
            (utilisateur,),
        )
    ).fetchone()
    if p is None or p["center_id"] is None:
        raise HTTPException(403, "action réservée à un agent rattaché à un centre")
    return p


@router.post("/hors-centre")
async def ouvrir(request: Request, corps: Ouverture, utilisateur: Utilisateur = None):
    """Ouvre pour la journée le carnet d'un enfant suivi dans un autre centre."""
    code = corps.code.strip().lower()
    if not CODE.match(code):
        raise HTTPException(422, "code de carte invalide")
    async with request.app.state.pool.connection() as conn, conn.transaction():
        agent = await _agent(conn, utilisateur)
        lignes = await (await conn.execute(SQL_ENFANT_PAR_CODE, {"code": code})).fetchall()
        if not lignes:
            raise HTTPException(404, "aucun carnet avec ce code")
        if len(lignes) > 1:
            raise HTTPException(409, "code incomplet : scannez la carte ou saisissez le code en entier")
        e = lignes[0]
        if e["center_id"] == agent["center_id"]:
            return {"id": str(e["id"]), "prenom": e["first_name"], "centre": e["centre"], "deja_suivi": True}
        ligne = await (
            await conn.execute(
                SQL_OUVRIR, {"enfant": e["id"], "agent": utilisateur, "centre": agent["center_id"], "motif": corps.motif}
            )
        ).fetchone()
        await journaliser(
            conn, utilisateur, "acces_hors_centre", e["id"], {"motif": corps.motif, "centre_agent": agent["centre"]}
        )
    return {
        "id": str(e["id"]),
        "prenom": e["first_name"],
        "centre": e["centre"],
        "deja_suivi": False,
        "expire_le": ligne["expire_le"],
    }


@router.post("/enfants/{enfant_id}/transfert")
async def transferer(request: Request, enfant_id: UUID, utilisateur: Utilisateur = None):
    """La famille s'installe : le suivi passe dans le centre de l'agent qui la reçoit.

    Il faut un accès ouvert à ce carnet (la mère est là, avec la carte). Une ligne de journal
    dans chaque centre : l'origine sait pourquoi l'enfant a quitté sa liste.
    """
    async with request.app.state.pool.connection() as conn, conn.transaction():
        agent = await _agent(conn, utilisateur)
        e = await (
            await conn.execute(
                """select c.center_id, h.name as centre, d.name as garderie from children c
                     left join health_centers h on h.id = c.center_id
                     left join daycares d on d.id = c.daycare_id
                    where c.id = %s for update of c""",
                (enfant_id,),
            )
        ).fetchone()
        if e is None:
            raise HTTPException(404, "enfant introuvable")
        if e["center_id"] == agent["center_id"]:
            raise HTTPException(409, "cet enfant est déjà suivi dans votre centre")
        acces = await (
            await conn.execute(
                "select 1 from acces_hors_centre where child_id = %s and profile_id = %s and expire_le > now()",
                (enfant_id, utilisateur),
            )
        ).fetchone()
        if acces is None:
            raise HTTPException(403, "scannez d'abord la carte de l'enfant")
        if e["center_id"] is None:
            # Premier passage au centre d'un enfant inscrit par une garderie : rattachement.
            details = {"de": e["garderie"], "vers": agent["centre"], "rattachement": True}
        else:
            details = {"de": e["centre"], "vers": agent["centre"]}
        await journaliser(conn, utilisateur, "transfert", enfant_id, details)  # journal du centre d'origine
        await conn.execute("update children set center_id = %s where id = %s", (agent["center_id"], enfant_id))
        await conn.execute("delete from acces_hors_centre where child_id = %s", (enfant_id,))
        await journaliser(conn, utilisateur, "transfert", enfant_id, details)  # journal du nouveau centre
    return {"ok": True, "centre": agent["centre"], "rattachement": e["center_id"] is None}
