"""Pilotage global : structures (hôpital, centre de santé, garderie), zones et comptes.

Réservé au pilotage. Le relais de l'application (apps/frontend, /api/backend) vérifie
le rôle avant d'appeler ces routes, et transmet l'identifiant de l'utilisateur connecté
dans l'en-tête `x-devi-utilisateur`.

Les comptes sont créés dans Supabase Auth avec la clé d'administration
(SUPABASE_SERVICE_ROLE_KEY). Cette clé ne vit que sur le serveur du backend :
le navigateur ne la voit jamais.

Règles :
- le pilotage est global (UNICEF + administration) : il gère toutes les zones, structures
  et tous les comptes, sans découpage par district ;
- il crée des comptes d'agent (rattachés à un hôpital ou un centre de santé),
  d'éducatrice (rattachés à une garderie) et d'autres comptes de pilotage ;
- un mot de passe provisoire est généré ici, envoyé par e-mail (courriel.py) et renvoyé une
  seule fois ; valable MOT_DE_PASSE_PROVISOIRE_H heures, il doit être changé à la première
  connexion (sql/30_premier_acces_double_auth.sql) ;
- un compte désactivé ne peut plus se connecter (Supabase Auth) et ne lit plus rien
  dans la base (profiles.active, voir sql/07_comptes_structures.sql) ;
- un compte supprimé disparaît de Supabase Auth et de profiles ; les enfants inscrits,
  les vaccins et les pesées qu'il a saisis restent, sans auteur ;
- les districts restent une étiquette géographique des zones, jamais un filtre d'accès.
"""

import logging
import secrets
import smtplib
from typing import Annotated, Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator

from .courriel import Acces, CourrielNonConfigure, envoyer_acces
from .securite import admin, roles_permis

log = logging.getLogger("devi.comptes")

# Pilotage global seulement : le relais le vérifie, le backend le revérifie.
router = APIRouter(prefix="/admin", dependencies=[Depends(admin), Depends(roles_permis("pilotage"))])

TypeStructure = Literal["hopital", "centre", "garderie"]
RoleGere = Literal["agent", "educatrice", "pilotage"]

# Lettres et chiffres sans ambiguïté à la lecture (pas de 0/O, 1/l/I).
ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
BANNI = "876000h"  # environ 100 ans : désactivation jusqu'à réactivation


def mot_de_passe_provisoire() -> str:
    """Ex. « Kp7m-x3Rt-9hWq » : 12 caractères aléatoires, lisibles à voix haute."""
    return "-".join("".join(secrets.choice(ALPHABET) for _ in range(4)) for _ in range(3))


# ---------- Supabase Auth (API d'administration) ------------------------------


class AuthAdmin:
    def __init__(self, url: str, cle: str):
        if not url or not cle:
            raise HTTPException(503, "SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY non configuré sur le backend")
        self.base = url.rstrip("/") + "/auth/v1/admin/users"
        # Nouvelles clés secrètes (sb_secret_...) : en-tête apikey seul.
        # Ancienne clé service_role (JWT) : apikey et Authorization.
        self.entetes = {"apikey": cle}
        if not cle.startswith("sb_"):
            self.entetes["authorization"] = f"Bearer {cle}"

    async def _appel(self, methode: str, chemin: str = "", corps: dict | None = None) -> dict:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.request(methode, self.base + chemin, headers=self.entetes, json=corps)
        if r.status_code >= 400:
            try:
                info = r.json()
                detail = info.get("msg") or info.get("message") or info.get("error_description") or info.get("error") or r.text
            except ValueError:
                detail = r.text
            if r.status_code == 422 and "already" in str(detail).lower():
                raise HTTPException(409, "un compte existe déjà avec cet e-mail")
            raise HTTPException(502, f"Supabase Auth ({r.status_code}) : {detail}")
        return r.json() if r.content else {}

    async def creer(self, email: str, mot_de_passe: str, nom: str) -> str:
        u = await self._appel(
            "POST", "", {"email": email, "password": mot_de_passe, "email_confirm": True, "user_metadata": {"full_name": nom}}
        )
        return u["id"]

    async def supprimer(self, uid: str) -> None:
        await self._appel("DELETE", f"/{uid}")

    async def bannir(self, uid: str, oui: bool) -> None:
        await self._appel("PUT", f"/{uid}", {"ban_duration": BANNI if oui else "none"})

    async def changer_mot_de_passe(self, uid: str, mot_de_passe: str) -> None:
        await self._appel("PUT", f"/{uid}", {"password": mot_de_passe})


def auth_admin(request: Request) -> AuthAdmin:
    s = request.app.state.settings
    return AuthAdmin(s.supabase_url, s.supabase_service_role_key)


Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]


# ---------- Qui agit, et sur quel district ---------------------------------------


async def acteur(conn, utilisateur: UUID | None) -> dict:
    """Rôle de la personne connectée. Sans en-tête : le serveur, qui voit tout."""
    if utilisateur is None:
        return {"role": "pilotage", "district_id": None}
    p = await (
        await conn.execute(
            "select role, district_id from profiles where id = %s and coalesce(active, true)", (utilisateur,)
        )
    ).fetchone()
    if p is None or p["role"] != "pilotage":
        raise HTTPException(403, "action non permise pour ce compte")
    return p


def district_de(a: dict) -> int | None:
    """Le pilotage est global : plus aucun filtre par district."""
    return None


async def _zone_du_district(conn, zone_id: int, district: int | None) -> None:
    z = await (await conn.execute("select district_id from zones where id = %s", (zone_id,))).fetchone()
    if not z:
        raise HTTPException(422, "zone inconnue")
    if district is not None and z["district_id"] != district:
        raise HTTPException(403, "cette zone n'est pas dans votre district")


# ---------- Districts (administrateur) --------------------------------------------


class NouveauDistrict(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    region: str | None = Field(default=None, max_length=80)

    @field_validator("nom", "region", mode="before")
    @classmethod
    def propre(cls, v):
        if isinstance(v, str):
            v = " ".join(v.split())
            return v or None
        return v


@router.get("/districts")
async def lister_districts(request: Request, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn:
        a = await acteur(conn, utilisateur)
        d = district_de(a)
        return await (
            await conn.execute(
                """select d.id, d.name as nom, d.region,
                          (select count(*) from zones z where z.district_id = d.id) as zones,
                          (select count(*) from profiles p where p.district_id = d.id and p.role = 'pilotage') as comptes_pilotage
                     from districts d where %(d)s::int is null or d.id = %(d)s::int order by d.name""",
                {"d": d},
            )
        ).fetchall()


@router.post("/districts", status_code=201)
async def creer_district(request: Request, corps: NouveauDistrict, utilisateur: Utilisateur = None):
    """Nouveau district : pilotage global seulement."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        if (await acteur(conn, utilisateur))["role"] != "pilotage":
            raise HTTPException(403, "seul le pilotage crée un district")
        if await (await conn.execute("select 1 from districts where lower(name) = lower(%s)", (corps.nom,))).fetchone():
            raise HTTPException(409, "un district porte déjà ce nom")
        await conn.execute("lock table districts in share row exclusive mode")
        ligne = await (
            await conn.execute(
                "insert into districts (id, name, region) values ((select coalesce(max(id), 0) + 1 from districts), %s, %s) returning id",
                (corps.nom, corps.region),
            )
        ).fetchone()
    return {"id": ligne["id"], "nom": corps.nom}


# ---------- Zones -------------------------------------------------------------


class NouvelleZone(BaseModel):
    nom: str = Field(min_length=2, max_length=80)
    commune: str | None = Field(default=None, max_length=80)
    # District géographique de la zone (aucun contrôle d'accès).
    district_id: int | None = None

    @field_validator("nom", "commune", mode="before")
    @classmethod
    def propre(cls, v):
        if isinstance(v, str):
            v = " ".join(v.split())
            return v or None
        return v


@router.post("/zones", status_code=201)
async def creer_zone(request: Request, corps: NouvelleZone, utilisateur: Utilisateur = None):
    """Nouvelle zone (quartier ou aire de santé) du district."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        a = await acteur(conn, utilisateur)
        district = district_de(a) or corps.district_id or 1
        if not await (await conn.execute("select 1 from districts where id = %s", (district,))).fetchone():
            raise HTTPException(422, "district inconnu")
        if await (await conn.execute("select 1 from zones where lower(name) = lower(%s)", (corps.nom,))).fetchone():
            raise HTTPException(409, "une zone porte déjà ce nom")
        await conn.execute("lock table zones in share row exclusive mode")
        ligne = await (
            await conn.execute(
                """insert into zones (id, name, commune, prefecture, district_id)
                   values ((select coalesce(max(id), 0) + 1 from zones), %s, %s,
                           (select name from districts where id = %s), %s) returning id""",
                (corps.nom, corps.commune, district, district),
            )
        ).fetchone()
    return {"id": ligne["id"], "nom": corps.nom}


# ---------- Structures --------------------------------------------------------


class NouvelleStructure(BaseModel):
    type: TypeStructure
    nom: str = Field(min_length=3, max_length=120)
    zone_id: int
    centre_id: int | None = None  # garderie : centre de santé partenaire

    @field_validator("nom", mode="before")
    @classmethod
    def propre(cls, v):
        return " ".join(v.split()) if isinstance(v, str) else v


SQL_STRUCTURES = """
select * from (
select case when h.kind = 'hopital' then 'hopital' else 'centre' end as type,
       h.id, h.name as nom, h.zone_id, z.name as zone, null::int as centre_id, null::text as centre,
       (select count(*) from profiles p where p.center_id = h.id and p.role = 'agent') as comptes,
       (select count(*) from children c where c.center_id = h.id) as enfants, z.district_id
from health_centers h left join zones z on z.id = h.zone_id
union all
select 'garderie', d.id, d.name, d.zone_id, z.name, d.center_id, h.name,
       (select count(*) from profiles p where p.daycare_id = d.id and p.role = 'educatrice'),
       (select count(*) from children c where c.daycare_id = d.id), z.district_id
from daycares d left join zones z on z.id = d.zone_id left join health_centers h on h.id = d.center_id
) s
where %(d)s::int is null or s.district_id = %(d)s::int
order by case type when 'hopital' then 1 when 'centre' then 2 else 3 end, nom
"""


@router.get("/structures")
async def lister_structures(request: Request, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn:
        d = district_de(await acteur(conn, utilisateur))
        zones = await (
            await conn.execute(
                """select z.id, z.name as nom, z.district_id, dt.name as district
                     from zones z left join districts dt on dt.id = z.district_id
                    where %(d)s::int is null or z.district_id = %(d)s::int order by z.name""",
                {"d": d},
            )
        ).fetchall()
        structures = await (await conn.execute(SQL_STRUCTURES, {"d": d})).fetchall()
    return {"zones": zones, "structures": structures}


@router.post("/structures", status_code=201)
async def creer_structure(request: Request, corps: NouvelleStructure, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await _zone_du_district(conn, corps.zone_id, district_de(await acteur(conn, utilisateur)))
        table = "daycares" if corps.type == "garderie" else "health_centers"
        doublon = await (
            await conn.execute(f"select 1 from {table} where lower(name) = lower(%s)", (corps.nom,))
        ).fetchone()
        if doublon:
            raise HTTPException(409, "une structure porte déjà ce nom")
        # Identifiants entiers sans séquence dans le schéma : verrou, puis max + 1.
        await conn.execute(f"lock table {table} in share row exclusive mode")
        if corps.type == "garderie":
            if corps.centre_id is not None and not await (
                await conn.execute("select 1 from health_centers where id = %s", (corps.centre_id,))
            ).fetchone():
                raise HTTPException(422, "centre de santé partenaire inconnu")
            ligne = await (
                await conn.execute(
                    """insert into daycares (id, name, zone_id, center_id)
                       values ((select coalesce(max(id), 0) + 1 from daycares), %s, %s, %s) returning id""",
                    (corps.nom, corps.zone_id, corps.centre_id),
                )
            ).fetchone()
        else:
            ligne = await (
                await conn.execute(
                    """insert into health_centers (id, name, zone_id, kind)
                       values ((select coalesce(max(id), 0) + 1 from health_centers), %s, %s, %s) returning id""",
                    (corps.nom, corps.zone_id, corps.type),
                )
            ).fetchone()
    return {"type": corps.type, "id": ligne["id"], "nom": corps.nom}


# ---------- Comptes -----------------------------------------------------------


class NouveauCompte(BaseModel):
    nom: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=5, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    role: RoleGere
    # Agent : hôpital ou centre ; éducatrice : garderie.
    structure_id: int | None = None

    @model_validator(mode="after")
    def rattachement(self):
        if self.role in ("agent", "educatrice") and self.structure_id is None:
            raise ValueError("un agent ou une éducatrice se rattache à une structure")
        if self.role == "pilotage" and self.structure_id is not None:
            raise ValueError("le pilotage est global : aucune structure")
        return self

    @field_validator("email", mode="before")
    @classmethod
    def minuscules(cls, v):
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("nom", mode="before")
    @classmethod
    def propre(cls, v):
        return " ".join(v.split()) if isinstance(v, str) else v


class EtatCompte(BaseModel):
    actif: bool


FONCTIONS = {"agent": "Agent de santé", "educatrice": "Éducatrice", "pilotage": "Pilotage national (UNICEF)"}

# Mot de passe provisoire : à changer à la première connexion, et valable un temps limité.
SQL_PROVISOIRE = """
update profiles set must_change_password = true,
       temp_password_expires_at = now() + make_interval(hours => %(heures)s)
 where id = %(id)s
"""


async def _inviter(request: Request, acces: Acces, nouveau_compte: bool, uid) -> str:
    """Envoie l'e-mail d'accès. Renvoie « envoyee », « non_configuree » ou « echec ».

    Un échec n'annule pas le compte : le mot de passe provisoire reste affiché une fois au
    pilotage, qui peut le transmettre en main propre.
    """
    try:
        await envoyer_acces(request.app.state.settings, acces, nouveau_compte)
    except CourrielNonConfigure:
        return "non_configuree"
    except (smtplib.SMTPException, OSError) as e:
        log.warning("e-mail d'accès non envoyé à %s : %s", acces.email, e)
        return "echec"
    async with request.app.state.pool.connection() as conn:
        await conn.execute("update profiles set invitation_sent_at = now() where id = %s", (uid,))
    return "envoyee"


SQL_COMPTES = """
select * from (
select p.id, p.full_name as nom, p.email, p.role, p.active as actif, p.created_at as cree_le,
       case when p.role = 'educatrice' then 'garderie'
            when h.kind = 'hopital' then 'hopital'
            when p.center_id is not null then 'centre' end as type_structure,
       coalesce(d.name, h.name, dt.name) as structure, coalesce(p.daycare_id, p.center_id) as structure_id,
       u.last_sign_in_at as derniere_connexion,
       coalesce(zd.district_id, zh.district_id, p.district_id) as district_id
from profiles p
left join health_centers h on h.id = p.center_id
left join zones zh on zh.id = h.zone_id
left join daycares d on d.id = p.daycare_id
left join zones zd on zd.id = d.zone_id
left join districts dt on dt.id = p.district_id
left join auth.users u on u.id = p.id
where p.role = any(%(roles)s::text[])
) c
where %(d)s::int is null or c.district_id = %(d)s::int
order by actif desc, role, structure, nom
"""


def roles_geres(a: dict) -> tuple[str, ...]:
    return ("agent", "educatrice", "pilotage")


SQL_DISTRICT_DU_COMPTE = """
select coalesce((select z.district_id from daycares d join zones z on z.id = d.zone_id where d.id = p.daycare_id),
                (select z.district_id from health_centers h join zones z on z.id = h.zone_id where h.id = p.center_id),
                p.district_id) as district_id
from profiles p where p.id = %s
"""


async def _compte_gere(conn, uid: UUID, a: dict | None = None) -> dict:
    """Le compte doit exister, avoir un rôle que l'acteur gère, et être dans son district."""
    a = a or {"role": "pilotage", "district_id": None}
    p = await (await conn.execute("select id, role from profiles where id = %s", (uid,))).fetchone()
    if not p:
        raise HTTPException(404, "compte introuvable")
    if p["role"] not in roles_geres(a):
        raise HTTPException(403, "ce compte ne se gère pas depuis cette page")
    d = district_de(a)
    if d is not None:
        ligne = await (await conn.execute(SQL_DISTRICT_DU_COMPTE, (uid,))).fetchone()
        if not ligne or ligne["district_id"] != d:
            raise HTTPException(403, "ce compte n'est pas dans votre district")
    return p


@router.get("/comptes")
async def lister_comptes(request: Request, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn:
        a = await acteur(conn, utilisateur)
        return await (
            await conn.execute(SQL_COMPTES, {"roles": list(roles_geres(a)), "d": district_de(a)})
        ).fetchall()


@router.post("/comptes", status_code=201)
async def creer_compte(request: Request, corps: NouveauCompte, utilisateur: Utilisateur = None):
    auth = auth_admin(request)
    pool = request.app.state.pool

    # 1. Le rôle doit être géré par le pilotage, et la structure correspondre au rôle.
    async with pool.connection() as conn:
        a = await acteur(conn, utilisateur)
        if corps.role not in roles_geres(a):
            raise HTTPException(403, "rôle non géré par le pilotage")
        if corps.role == "educatrice":
            s = await (
                await conn.execute(
                    "select d.name from daycares d where d.id = %s",
                    (corps.structure_id,),
                )
            ).fetchone()
            if not s:
                raise HTTPException(422, "une éducatrice se rattache à une garderie existante")
        elif corps.role == "agent":
            s = await (
                await conn.execute(
                    "select h.name from health_centers h where h.id = %s",
                    (corps.structure_id,),
                )
            ).fetchone()
            if not s:
                raise HTTPException(422, "un agent se rattache à un hôpital ou un centre de santé existant")
        else:
            s = {"name": "Pilotage national (UNICEF)"}
        if await (await conn.execute("select 1 from profiles where lower(email) = %s", (corps.email,))).fetchone():
            raise HTTPException(409, "un compte existe déjà avec cet e-mail")

    # 2. Compte de connexion (Supabase Auth), puis profil. Si le profil échoue, on annule.
    mot_de_passe = mot_de_passe_provisoire()
    uid = await auth.creer(corps.email, mot_de_passe, corps.nom)
    try:
        async with pool.connection() as conn, conn.transaction():
            createur = None
            if utilisateur and await (await conn.execute("select 1 from profiles where id = %s", (utilisateur,))).fetchone():
                createur = utilisateur
            await conn.execute(
                """insert into profiles (id, full_name, role, center_id, daycare_id, email, active, created_by)
                   values (%s, %s, %s, %s, %s, %s, true, %s)""",
                (
                    uid,
                    corps.nom,
                    corps.role,
                    corps.structure_id if corps.role == "agent" else None,
                    corps.structure_id if corps.role == "educatrice" else None,
                    corps.email,
                    createur,
                ),
            )
            await conn.execute(SQL_PROVISOIRE, {"id": uid, "heures": request.app.state.settings.mot_de_passe_provisoire_h})
    except Exception:
        await auth.supprimer(uid)
        raise

    acces = Acces(corps.nom, corps.email, FONCTIONS[corps.role], s["name"], mot_de_passe)
    invitation = await _inviter(request, acces, True, uid)
    return {
        "id": uid,
        "email": corps.email,
        "nom": corps.nom,
        "structure": s["name"],
        "mot_de_passe": mot_de_passe,
        "invitation": invitation,
    }


@router.patch("/comptes/{uid}")
async def changer_etat(request: Request, uid: UUID, corps: EtatCompte, utilisateur: Utilisateur = None):
    if utilisateur and utilisateur == uid:
        raise HTTPException(403, "vous ne pouvez pas désactiver votre propre compte")
    auth = auth_admin(request)
    async with request.app.state.pool.connection() as conn:
        await _compte_gere(conn, uid, await acteur(conn, utilisateur))
    # D'abord la connexion (Supabase Auth), puis la base : en cas d'échec, rien n'est à moitié fait.
    await auth.bannir(str(uid), not corps.actif)
    async with request.app.state.pool.connection() as conn:
        await conn.execute("update profiles set active = %s where id = %s", (corps.actif, uid))
    return {"id": str(uid), "actif": corps.actif}


# Liens vers un compte, détachés avant sa suppression (les données restent).
LIENS_COMPTE = (
    ("children", "created_by"),
    ("appointments", "recorded_by"),
    ("weigh_ins", "recorded_by"),
    ("profiles", "created_by"),
)


@router.post("/comptes/{uid}/supprimer")
async def supprimer_compte(request: Request, uid: UUID, utilisateur: Utilisateur = None):
    """Supprime définitivement un compte d'agent ou d'éducatrice.

    Tout se fait dans une transaction : si Supabase Auth refuse la suppression,
    la base est remise comme avant.
    """
    if utilisateur and utilisateur == uid:
        raise HTTPException(403, "vous ne pouvez pas supprimer votre propre compte")
    auth = auth_admin(request)
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await _compte_gere(conn, uid, await acteur(conn, utilisateur))
        for table, colonne in LIENS_COMPTE:
            await conn.execute(f"update {table} set {colonne} = null where {colonne} = %s", (uid,))
        await conn.execute("delete from profiles where id = %s", (uid,))
        await auth.supprimer(str(uid))
    return {"id": str(uid), "supprime": True}


@router.post("/comptes/{uid}/mot-de-passe")
async def reinitialiser(request: Request, uid: UUID, utilisateur: Utilisateur = None):
    auth = auth_admin(request)
    async with request.app.state.pool.connection() as conn:
        await _compte_gere(conn, uid, await acteur(conn, utilisateur))
        p = await (
            await conn.execute(
                """select p.full_name, p.email, p.role, coalesce(d.name, h.name, 'Pilotage national (UNICEF)') as structure
                     from profiles p left join daycares d on d.id = p.daycare_id
                     left join health_centers h on h.id = p.center_id where p.id = %s""",
                (uid,),
            )
        ).fetchone()
    mot_de_passe = mot_de_passe_provisoire()
    await auth.changer_mot_de_passe(str(uid), mot_de_passe)
    async with request.app.state.pool.connection() as conn:
        await conn.execute(SQL_PROVISOIRE, {"id": uid, "heures": request.app.state.settings.mot_de_passe_provisoire_h})
    invitation = "non_configuree"
    if p["email"]:
        acces = Acces(p["full_name"] or p["email"], p["email"], FONCTIONS.get(p["role"], p["role"]), p["structure"], mot_de_passe)
        invitation = await _inviter(request, acces, False, uid)
    return {"id": str(uid), "mot_de_passe": mot_de_passe, "invitation": invitation}
