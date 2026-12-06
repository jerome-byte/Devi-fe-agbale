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
- Ciblage par âge (sql/33_annonces_enregistrees.sql) : la famille reçoit l'annonce si l'un de ses
  enfants est dans la tranche choisie.
- Annonce enregistrée au micro : le navigateur envoie l'enregistrement, le backend le convertit en
  vocal WhatsApp (app/audio.py) ; mêmes règles que les messages du catalogue.
"""

import asyncio
import base64
import binascii
from typing import Annotated, Self
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
)
from pydantic import BaseModel, Field, model_validator

from .audio import MODELE_ENREGISTRE, TAILLE_MAX, AudioInvalide, vers_vocal
from .comptes import acteur, district_de
from .envoi import envoyer_lot
from .journal import journaliser
from .securite import admin, roles_permis

router = APIRouter(
    prefix="/app/annonces", dependencies=[Depends(admin), Depends(roles_permis("pilotage"))]
)

Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]


class Ciblage(BaseModel):
    zone_id: int | None = None  # None : tout le district
    age_min_mois: int | None = Field(default=None, ge=0, le=72)
    age_max_mois: int | None = Field(default=None, ge=0, le=72)

    @model_validator(mode="after")
    def tranche_valide(self) -> Self:
        if self.age_min_mois is not None and self.age_max_mois is not None and self.age_min_mois > self.age_max_mois:
            raise ValueError("tranche d'âge vide")
        return self


class NouvelleAnnonce(Ciblage):
    modele: str = Field(min_length=1, max_length=80)  # id du catalogue : annonce_vaccination...


class AnnonceEnregistree(Ciblage):
    # Enregistrement du navigateur (WebM/Opus ou MP4/AAC), en base64.
    audio: str = Field(min_length=1, max_length=TAILLE_MAX * 4 // 3 + 4)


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


async def _familles(conn, c: Ciblage, district: int | None) -> int:
    return (
        await (
            await conn.execute(
                "select count(*) as n from familles_cibles(%s, %s, %s, %s)",
                (c.zone_id, district, c.age_min_mois, c.age_max_mois),
            )
        ).fetchone()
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
async def cible(request: Request, ciblage: Annotated[Ciblage, Query()], utilisateur: Utilisateur = None):
    """Nombre de familles qu'atteindrait l'annonce, calculé par le serveur, et les règles en vigueur."""
    async with request.app.state.pool.connection() as conn:
        district = await _district_cible(conn, utilisateur, ciblage.zone_id)
        regles = await _regles(conn)
        n = await _familles(conn, ciblage, district)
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
select a.id, a.modele, a.zone_id, z.name as zone, a.age_min_mois, a.age_max_mois, x.duree_s,
       a.statut, a.familles_prevues, a.familles, a.cree_par_nom, a.cree_le, a.valide_par_nom, a.valide_le, a.annule_par_nom, a.annule_le,
       (a.cree_par is not distinct from %(moi)s::uuid) as cree_par_moi,
       (select count(*) from messages m where m.annonce_id = a.id and m.status = 'listened') as ecoutes
  from annonces a left join zones z on z.id = a.zone_id left join annonces_audio x on x.annonce_id = a.id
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


def _tranche(age_min: int | None, age_max: int | None) -> dict:
    """Tranche d'âge pour le journal (seulement si elle est choisie)."""
    return {} if age_min is None and age_max is None else {"age_min_mois": age_min, "age_max_mois": age_max}


async def _brouillon(conn, utilisateur: UUID | None, modele: str, c: Ciblage, details: dict | None = None) -> tuple[UUID, int]:
    district = await _district_cible(conn, utilisateur, c.zone_id)
    regles = await _regles(conn)
    n = await _familles(conn, c, district)
    if n < regles["familles_min"]:
        raise HTTPException(
            422, f"{n} familles seulement : une annonce part à {regles['familles_min']} familles au moins (vie privée)"
        )
    ligne = await (
        await conn.execute(
            """insert into annonces (modele, zone_id, district_id, age_min_mois, age_max_mois, familles_prevues,
                                     cree_par, cree_par_nom)
               values (%s, %s, %s, %s, %s, %s, (select id from profiles where id = %s),
                       coalesce((select full_name from profiles where id = %s), 'Serveur'))
               returning id""",
            (modele, c.zone_id, district, c.age_min_mois, c.age_max_mois, n, utilisateur, utilisateur),
        )
    ).fetchone()
    await journaliser(
        conn, utilisateur, "annonce", None,
        {"etape": "enregistrée", "modele": modele, "familles": n, **_tranche(c.age_min_mois, c.age_max_mois), **(details or {})},
    )
    return ligne["id"], n


@router.post("", status_code=201)
async def enregistrer(request: Request, corps: NouvelleAnnonce, utilisateur: Utilisateur = None):
    """Brouillon d'annonce. Rien ne part avant la validation par une autre personne."""
    modele_de_masse(request.app.state.catalogue, corps.modele)
    async with request.app.state.pool.connection() as conn, conn.transaction():
        annonce_id, n = await _brouillon(conn, utilisateur, corps.modele, corps)
    return {"id": str(annonce_id), "familles": n}


@router.post("/enregistrement", status_code=201)
async def enregistrer_vocal(request: Request, corps: AnnonceEnregistree, utilisateur: Utilisateur = None):
    """Brouillon d'annonce enregistrée au micro : converti en vocal WhatsApp, validé par une autre personne."""
    try:
        brut = base64.b64decode(corps.audio, validate=True)
    except binascii.Error as e:
        raise HTTPException(422, "enregistrement illisible") from e
    try:
        vocal = await asyncio.to_thread(vers_vocal, brut)
    except AudioInvalide as e:
        raise HTTPException(422, str(e)) from e
    async with request.app.state.pool.connection() as conn, conn.transaction():
        annonce_id, n = await _brouillon(conn, utilisateur, MODELE_ENREGISTRE, corps, {"duree_s": vocal.duree_s})
        await conn.execute(
            "insert into annonces_audio (annonce_id, ogg, duree_s) values (%s, %s, %s)",
            (annonce_id, vocal.ogg, vocal.duree_s),
        )
    return {"id": str(annonce_id), "familles": n, "duree_s": vocal.duree_s}


@router.get("/{annonce_id}/audio")
async def ecouter(request: Request, annonce_id: UUID, utilisateur: Utilisateur = None):
    """Le vocal d'une annonce enregistrée, pour l'écouter avant de la valider."""
    async with request.app.state.pool.connection() as conn:
        d = district_de(await acteur(conn, utilisateur))
        ligne = await (
            await conn.execute(
                """select x.ogg from annonces_audio x join annonces a on a.id = x.annonce_id
                    where x.annonce_id = %s and (%s::int is null or a.district_id = %s::int)""",
                (annonce_id, d, d),
            )
        ).fetchone()
    if ligne is None:
        raise HTTPException(404, "aucun enregistrement pour cette annonce")
    return Response(ligne["ogg"], media_type="audio/ogg", headers={"cache-control": "private, max-age=3600"})


SQL_MESSAGES = """
insert into messages (child_id, guardian_id, template_code, channel, language, scheduled_for,
                      sent_at, status, is_simulated, annonce_id)
select f.child_id, f.guardian_id, %(modele)s, 'whatsapp', f.language, now(),
       case when %(simule)s::boolean then now() end,
       case when %(simule)s::boolean then 'sent' else 'scheduled' end,
       %(simule)s::boolean, %(annonce)s
  from familles_cibles(%(zone)s, %(district)s, %(age_min)s, %(age_max)s) f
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
        if a["modele"] == MODELE_ENREGISTRE:
            audio = await (await conn.execute("select 1 from annonces_audio where annonce_id = %s", (annonce_id,))).fetchone()
            if audio is None:
                raise HTTPException(422, "enregistrement introuvable pour cette annonce")
        else:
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
                    "age_min": a["age_min_mois"], "age_max": a["age_max_mois"],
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
        await journaliser(conn, utilisateur, "annonce", None, {"etape": "validée", "modele": a["modele"], "familles": len(lignes), **_tranche(a["age_min_mois"], a["age_max_mois"])})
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
