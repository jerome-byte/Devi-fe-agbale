"""Annonces vocales du pilotage, avec leurs règles de confidentialité (sql/19_annonces.sql).

- Le serveur calcule les familles ciblées (une par numéro, sans les désabonnés) : le navigateur
  ne choisit jamais la liste.
- Au moins 20 familles par envoi ; deux annonces envoyées par semaine au plus.
- Seulement des messages « Annonce » du catalogue, sans prénom ni centre : aucune donnée
  d'enfant dans un message de masse.
- Une personne enregistre l'annonce (brouillon), une autre la valide : c'est l'envoi.
- Journal : qui a enregistré, qui a validé, quand, combien de familles.
- Le pilotage est global (UNICEF + administration) : il annonce et voit dans toutes les zones.
- Plusieurs zones : une annonce sans zone part à tout le pays ; une annonce ciblée sur une zone
  garde son district comme information, sans limiter l'accès du pilotage.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field

from .comptes import acteur, district_de
from .envoi import envoyer_lot
from .journal import journaliser
from .securite import admin, roles_permis

router = APIRouter(
    prefix="/app/annonces", dependencies=[Depends(admin), Depends(roles_permis("pilotage"))]
)

Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]


class NouvelleAnnonce(BaseModel):
    modele: str = Field(min_length=1, max_length=80)  # id du catalogue : annonce_vaccination...
    zone_id: int | None = None  # None : tout le district


def modele_de_masse(catalogue, modele: str) -> dict:
    """Le message doit être une annonce du catalogue, sans aucune variable (prénom, centre)."""
    m = catalogue.messages.get(modele)
    if m is None or m.get("categorie") != "Annonce" or m.get("variables"):
        raise HTTPException(422, "seuls les messages « Annonce » du catalogue, sans prénom ni centre, partent en masse")
    return m


async def _parametre(conn, cle: str, defaut: str) -> str:
    ligne = await (await conn.execute("select valeur from parametres where cle = %s", (cle,))).fetchone()
    return ligne["valeur"] if ligne else defaut


async def _regles(conn) -> dict:
    return {
        "familles_min": int(await _parametre(conn, "annonces_familles_min", "20")),
        "par_semaine": int(await _parametre(conn, "annonces_par_semaine", "2")),
        "validation_par_un_autre": (await _parametre(conn, "annonces_validation_par_un_autre", "true")) == "true",
    }


async def _familles(conn, zone_id: int | None, district: int | None) -> int:
    return (
        await (await conn.execute("select count(*) as n from familles_cibles(%s, %s)", (zone_id, district))).fetchone()
    )["n"]


async def _envoyees_7j(conn, district: int | None) -> int:
    return (
        await (
            await conn.execute(
                """select count(*) as n from annonces
                    where statut = 'envoyee' and valide_le > now() - interval '7 days'
                      and district_id is not distinct from %s""",
                (district,),
            )
        ).fetchone()
    )["n"]


async def _district_cible(conn, utilisateur: UUID | None, zone_id: int | None) -> int | None:
    """District de l'annonce : celui de la zone choisie, ou None pour tout le pays.
    Le pilotage est global : aucune zone ne lui est interdite."""
    d = district_de(await acteur(conn, utilisateur))
    if zone_id is None:
        return d
    z = await (await conn.execute("select district_id from zones where id = %s", (zone_id,))).fetchone()
    if z is None:
        raise HTTPException(422, "zone inconnue")
    if d is not None and z["district_id"] != d:
        raise HTTPException(403, "cette zone n'est pas dans votre district")
    return z["district_id"]


@router.get("/cible")
async def cible(request: Request, zone_id: Annotated[int | None, Query()] = None, utilisateur: Utilisateur = None):
    """Nombre de familles qu'atteindrait l'annonce, calculé par le serveur, et les règles en vigueur."""
    async with request.app.state.pool.connection() as conn:
        district = await _district_cible(conn, utilisateur, zone_id)
        regles = await _regles(conn)
        n = await _familles(conn, zone_id, district)
        envoyees = await _envoyees_7j(conn, district)
    return {
        "familles": n,
        "familles_min": regles["familles_min"],
        "assez_de_familles": n >= regles["familles_min"],
        "envoyees_7j": envoyees,
        "par_semaine": regles["par_semaine"],
        "validation_par_un_autre": regles["validation_par_un_autre"],
    }


SQL_JOURNAL = """
select a.id, a.modele, a.zone_id, z.name as zone, a.statut, a.familles_prevues, a.familles,
       a.cree_par_nom, a.cree_le, a.valide_par_nom, a.valide_le, a.annule_par_nom, a.annule_le,
       (a.cree_par is not distinct from %(moi)s::uuid) as cree_par_moi,
       (select count(*) from messages m where m.annonce_id = a.id and m.status = 'listened') as ecoutes
  from annonces a left join zones z on z.id = a.zone_id
 where %(d)s::int is null or a.district_id = %(d)s::int
 order by a.cree_le desc
 limit 100
"""


@router.get("")
async def journal(request: Request, utilisateur: Utilisateur = None):
    """Journal des annonces : qui a enregistré, qui a validé, quand, combien de familles."""
    async with request.app.state.pool.connection() as conn:
        d = district_de(await acteur(conn, utilisateur))
        return await (await conn.execute(SQL_JOURNAL, {"moi": utilisateur, "d": d})).fetchall()


@router.post("", status_code=201)
async def enregistrer(request: Request, corps: NouvelleAnnonce, utilisateur: Utilisateur = None):
    """Brouillon d'annonce. Rien ne part avant la validation par une autre personne."""
    modele_de_masse(request.app.state.catalogue, corps.modele)
    async with request.app.state.pool.connection() as conn, conn.transaction():
        district = await _district_cible(conn, utilisateur, corps.zone_id)
        regles = await _regles(conn)
        n = await _familles(conn, corps.zone_id, district)
        if n < regles["familles_min"]:
            raise HTTPException(
                422, f"{n} familles seulement : une annonce part à {regles['familles_min']} familles au moins (vie privée)"
            )
        ligne = await (
            await conn.execute(
                """insert into annonces (modele, zone_id, district_id, familles_prevues, cree_par, cree_par_nom)
                   values (%s, %s, %s, %s, (select id from profiles where id = %s),
                           coalesce((select full_name from profiles where id = %s), 'Serveur'))
                   returning id""",
                (corps.modele, corps.zone_id, district, n, utilisateur, utilisateur),
            )
        ).fetchone()
        await journaliser(conn, utilisateur, "annonce", None, {"etape": "enregistrée", "modele": corps.modele, "familles": n})
    return {"id": str(ligne["id"]), "familles": n}


SQL_MESSAGES = """
insert into messages (child_id, guardian_id, template_code, channel, language, scheduled_for,
                      sent_at, status, is_simulated, annonce_id)
select f.child_id, f.guardian_id, %(modele)s, 'whatsapp', f.language, now(),
       case when %(simule)s::boolean then now() end,
       case when %(simule)s::boolean then 'sent' else 'scheduled' end,
       %(simule)s::boolean, %(annonce)s
  from familles_cibles(%(zone)s, %(district)s) f
returning id
"""


@router.post("/{annonce_id}/valider")
async def valider(request: Request, annonce_id: UUID, taches: BackgroundTasks, utilisateur: Utilisateur = None):
    """Validation par une autre personne du pilotage : l'annonce part, une fois par famille."""
    s = request.app.state
    async with s.pool.connection() as conn, conn.transaction():
        a = await (await conn.execute("select * from annonces where id = %s for update", (annonce_id,))).fetchone()
        if a is None or a["statut"] != "brouillon":
            raise HTTPException(404, "annonce introuvable ou déjà traitée")
        d = district_de(await acteur(conn, utilisateur))
        if d is not None and a["district_id"] != d:
            raise HTTPException(403, "cette annonce n'est pas de votre district")
        modele_de_masse(s.catalogue, a["modele"])
        regles = await _regles(conn)
        if regles["validation_par_un_autre"] and utilisateur is not None and a["cree_par"] == utilisateur:
            raise HTTPException(409, "une autre personne du pilotage doit valider cette annonce")
        # Verrou : deux validations au même moment ne dépassent pas la limite de la semaine.
        await conn.execute("lock table annonces in share row exclusive mode")
        if await _envoyees_7j(conn, a["district_id"]) >= regles["par_semaine"]:
            raise HTTPException(409, f"déjà {regles['par_semaine']} annonces envoyées ces 7 derniers jours")
        lignes = await (
            await conn.execute(
                SQL_MESSAGES,
                {
                    "modele": a["modele"], "simule": s.settings.simulation, "annonce": annonce_id,
                    "zone": a["zone_id"], "district": a["district_id"],
                },
            )
        ).fetchall()
        if len(lignes) < regles["familles_min"]:
            raise HTTPException(
                422, f"{len(lignes)} familles seulement : une annonce part à {regles['familles_min']} familles au moins"
            )
        await conn.execute(
            """update annonces set statut = 'envoyee', familles = %s, valide_le = now(),
                      valide_par = (select id from profiles where id = %s),
                      valide_par_nom = coalesce((select full_name from profiles where id = %s), 'Serveur')
                where id = %s""",
            (len(lignes), utilisateur, utilisateur, annonce_id),
        )
        await journaliser(conn, utilisateur, "annonce", None, {"etape": "validée", "modele": a["modele"], "familles": len(lignes)})
    taches.add_task(envoyer_lot, s.pool, s.catalogue, s.client, s.settings)
    return {"familles": len(lignes)}


@router.post("/{annonce_id}/annuler")
async def annuler(request: Request, annonce_id: UUID, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn, conn.transaction():
        d = district_de(await acteur(conn, utilisateur))
        ligne = await (
            await conn.execute(
                """update annonces set statut = 'annulee', annule_le = now(),
                          annule_par_nom = coalesce((select full_name from profiles where id = %s), 'Serveur')
                    where id = %s and statut = 'brouillon'
                      and (%s::int is null or district_id = %s::int) returning modele""",
                (utilisateur, annonce_id, d, d),
            )
        ).fetchone()
        if ligne is None:
            raise HTTPException(404, "annonce introuvable ou déjà traitée")
        await journaliser(conn, utilisateur, "annonce", None, {"etape": "annulée", "modele": ligne["modele"]})
    return {"ok": True}
