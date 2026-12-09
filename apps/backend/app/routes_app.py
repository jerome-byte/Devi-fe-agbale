"""Écritures de l'application (agent de santé, éducatrice).

L'application lit Supabase directement, en lecture seule. Toutes ses écritures passent
par ici, avec la connexion serveur : la base peut rester fermée à la clé publique (RLS).
Les calculs (dates de rendez-vous, z-score, statut, tendance) restent ceux de la base.
"""

import logging
from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request
from psycopg import errors
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import doublons
from .envoi import envoyer_lot
from .journal import journaliser, journaliser_consultation
from .securite import admin, roles_permis

router = APIRouter(prefix="/app", dependencies=[Depends(admin)])
log = logging.getLogger("devi.inscription")

# En-tête posé par le relais /api/backend : l'utilisateur connecté (défini avant le premier usage).
Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]

LANGUES = {"ewe": "ewe", "mina": "mina", "kabiye": "kabiye", "francais": "fr", "fr": "fr"}


class Dose(BaseModel):
    code: str  # vaccine_code de la base (BCG, PENTA...)
    dose: int


class DoseFaite(Dose):
    date: date


class Inscription(BaseModel):
    prenom: str = Field(min_length=1)
    sexe: Literal["F", "M"]
    naissance: date
    # Clé du catalogue audio : be_kpota | sylvanus_olympio. Facultatif : une éducatrice qui
    # inscrit un enfant depuis sa garderie n'a pas à choisir de centre de santé.
    centre: str | None = None
    tuteur_nom: str
    telephone: str
    langue: str = "ewe"
    acte_naissance: bool
    vaccins_faits: list[DoseFaite] = []
    poids_kg: float | None = None
    taille_cm: float | None = None
    # Accord donné par la mère après avoir écouté le vocal de consentement. Obligatoire :
    # la base ne doit jamais enregistrer un consentement qui n'a pas été demandé.
    consentement: bool = False
    # Anti-doublon (agent) : dossier existant choisi (« c'est le même enfant »), ou dossiers
    # écartés (« ce n'est pas le même »). L'éducatrice n'envoie jamais ces champs.
    doublon_de: UUID | None = None
    pas_doublon_de: list[UUID] = Field(default=[], max_length=20)


class RechercheDoublon(BaseModel):
    prenom: str = Field(min_length=1, max_length=80)
    naissance: date
    telephone: str = Field(min_length=4, max_length=40)


class DecisionDoublon(BaseModel):
    decision: Literal["meme", "different"]


class Vaccination(BaseModel):
    doses: list[Dose]
    date: date


class Pesee(BaseModel):
    date: date
    poids_kg: float = Field(gt=0, lt=40)
    taille_cm: float | None = Field(default=None, gt=20, lt=140)


class Acte(BaseModel):
    valeur: bool


class Presence(BaseModel):
    date: date
    present: bool


class Depistage(BaseModel):
    age_mois: int = Field(ge=0, le=72)
    resultat: Literal["ok", "a_surveiller", "a_orienter"]
    date: date
    # Réponses au questionnaire : { id de la question : oui / non }. Absent si saisi sans questionnaire.
    reponses: dict[str, bool] | None = Field(default=None, max_length=40)


TypeProbleme = Literal["fievre", "chute", "digestif", "alimentation", "respiration", "comportement", "autre"]


class NouveauSignalement(BaseModel):
    type: TypeProbleme
    note: str | None = Field(default=None, max_length=500)
    danger_vital: bool = False
    secours_appeles: bool = False


class SuiteSignalement(BaseModel):
    """Une étape de la chaîne : secours, parents prévenus, réponse des parents, clôture.

    Règle validée par Gerson (2 décembre) : en urgence vitale, l'éducatrice appelle d'abord les
    secours, puis les parents, en partant vers le centre de santé le plus proche, et l'UNICEF
    (pilotage) est alerté. Pour un autre problème, les parents d'abord. Jamais l'agent de santé.
    """

    # grave : le problème est devenu une urgence vitale (UNICEF alerté, secours à appeler) ;
    # secours : les secours ont été appelés.
    action: Literal["grave", "secours", "parents", "reponse", "clore"]
    # « secours » (parents d'accord pour appeler les secours) reste lisible pour les anciens
    # signalements ; l'écran ne le propose plus : une urgence vitale appelle les secours d'abord.
    reponse: Literal["viennent", "secours", "evacuation", "pas_de_reponse"] | None = None


SQL_DOSE_FAITE = """
update appointments a set status = 'done', done_at = %(date)s,
       recorded_by = (select id from profiles where id = %(par)s::uuid)
from vaccine_schedule s
where s.id = a.schedule_id and a.child_id = %(enfant)s
  and s.vaccine_code = %(code)s and s.dose = %(dose)s
"""


async def _id_centre(conn, catalogue, cle: str | None) -> int | None:
    if not cle:
        return None
    lignes = await (await conn.execute("select id, name from health_centers order by id")).fetchall()
    for ligne in lignes:
        if catalogue.centre_cle(ligne["name"]) == cle:
            return ligne["id"]
    raise HTTPException(422, f"centre « {cle} » absent de la table health_centers")


async def _centre_de(conn, utilisateur: UUID | None) -> int | None:
    """Centre de l'agent connecté (transmis par le relais de l'application)."""
    if not utilisateur:
        return None
    p = await (
        await conn.execute("select center_id from profiles where id = %s and role = 'agent'", (utilisateur,))
    ).fetchone()
    return p["center_id"] if p else None


async def _garderie_de(conn, utilisateur: UUID | None) -> dict | None:
    """Garderie de l'éducatrice connectée (id et zone), ou None."""
    if not utilisateur:
        return None
    return await (
        await conn.execute(
            """select d.id, d.zone_id from profiles p join daycares d on d.id = p.daycare_id
               where p.id = %s and p.role = 'educatrice'""",
            (utilisateur,),
        )
    ).fetchone()


async def enfant_accessible(conn, utilisateur: UUID | None, enfant_id: UUID, roles: tuple[str, ...]) -> dict:
    """Vérifie que l'utilisateur peut agir sur cet enfant, et renvoie l'enfant.

    Éducatrice : enfants de sa garderie. Agent : enfants de son centre, ou carnet qu'il a ouvert
    en scannant la carte d'un enfant d'un autre centre (sql/31). Sans en-tête
    utilisateur, l'appel vient d'un serveur de confiance (jeton du backend) et passe.
    """
    enfant = await (
        await conn.execute(
            """select c.id, c.first_name, c.center_id, c.daycare_id, d.center_id as centre_garderie
               from children c left join daycares d on d.id = c.daycare_id where c.id = %s""",
            (enfant_id,),
        )
    ).fetchone()
    if enfant is None:
        raise HTTPException(404, "enfant introuvable")
    if utilisateur is None:
        return enfant
    p = await (
        await conn.execute(
            "select role, center_id, daycare_id from profiles where id = %s and coalesce(active, true)", (utilisateur,)
        )
    ).fetchone()
    if p is None or p["role"] not in roles:
        raise HTTPException(403, "action non permise pour ce compte")
    if p["role"] == "educatrice" and (p["daycare_id"] is None or enfant["daycare_id"] != p["daycare_id"]):
        raise HTTPException(403, "cet enfant n'est pas inscrit dans votre garderie")
    # Hors de son centre : seulement avec un accès ouvert (enfant reçu en visite, sql/31).
    hors_centre = p["center_id"] is None or enfant["center_id"] != p["center_id"]
    if p["role"] == "agent" and hors_centre and not await _acces_hors_centre(conn, utilisateur, enfant_id):
        raise HTTPException(403, "cet enfant n'est pas suivi dans votre centre")
    return enfant


async def _acces_hors_centre(conn, utilisateur: UUID, enfant_id: UUID) -> bool:
    """Carnet ouvert à cet agent par le scan de la carte (hors_centre.py, sql/31)."""
    try:
        async with conn.transaction():
            ligne = await (
                await conn.execute(
                    "select 1 from acces_hors_centre where child_id = %s and profile_id = %s and expire_le > now()",
                    (enfant_id, utilisateur),
                )
            ).fetchone()
    except errors.UndefinedTable:
        return False
    return ligne is not None


async def _role(conn, utilisateur: UUID | None) -> str | None:
    if utilisateur is None:
        return None
    p = await (
        await conn.execute("select role from profiles where id = %s and coalesce(active, true)", (utilisateur,))
    ).fetchone()
    return p["role"] if p else None


# Cas grave (urgence vitale) : alerte à l'UNICEF (pilotage), avec le prénom et le numéro des
# parents copiés pour pouvoir agir. L'UNICEF ne lit pas le dossier de l'enfant.
SQL_ALERTE_UNICEF = """
update daycare_incidents i
   set life_threatening = true,
       unicef_alerted_at = coalesce(i.unicef_alerted_at, now()),
       child_first_name = c.first_name,
       parent_phone = (select g.phone from guardians g where g.child_id = c.id order by g.is_primary desc limit 1)
  from children c
 where c.id = i.child_id and i.id = %s
"""


@router.post("/enfants", status_code=201)
async def inscrire(
    request: Request,
    corps: Inscription,
    taches: BackgroundTasks,
    utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None,
):
    s = request.app.state
    if not corps.consentement:
        # La mère doit avoir écouté le vocal et donné son accord avant toute écriture.
        raise HTTPException(422, "L'accord de la mère est obligatoire pour inscrire l'enfant.")
    async with s.pool.connection() as conn, conn.transaction():
        # Un agent inscrit toujours dans son propre centre, y compris un centre créé par le pilotage.
        # Une éducatrice qui n'envoie pas de centre (inscription depuis sa garderie) donne
        # un enfant sans center_id : il sera rattaché plus tard, au premier passage au centre.
        centre_agent = await _centre_de(conn, utilisateur)
        centre_id = centre_agent or await _id_centre(conn, s.catalogue, corps.centre)
        # Une éducatrice inscrit dans sa garderie : sans cela, la base (RLS) lui cache
        # l'enfant qu'elle vient d'inscrire.
        garderie = await _garderie_de(conn, utilisateur)
        role = await _role(conn, utilisateur)
        # L'acte de naissance et les vaccins faits restent du ressort de l'agent de santé :
        # même si le formulaire de la garderie envoyait ces champs, le backend les ignore.
        acte = bool(corps.acte_naissance) if role != "educatrice" else False
        vaccins_faits = corps.vaccins_faits if role != "educatrice" else []

        # Anti-doublon : le même enfant déjà inscrit (garderie ou centre) ? Les trois critères
        # concordent : on complète son dossier. Doute : l'agent a tranché (doublon_de), ou le
        # doute est noté pour lui.
        liste = await doublons.candidats(
            conn, corps.prenom, corps.naissance, corps.telephone, role, centre_agent,
            garderie["id"] if garderie else None,
        )
        if corps.doublon_de is not None:
            if role == "educatrice":
                raise HTTPException(403, "action non permise pour ce compte")
            existant = doublons.verifier_choix(corps.doublon_de, liste)
        else:
            surs = [c for c in liste if doublons.certitude(c) == "sur" and c["id"] not in corps.pas_doublon_de]
            existant = surs[0] if surs else None
        if existant is not None:
            await _completer(conn, existant["id"], corps, utilisateur, role, centre_agent, garderie)
            await journaliser(
                conn, utilisateur, "inscription", existant["id"],
                {"dossier_existant": True, "choisi_par_l_agent": corps.doublon_de is not None, "consentement": True},
            )
            await conn.execute("select * from run_rules(current_date, %s, false, 0)", (existant["id"],))
            await _tracer_messages_inscription(conn, existant["id"], nouveau=False)
            taches.add_task(envoyer_lot, s.pool, s.catalogue, s.client, s.settings)
            return {"id": str(existant["id"]), "complete": True, "lieu": doublons.resume(existant)["lieu"]}
        # Le déclencheur de la base crée le calendrier vaccinal de l'enfant.
        enfant = await (
            await conn.execute(
                """insert into children (first_name, birth_date, sex, center_id, daycare_id, has_birth_certificate,
                                         zone_id, created_by)
                   values (%s, %s, %s, %s, %s, %s,
                           coalesce((select zone_id from health_centers where id = %s), %s),
                           (select id from profiles where id = %s))
                   returning id""",
                (
                    corps.prenom,
                    corps.naissance,
                    corps.sexe,
                    centre_id,
                    garderie["id"] if garderie else None,
                    acte,
                    centre_id,
                    garderie["zone_id"] if garderie else None,
                    utilisateur,
                ),
            )
        ).fetchone()
        enfant_id = enfant["id"]
        tuteur = await (
            await conn.execute(
                """insert into guardians (child_id, name, phone, language, channel_pref, is_primary, consent_at)
                   values (%s, %s, %s, %s, 'whatsapp', true,
                           case when %s then now() else null end) returning id""",
                (enfant_id, corps.tuteur_nom, corps.telephone, LANGUES.get(corps.langue, "ewe"), corps.consentement),
            )
        ).fetchone()
        # Vaccins déjà faits (carnet papier) : sans eux, l'enfant serait « en retard » dès l'inscription.
        for d in vaccins_faits:
            await conn.execute(
                SQL_DOSE_FAITE, {"enfant": enfant_id, "code": d.code, "dose": d.dose, "date": d.date, "par": utilisateur}
            )
        if corps.poids_kg:
            await conn.execute(
                """insert into weigh_ins (child_id, measured_at, weight_kg, height_cm, recorded_by)
                   values (%s, current_date, %s, %s, (select id from profiles where id = %s))""",
                (enfant_id, corps.poids_kg, corps.taille_cm, utilisateur),
            )
        await conn.execute(
            """insert into messages (child_id, guardian_id, template_code, channel, language, scheduled_for, status)
               values (%s, %s, 'WELCOME', 'whatsapp', %s, now(), 'scheduled')""",
            (enfant_id, tuteur["id"], LANGUES.get(corps.langue, "ewe")),
        )
        # La base calcule le reste (alertes pour l'agent : acte de naissance...). Lookback 0 : pas
        # de relance « vaccin manqué » le jour même pour un retard ancien. Les messages des règles
        # (acte, rappels...) ne partent pas le jour de l'inscription : sql/37 les décale à demain.
        await conn.execute("select * from run_rules(current_date, %s, false, 0)", (enfant_id,))
        await _tracer_messages_inscription(conn, enfant_id, nouveau=True)
        await journaliser(
            conn,
            utilisateur,
            "inscription",
            enfant_id,
            {"vaccins_faits": len(vaccins_faits), "pesee": bool(corps.poids_kg), "garderie": bool(garderie), "consentement": True},
        )
        # Doutes restants : écartés par l'agent, ou à trancher par lui (inscription par l'éducatrice).
        for c in liste:
            if c["id"] in corps.pas_doublon_de:
                await doublons.noter_doute(conn, enfant_id, c, "different", utilisateur, centre_agent)
            else:
                await doublons.noter_doute(conn, enfant_id, c, centre=centre_agent)

    taches.add_task(envoyer_lot, s.pool, s.catalogue, s.client, s.settings)
    return {"id": str(enfant_id), "complete": False}


async def _tracer_messages_inscription(conn, enfant_id: UUID, nouveau: bool) -> None:
    """Trace ce que l'inscription met en file d'envoi pour cet enfant.

    Nouvel enfant : seul WELCOME doit partir aujourd'hui (la carte de suivi s'affiche avec lui).
    Les messages des règles sont décalés à demain, à leur heure, par sql/37. Un autre message
    prévu pour aujourd'hui signifie que sql/37 manque sur la base, ou qu'une nouvelle règle
    doit être ajoutée à messages_automatiques(). Ne bloque pas l'inscription.
    """
    lignes = await (
        await conn.execute(
            """select template_code, scheduled_for, scheduled_for < current_date + 1 as aujourd_hui
                 from messages
                where child_id = %s and status = 'scheduled' and not is_simulated
                order by scheduled_for""",
            (enfant_id,),
        )
    ).fetchall()
    file = [f"{l['template_code']}@{l['scheduled_for']:%d/%m %H:%M}" for l in lignes if l["scheduled_for"]]
    if not nouveau:
        log.info("inscription (dossier existant) %s : messages en file %s", enfant_id, file)
        return
    log.info("inscription %s : messages en file %s", enfant_id, file)
    inattendus = [l["template_code"] for l in lignes if l["aujourd_hui"] and l["template_code"] != "WELCOME"]
    if inattendus:
        log.warning(
            "inscription %s : messages prévus aujourd'hui en plus de la bienvenue %s ; "
            "vérifier que sql/37_silence_inscription.sql est passé sur la base",
            enfant_id, inattendus,
        )


async def _completer(conn, enfant_id: UUID, corps: Inscription, utilisateur: UUID | None, role: str | None,
                     centre_agent: int | None, garderie: dict | None) -> None:
    """Complète le dossier existant avec ce que la nouvelle inscription apporte (anti-doublon)."""
    await conn.execute(
        """update children set
             center_id = coalesce(center_id, %(centre)s),
             daycare_id = coalesce(daycare_id, %(garderie)s),
             zone_id = coalesce(zone_id, (select zone_id from health_centers where id = %(centre)s), %(zone)s),
             has_birth_certificate = has_birth_certificate or %(acte)s,
             birth_cert_resolved_at = case when not has_birth_certificate and %(acte)s then current_date
                                           else birth_cert_resolved_at end
           where id = %(id)s""",
        {
            "id": enfant_id,
            "centre": centre_agent,
            "garderie": garderie["id"] if garderie else None,
            "zone": garderie["zone_id"] if garderie else None,
            # L'acte de naissance et les vaccins restent du ressort de l'agent.
            "acte": corps.acte_naissance if role != "educatrice" else False,
        },
    )
    # Deux numéros différents : les deux sont gardés (le nouveau comme second responsable).
    await conn.execute(
        """insert into guardians (child_id, name, phone, language, channel_pref, is_primary, consent_at)
           select %s, %s, %s, %s, 'whatsapp', false,
                  case when %s then now() else null end
            where not exists (select 1 from guardians g where g.child_id = %s
                               and telephone_cle(g.phone) = telephone_cle(%s))""",
        (enfant_id, corps.tuteur_nom, corps.telephone, LANGUES.get(corps.langue, "ewe"), corps.consentement, enfant_id, corps.telephone),
    )
    if role != "educatrice":
        for d in corps.vaccins_faits:
            await conn.execute(
                SQL_DOSE_FAITE, {"enfant": enfant_id, "code": d.code, "dose": d.dose, "date": d.date, "par": utilisateur}
            )
    if corps.poids_kg:
        await conn.execute(
            """insert into weigh_ins (child_id, measured_at, weight_kg, height_cm, recorded_by)
               select %s, current_date, %s, %s, (select id from profiles where id = %s)
                where not exists (select 1 from weigh_ins where child_id = %s and measured_at = current_date)""",
            (enfant_id, corps.poids_kg, corps.taille_cm, utilisateur, enfant_id),
        )


def _agent(utilisateur: UUID | None, role: str | None) -> None:
    """Les doublons : l'agent seulement, jamais l'éducatrice (en plus de la dépendance de la route)."""
    if utilisateur is not None and role != "agent":
        raise HTTPException(403, "action non permise pour ce compte")


@router.post("/enfants/doublons", dependencies=[Depends(roles_permis("agent"))])
async def chercher_doublons(request: Request, corps: RechercheDoublon, utilisateur: Utilisateur = None):
    """Avant d'inscrire : le même enfant est-il déjà inscrit (garderie ou centre) ? Agent seulement :
    l'éducatrice ne voit jamais cet écran."""
    async with request.app.state.pool.connection() as conn:
        role = await _role(conn, utilisateur)
        _agent(utilisateur, role)
        liste = await doublons.candidats(
            conn, corps.prenom, corps.naissance, corps.telephone, role, await _centre_de(conn, utilisateur), None
        )
    return [doublons.resume(c) for c in liste]


SQL_DOUTES = """
select dp.id, dp.raison, dp.created_at,
       n.id as n_id, n.first_name as n_prenom, n.birth_date as n_naissance, n.sex as n_sexe,
       (select g.phone from guardians g where g.child_id = n.id order by g.is_primary desc limit 1) as n_tel,
       concat_ws(' · ', nd.name, nh.name) as n_lieu, n.created_at as n_cree,
       e.id as e_id, e.first_name as e_prenom, e.birth_date as e_naissance, e.sex as e_sexe,
       (select g.phone from guardians g where g.child_id = e.id order by g.is_primary desc limit 1) as e_tel,
       concat_ws(' · ', ed.name, eh.name) as e_lieu, e.created_at as e_cree
  from doublons_possibles dp
  join children n on n.id = dp.child_id
  join children e on e.id = dp.candidat_id
  left join daycares nd on nd.id = n.daycare_id left join health_centers nh on nh.id = n.center_id
  left join daycares ed on ed.id = e.daycare_id left join health_centers eh on eh.id = e.center_id
 where dp.statut = 'a_verifier'
   and (%(centre)s::int is null or dp.center_id = %(centre)s::int)
 order by dp.created_at
 limit 50
"""


def _fiche(l: dict, p: str) -> dict:
    return {
        "id": str(l[f"{p}_id"]),
        "prenom": l[f"{p}_prenom"],
        "naissance": l[f"{p}_naissance"].isoformat(),
        "sexe": l[f"{p}_sexe"],
        "telephone": doublons.masquer(l[f"{p}_tel"]),
        "lieu": l[f"{p}_lieu"] or "Sans structure",
        "inscrit_le": l[f"{p}_cree"].date().isoformat(),
    }


@router.get("/doublons", dependencies=[Depends(roles_permis("agent"))])
async def lister_doublons(request: Request, utilisateur: Utilisateur = None):
    """Doutes à trancher par l'agent de ce centre (deux dossiers, peut-être le même enfant)."""
    async with request.app.state.pool.connection() as conn:
        role = await _role(conn, utilisateur)
        _agent(utilisateur, role)
        centre = await _centre_de(conn, utilisateur) if role == "agent" else None
        if role == "agent" and centre is None:
            return []
        lignes = await (await conn.execute(SQL_DOUTES, {"centre": centre})).fetchall()
    return [
        {"id": str(l["id"]), "raison": l["raison"], "nouveau": _fiche(l, "n"), "existant": _fiche(l, "e")}
        for l in lignes
    ]


@router.post("/doublons/{doute_id}", dependencies=[Depends(roles_permis("agent"))])
async def trancher_doublon(request: Request, doute_id: UUID, corps: DecisionDoublon, utilisateur: Utilisateur = None):
    """L'agent tranche : même enfant (les deux dossiers sont réunis dans le plus ancien) ou enfants différents."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        d = await (
            await conn.execute(
                "select child_id, candidat_id, center_id, statut from doublons_possibles where id = %s for update",
                (doute_id,),
            )
        ).fetchone()
        if d is None or d["statut"] != "a_verifier":
            raise HTTPException(404, "doute introuvable ou déjà tranché")
        role = await _role(conn, utilisateur)
        _agent(utilisateur, role)
        if role == "agent" and d["center_id"] != await _centre_de(conn, utilisateur):
            raise HTTPException(403, "ce doute concerne un autre centre")
        if corps.decision == "different":
            await conn.execute(
                "update doublons_possibles set statut = 'different', decided_by = (select id from profiles where id = %s), "
                "decided_at = now() where id = %s",
                (utilisateur, doute_id),
            )
            return {"ok": True, "garde": None}
        # Même enfant : le dossier existant (le plus ancien) est gardé et complété.
        garder, retirer = d["candidat_id"], d["child_id"]
        await journaliser(conn, utilisateur, "fusion", garder, {"dossier_reuni": str(retirer)})
        await conn.execute(
            "select fusionner_enfants(%s, %s, (select id from profiles where id = %s))", (garder, retirer, utilisateur)
        )
    return {"ok": True, "garde": str(garder)}




@router.post("/enfants/{enfant_id}/vaccins")
async def vacciner(request: Request, enfant_id: UUID, corps: Vaccination, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn, conn.transaction():
        # Les vaccins : l'agent de santé du centre de l'enfant, jamais l'éducatrice.
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent",))
        for d in corps.doses:
            await conn.execute(
                SQL_DOSE_FAITE, {"enfant": enfant_id, "code": d.code, "dose": d.dose, "date": corps.date, "par": utilisateur}
            )
        await journaliser(
            conn, utilisateur, "vaccination", enfant_id,
            {"doses": [f"{d.code} {d.dose}" for d in corps.doses], "date": corps.date.isoformat()},
        )
    return {"ok": True}


@router.post("/enfants/{enfant_id}/pesees", status_code=201)
async def peser(request: Request, enfant_id: UUID, corps: Pesee, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent", "educatrice"))
        # Une seule mesure par jour : une nouvelle saisie corrige celle du jour.
        await conn.execute(
            "delete from weigh_ins where child_id = %s and measured_at = %s", (enfant_id, corps.date)
        )
        # z-score, statut et tendance sont calculés par le déclencheur de la base.
        ligne = await (
            await conn.execute(
                """insert into weigh_ins (child_id, measured_at, weight_kg, height_cm, recorded_by)
                   values (%s, %s, %s, %s, (select id from profiles where id = %s))
                   returning z_score, status, trend""",
                (enfant_id, corps.date, corps.poids_kg, corps.taille_cm, utilisateur),
            )
        ).fetchone()
        await journaliser(
            conn, utilisateur, "pesee", enfant_id,
            {"date": corps.date.isoformat(), "poids_kg": corps.poids_kg, "taille_cm": corps.taille_cm},
        )
        # Les alertes de croissance viennent de la base (règles R6, R7) : on lance les règles pour
        # cet enfant tout de suite, sans attendre le passage horaire. Les alertes qui ne tiennent
        # plus sont fermées par le déclencheur de la pesée (sql/17_alertes_risque.sql).
        await conn.execute("select * from run_rules(current_date, %s, false, 0)", (enfant_id,))
    return ligne


@router.patch("/enfants/{enfant_id}/acte")
async def acte(request: Request, enfant_id: UUID, corps: Acte, utilisateur: Utilisateur = None):
    async with request.app.state.pool.connection() as conn, conn.transaction():
        # L'acte de naissance : l'agent de santé seulement (caché à l'éducatrice).
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent",))
        await conn.execute(
            """update children set has_birth_certificate = %s,
                      birth_cert_resolved_at = case when %s then current_date end
               where id = %s""",
            (corps.valeur, corps.valeur, enfant_id),
        )
        await journaliser(conn, utilisateur, "acte_naissance", enfant_id, {"obtenu": corps.valeur})
        if not corps.valeur:
            # Acte retiré : l'alerte « acte manquant » revient (règle R5).
            await conn.execute("select * from run_rules(current_date, %s, false, 0)", (enfant_id,))
    return {"ok": True}


class TraitementAlerte(BaseModel):
    """L'agent (ou l'éducatrice) prend l'alerte en charge, ou la résout."""

    action: Literal["prise_en_charge", "resolue"]


@router.post("/alertes/{alerte_id}")
async def traiter_alerte(request: Request, alerte_id: UUID, corps: TraitementAlerte, utilisateur: Utilisateur = None):
    """Alerte de la table alerts : seulement une alerte destinée à son rôle, dans son centre ou sa garderie."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        a = await (
            await conn.execute("select child_id, type, target_role, status from alerts where id = %s for update", (alerte_id,))
        ).fetchone()
        if a is None:
            raise HTTPException(404, "alerte introuvable")
        if a["target_role"] not in ("agent", "educatrice"):
            raise HTTPException(403, "alerte non destinée à ce compte")
        await enfant_accessible(conn, utilisateur, a["child_id"], (a["target_role"],))
        if corps.action == "prise_en_charge":
            await conn.execute("update alerts set status = 'acknowledged' where id = %s and status = 'open'", (alerte_id,))
        else:
            await conn.execute(
                """update alerts set status = 'resolved', resolved_at = now()
                   where id = %s and status in ('open', 'acknowledged')""",
                (alerte_id,),
            )
        await journaliser(conn, utilisateur, "alerte", a["child_id"], {"type": a["type"], "action": corps.action})
    return {"ok": True}


@router.post("/demandes/{demande_id}/traitee")
async def demande_traitee(request: Request, demande_id: UUID, utilisateur: Utilisateur = None):
    """Question ou demande d'aide d'une famille, traitée par l'agent du centre (sql/28_retours_familles.sql)."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        d = await (
            await conn.execute("select child_id, kind from family_requests where id = %s for update", (demande_id,))
        ).fetchone()
        if d is None:
            raise HTTPException(404, "demande introuvable")
        await enfant_accessible(conn, utilisateur, d["child_id"], ("agent",))
        ligne = await (
            await conn.execute(
                """update family_requests f
                      set handled_at = coalesce(f.handled_at, now()),
                          handled_by = coalesce(f.handled_by, (select full_name from profiles where id = %s), 'serveur')
                    where f.id = %s
                returning f.handled_at""",
                (utilisateur, demande_id),
            )
        ).fetchone()
        await journaliser(conn, utilisateur, "demande", d["child_id"], {"type": d["kind"]})
    return {"ok": True, "traitee_le": ligne["handled_at"]}


@router.post("/enfants/{enfant_id}/reimpression")
async def reimpression(request: Request, enfant_id: UUID, utilisateur: Utilisateur = None):
    """Carte imprimée de nouveau (carte perdue ou abîmée) : notée au journal.

    L'ancienne carte reste valable : le QR ne porte que l'identifiant de l'enfant, qui ne donne
    accès à rien sans un compte d'agent ou d'éducatrice.
    """
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent", "educatrice"))
        await journaliser(conn, utilisateur, "reimpression", enfant_id)
    return {"ok": True}


@router.post("/enfants/{enfant_id}/recapitulatif")
async def recapitulatif(request: Request, enfant_id: UUID, utilisateur: Utilisateur = None):
    """Récapitulatif à 6 ans imprimé pour l'entrée à l'école : noté au journal (agent seulement)."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent",))
        await journaliser(conn, utilisateur, "recapitulatif", enfant_id)
    return {"ok": True}


@router.post("/enfants/{enfant_id}/consultation")
async def consultation(request: Request, enfant_id: UUID, utilisateur: Utilisateur = None):
    """L'utilisateur a ouvert le dossier de l'enfant : noté dans le journal des actions
    (une fois par personne et par dossier toutes les 10 minutes)."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent", "educatrice"))
        notee = await journaliser_consultation(conn, utilisateur, enfant_id)
    return {"ok": True, "notee": notee}


# ---------- Garderie : présences, dépistages, problèmes signalés ----------


@router.post("/enfants/{enfant_id}/presences")
async def presence(
    request: Request,
    enfant_id: UUID,
    corps: Presence,
    utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None,
):
    """Arrivée de l'enfant à la garderie (present = true), ou annulation d'un pointage erroné."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        enfant = await enfant_accessible(conn, utilisateur, enfant_id, ("educatrice",))
        if corps.present:
            await conn.execute(
                """insert into attendances (child_id, day, daycare_id, recorded_by)
                   values (%s, %s, %s, (select id from profiles where id = %s))
                   on conflict (child_id, day) do nothing""",
                (enfant_id, corps.date, enfant["daycare_id"], utilisateur),
            )
        else:
            await conn.execute("delete from attendances where child_id = %s and day = %s", (enfant_id, corps.date))
        await journaliser(conn, utilisateur, "presence", enfant_id, {"date": corps.date.isoformat(), "present": corps.present})
    return {"ok": True}


@router.post("/enfants/{enfant_id}/depistages", status_code=201)
async def depistage(
    request: Request,
    enfant_id: UUID,
    corps: Depistage,
    utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None,
):
    """Résultat d'un dépistage.

    « À orienter » : l'éducatrice (ou l'agent) propose aux parents d'aller consulter, ou les
    oriente vers un pédiatre (Gerson, 2 décembre) ; plus de vocal d'orientation automatique.
    """
    async with request.app.state.pool.connection() as conn, conn.transaction():
        enfant = await enfant_accessible(conn, utilisateur, enfant_id, ("educatrice", "agent"))
        await conn.execute(
            """insert into screenings (child_id, age_months, result, screened_at, daycare_id, recorded_by, answers)
               values (%s, %s, %s, %s, %s, (select id from profiles where id = %s), %s)
               on conflict (child_id, age_months) do update
                 set result = excluded.result, screened_at = excluded.screened_at,
                     recorded_by = excluded.recorded_by, answers = excluded.answers""",
            (
                enfant_id,
                corps.age_mois,
                corps.resultat,
                corps.date,
                enfant["daycare_id"],
                utilisateur,
                Jsonb(corps.reponses) if corps.reponses is not None else None,
            ),
        )
        await journaliser(conn, utilisateur, "depistage", enfant_id, {"age_mois": corps.age_mois, "resultat": corps.resultat})
    return {"ok": True}


class PassageSpecialiste(BaseModel):
    """Après un dépistage « à orienter » : l'enfant a vu le spécialiste (sql/21_specialiste.sql)."""

    age_mois: int = Field(ge=0, le=72)
    vu_le: date
    note: str | None = Field(default=None, max_length=500)


@router.post("/enfants/{enfant_id}/specialiste")
async def specialiste(request: Request, enfant_id: UUID, corps: PassageSpecialiste, utilisateur: Utilisateur = None):
    """L'agent note le passage chez le spécialiste : l'alerte « referral » de l'enfant se ferme."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await enfant_accessible(conn, utilisateur, enfant_id, ("agent",))
        ligne = await (
            await conn.execute(
                """update screenings set specialiste_vu_le = %s, specialiste_note = %s,
                          specialiste_note_par = (select id from profiles where id = %s)
                    where child_id = %s and age_months = %s and result = 'a_orienter'
                    returning child_id""",
                (corps.vu_le, (corps.note or "").strip() or None, utilisateur, enfant_id, corps.age_mois),
            )
        ).fetchone()
        if ligne is None:
            raise HTTPException(404, "aucun dépistage « à orienter » à cet âge")
        # Plus aucun dépistage « à orienter » en attente : l'alerte se ferme.
        await conn.execute(
            """update alerts set status = 'resolved', resolved_at = now()
                where child_id = %s and type = 'referral' and status in ('open', 'acknowledged')
                  and not exists (select 1 from screenings s where s.child_id = %s
                                   and s.result = 'a_orienter' and s.specialiste_vu_le is null)""",
            (enfant_id, enfant_id),
        )
        await journaliser(
            conn, utilisateur, "specialiste", enfant_id, {"age_mois": corps.age_mois, "vu_le": corps.vu_le.isoformat()}
        )
    return {"ok": True}


@router.post("/enfants/{enfant_id}/signalements", status_code=201)
async def signaler(
    request: Request,
    enfant_id: UUID,
    corps: NouveauSignalement,
    utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None,
):
    """Problème signalé par l'éducatrice. Urgence vitale : l'UNICEF est alerté tout de suite.
    La suite (secours, parents, clôture) passe par PATCH /signalements/{id}."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        enfant = await enfant_accessible(conn, utilisateur, enfant_id, ("educatrice",))
        ligne = await (
            await conn.execute(
                """insert into daycare_incidents (child_id, daycare_id, center_id, kind, note, life_threatening,
                                                  emergency_called_at, created_by)
                   values (%s, %s, %s, %s, %s, %s, case when %s then now() end,
                           (select id from profiles where id = %s))
                   returning id""",
                (
                    enfant_id,
                    enfant["daycare_id"],
                    enfant["center_id"] or enfant["centre_garderie"],
                    corps.type,
                    (corps.note or "").strip() or None,
                    corps.danger_vital,
                    corps.secours_appeles,
                    utilisateur,
                ),
            )
        ).fetchone()
        if corps.danger_vital:
            await conn.execute(SQL_ALERTE_UNICEF, (ligne["id"],))
        await journaliser(
            conn, utilisateur, "signalement", enfant_id, {"type": corps.type, "danger_vital": corps.danger_vital}
        )
    return {"id": str(ligne["id"])}


@router.patch("/signalements/{signalement_id}")
async def suite_signalement(
    request: Request,
    signalement_id: UUID,
    corps: SuiteSignalement,
    utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None,
):
    """Étape suivante d'un signalement, par l'éducatrice de la garderie de l'enfant."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        sig = await (
            await conn.execute(
                "select id, child_id, closed_at from daycare_incidents where id = %s for update",
                (signalement_id,),
            )
        ).fetchone()
        if sig is None:
            raise HTTPException(404, "signalement introuvable")
        if sig["closed_at"] is not None:
            raise HTTPException(409, "ce signalement est déjà clos")
        await enfant_accessible(conn, utilisateur, sig["child_id"], ("educatrice",))

        if corps.action == "grave":
            # Le problème est devenu grave : l'UNICEF est alerté ; l'écran propose d'appeler les secours.
            await conn.execute(SQL_ALERTE_UNICEF, (signalement_id,))
        elif corps.action == "secours":
            # Secours appelés (un cas grave est toujours alerté à l'UNICEF).
            await conn.execute(
                "update daycare_incidents set emergency_called_at = coalesce(emergency_called_at, now()) where id = %s",
                (signalement_id,),
            )
            await conn.execute(SQL_ALERTE_UNICEF, (signalement_id,))
        elif corps.action == "parents":
            # Seul l'appel est proposé : le vocal enregistré par l'éducatrice a été retiré.
            await conn.execute(
                "update daycare_incidents set parents_contacted_at = now() where id = %s",
                (signalement_id,),
            )
        elif corps.action == "reponse":
            if corps.reponse is None:
                raise HTTPException(422, "préciser la réponse des parents")
            await conn.execute(
                """update daycare_incidents set parents_answer = %s, parents_answered_at = now(),
                          parents_contacted_at = coalesce(parents_contacted_at, now())
                   where id = %s""",
                (corps.reponse, signalement_id),
            )
            if corps.reponse == "secours":
                await conn.execute(SQL_ALERTE_UNICEF, (signalement_id,))
        else:
            await conn.execute("update daycare_incidents set closed_at = now() where id = %s", (signalement_id,))
        await journaliser(
            conn, utilisateur, "signalement_suite", sig["child_id"],
            {"action": corps.action, **({"reponse": corps.reponse} if corps.reponse else {})},
        )
    return {"ok": True}


@router.post("/signalements/{signalement_id}/vu")
async def signalement_vu(
    request: Request,
    signalement_id: UUID,
    utilisateur: Annotated[UUID | None, Header(alias="x-devi-utilisateur")] = None,
):
    """L'UNICEF (pilotage global) a pris en charge une urgence vitale signalée par une garderie.

    Le pilotage est national : il voit et marque toutes les urgences, sans filtre de district.
    """
    async with request.app.state.pool.connection() as conn:
        if utilisateur is not None:
            role = await _role(conn, utilisateur)
            if role != "pilotage":
                raise HTTPException(403, "réservé au pilotage")
        ligne = await (
            await conn.execute(
                """update daycare_incidents
                      set unicef_seen_at = coalesce(unicef_seen_at, now())
                    where id = %s and unicef_alerted_at is not null
                    returning id""",
                (signalement_id,),
            )
        ).fetchone()
    if ligne is None:
        raise HTTPException(404, "alerte introuvable")
    return {"ok": True}


# Annonces vocales du pilotage : apps/backend/app/annonces.py (règles de confidentialité).


@router.post("/messages/{message_id}/ecoute")
async def ecoute(request: Request, message_id: UUID, utilisateur: Utilisateur = None):
    """La mère a écouté le vocal sur le téléphone simulé de la démo.

    Avec le vrai WhatsApp, l'écoute vient des accusés de lecture (webhook) : cette route ne sert
    qu'en simulation, et seulement pour un enfant du centre de l'agent connecté.
    """
    if not request.app.state.settings.simulation:
        raise HTTPException(409, "disponible seulement en mode simulation")
    async with request.app.state.pool.connection() as conn, conn.transaction():
        m = await (await conn.execute("select child_id from messages where id = %s", (message_id,))).fetchone()
        if m is None:
            raise HTTPException(404, "message introuvable")
        await enfant_accessible(conn, utilisateur, m["child_id"], ("agent",))
        await conn.execute(
            "update messages set status = 'listened' where id = %s and status in ('sent', 'delivered')",
            (message_id,),
        )
    return {"ok": True}
