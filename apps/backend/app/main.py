"""Backend ɖevi ƒe agbalẽ : envoi WhatsApp des messages décidés par la base, et webhook des réponses.

Circuit (voix/README_voix.md) :
1. la base (run_rules, Cherif) écrit une ligne `messages` en statut « scheduled » ;
2. ce backend l'envoie sur WhatsApp et la passe à « sent » ;
3. le webhook reçoit la réponse « 1 » / « 2 » et met en file reponse_vient / reponse_empechement ;
4. la base alerte l'agent et le tableau de bord affiche le journal ;
5. un vocal resté sans écoute est relancé par un appel WhatsApp (relance.py).
"""

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from dataclasses import asdict
from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
)
from fastapi.responses import PlainTextResponse
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from pydantic import BaseModel

from .annonces import router as router_annonces
from .catalogue import Catalogue
from .comptes import router as router_comptes
from .config import Settings, chiffres, get_settings
from .connexion import router as router_connexion
from .envoi import envoyer_lot
from .famille import repondre_demandes_carnet
from .famille import router_app as router_famille_app
from .famille import router_public as router_famille
from .hors_centre import router as router_hors_centre
from .journal import journaliser
from .mot_de_passe_oublie import router as router_mot_de_passe_oublie
from .relance import (
    Appels,
    enregistrer_permission,
    relancer_lot,
    traiter_evenement_appel,
)
from .reponses import (
    Reponse,
    Retour,
    enregistrer_entrants,
    lire_evenements,
    signature_valide,
    traiter_accuse,
    traiter_reponse,
    traiter_retour,
)
from .routes_app import enfant_accessible
from .routes_app import router as router_app
from .securite import admin
from .whatsapp import ClientMeta, ClientSimulation, ErreurWhatsApp

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s : %(message)s")
log = logging.getLogger("devi")


async def _boucle(nom: str, intervalle_s: int, action) -> None:
    while True:
        try:
            await action()
        except Exception:  # la boucle ne doit jamais s'arrêter sur une erreur ponctuelle
            log.exception("boucle %s : erreur", nom)
        await asyncio.sleep(intervalle_s)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.verifier()

    # prepare_threshold=None : compatible avec le pooler de Supabase.
    pool = AsyncConnectionPool(
        settings.database_url,
        kwargs={"row_factory": dict_row, "autocommit": True, "prepare_threshold": None},
        min_size=1,
        max_size=5,
        open=False,
    )
    await pool.open()

    client = (
        ClientSimulation()
        if settings.simulation
        else ClientMeta(settings.whatsapp_token, settings.whatsapp_phone_number_id, settings.whatsapp_api_version)
    )
    app.state.settings = settings
    app.state.pool = pool
    app.state.catalogue = Catalogue(settings.voix_racine)
    app.state.client = client
    # Appels WhatsApp : mode live seulement (la simulation n'a pas de téléphonie).
    app.state.appels = None if settings.simulation else Appels(client, settings.serveurs_stun)
    log.info(
        "mode %s, familles réelles : %s, numéros autorisés (démo) : %s, envois automatiques de %d h à %d h",
        settings.whatsapp_mode,
        "oui" if settings.familles_ouvertes else "non",
        settings.filtre_destinataires or ("aucun" if settings.familles_ouvertes else "tous"),
        settings.envoi_heure_debut,
        settings.envoi_heure_fin,
    )
    if settings.whatsapp_mode == "live" and settings.familles_ouvertes and not settings.whatsapp_modele_invitation:
        log.warning(
            "ENVOI_FAMILLES=true sans WHATSAPP_MODELE_INVITATION : une maman qui n'a jamais écrit au numéro "
            "ne recevra pas les vocaux (règle des 24 h de WhatsApp, erreur 131047)"
        )

    taches = []
    if settings.envoi_intervalle_s > 0:
        taches.append(asyncio.create_task(_boucle("envoi", settings.envoi_intervalle_s, lambda: envoyer(app))))
    if settings.regles_intervalle_s > 0:
        taches.append(asyncio.create_task(_boucle("règles", settings.regles_intervalle_s, lambda: run_rules(app))))
    if settings.relance_appel_delai_h > 0:
        taches.append(asyncio.create_task(_boucle("relance", settings.relance_intervalle_s, lambda: relancer(app))))

    yield

    for t in taches:
        t.cancel()
    if app.state.appels:
        await app.state.appels.fermer()
    if isinstance(client, ClientMeta):
        await client.fermer()
    await pool.close()


app = FastAPI(title="ɖevi ƒe agbalẽ — backend", lifespan=lifespan)
app.include_router(router_app)
app.include_router(router_annonces)
app.include_router(router_comptes)
app.include_router(router_connexion)
app.include_router(router_mot_de_passe_oublie)
app.include_router(router_hors_centre)
app.include_router(router_famille_app)
app.include_router(router_famille)


async def envoyer(app: FastAPI):
    s = app.state
    return await envoyer_lot(s.pool, s.catalogue, s.client, s.settings)


async def relancer(app: FastAPI, delai_h: int | None = None):
    s = app.state
    return await relancer_lot(s.pool, s.catalogue, s.appels, s.settings, delai_h)


async def run_rules(app: FastAPI, jour: date | None = None) -> list[dict]:
    async with app.state.pool.connection() as conn:
        if jour is None:
            cur = await conn.execute("select rule, n from run_rules()")
        else:
            cur = await conn.execute("select rule, n from run_rules(%s::date)", (jour,))
        return await cur.fetchall()


# ---------- Santé -------------------------------------------------------------


@app.get("/sante")
async def sante(request: Request):
    async with request.app.state.pool.connection() as conn:
        await conn.execute("select 1")
    return {"ok": True, "mode": request.app.state.settings.whatsapp_mode}


# ---------- Webhook WhatsApp --------------------------------------------------


@app.get("/webhook/whatsapp", response_class=PlainTextResponse)
async def verifier_webhook(
    request: Request,
    mode: Annotated[str | None, Query(alias="hub.mode")] = None,
    jeton: Annotated[str | None, Query(alias="hub.verify_token")] = None,
    challenge: Annotated[str | None, Query(alias="hub.challenge")] = None,
):
    attendu = request.app.state.settings.whatsapp_verify_token
    if mode == "subscribe" and attendu and jeton == attendu and challenge:
        return challenge
    raise HTTPException(403, "vérification refusée")


@app.post("/webhook/whatsapp")
async def webhook(request: Request, taches: BackgroundTasks):
    settings: Settings = request.app.state.settings
    corps = await request.body()
    # Toujours signé par Meta, simulation comprise : sans secret, n'importe qui sur Internet
    # pouvait envoyer de fausses réponses « 1 » / « 2 » (audit du 3 décembre). En simulation,
    # les réponses passent par /simulation/reponse, protégée par le jeton du backend.
    if not settings.whatsapp_app_secret:
        raise HTTPException(503, "WHATSAPP_APP_SECRET non configuré")
    if not signature_valide(settings.whatsapp_app_secret, corps, request.headers.get("x-hub-signature-256")):
        raise HTTPException(401, "signature invalide")

    try:
        ev = lire_evenements(json.loads(corps))
    except ValueError:
        raise HTTPException(400, "JSON invalide")

    pool = request.app.state.pool
    await enregistrer_entrants(pool, ev.entrants)
    traitees = [r for r in [await traiter_reponse(pool, rep) for rep in ev.reponses] if r]
    retours = [r for r in [await traiter_retour(pool, ret) for ret in ev.retours] if r]
    for accuse in ev.accuses:
        await traiter_accuse(pool, accuse)
    for permission in ev.permissions:
        await enregistrer_permission(pool, permission)
    if request.app.state.appels:
        for evenement in ev.appels:
            await traiter_evenement_appel(pool, request.app.state.appels, evenement)
    if ev.demandes_carnet:
        # « carnet » : lien de l'espace famille, par enfant inscrit avec ce numéro.
        s = request.app.state
        taches.add_task(repondre_demandes_carnet, pool, s.client, s.settings, ev.demandes_carnet)
    if traitees or ev.entrants:
        # Envoyer tout de suite reponse_vient / reponse_empechement, et les vocaux
        # qui attendaient la réouverture de la fenêtre, sans attendre la boucle.
        taches.add_task(envoyer, request.app)
    return {
        "reponses": len(traitees),
        "retours": len(retours),
        "accuses": len(ev.accuses),
        "entrants": len(ev.entrants),
        "appels": len(ev.appels),
    }


# ---------- Administration (démo, tableau de bord) ----------------------------


@app.post("/admin/envoyer", dependencies=[Depends(admin)])
async def admin_envoyer(request: Request):
    """Envoie maintenant tous les messages dus."""
    return asdict(await envoyer(request.app))


@app.post("/admin/regles", dependencies=[Depends(admin)])
async def admin_regles(request: Request, jour: date | None = None, envoyer_ensuite: bool = True):
    """Lance le moteur de règles de la base (run_rules), puis envoie ce qu'il a décidé."""
    regles = await run_rules(request.app, jour)
    rapport = asdict(await envoyer(request.app)) if envoyer_ensuite else None
    return {"regles": regles, "envoi": rapport}


@app.get("/admin/messages", dependencies=[Depends(admin)])
async def admin_messages(
    request: Request,
    statut: Literal["scheduled", "sent", "delivered", "listened", "failed"] | None = None,
    limite: int = 50,
):
    async with request.app.state.pool.connection() as conn:
        cur = await conn.execute(
            """
            select m.id, m.template_code, m.channel, m.status, m.scheduled_for, m.sent_at,
                   m.response_key, m.responded_at, m.feedback, m.feedback_at, m.error, m.attempts,
                   m.audio_url, m.is_simulated, m.invited_at,
                   m.call_status, m.called_at, m.call_duration_s, m.call_error,
                   c.first_name, g.phone
            from messages m
            join children c on c.id = m.child_id
            left join guardians g on g.id = m.guardian_id
            where %(statut)s::text is null or m.status = %(statut)s::text
            order by coalesce(m.sent_at, m.scheduled_for) desc nulls last
            limit %(limite)s
            """,
            {"statut": statut, "limite": min(limite, 500)},
        )
        return await cur.fetchall()


@app.post("/admin/appels/activer", dependencies=[Depends(admin)])
async def admin_activer_appels(request: Request):
    """Active les appels WhatsApp sur le numéro du projet (une seule fois)."""
    if request.app.state.appels is None:
        raise HTTPException(409, "disponible seulement en mode live")
    try:
        await request.app.state.client.activer_appels()
    except ErreurWhatsApp as e:
        raise HTTPException(502, str(e))
    return {"ok": True}


@app.post("/admin/relance", dependencies=[Depends(admin)])
async def admin_relance(request: Request, delai_h: int | None = Query(default=None, ge=0)):
    """Relance maintenant par appel. Avec `delai_h` (démo : 0), ignore le délai et les heures d'appel."""
    if request.app.state.appels is None:
        raise HTTPException(409, "disponible seulement en mode live")
    return asdict(await relancer(request.app, delai_h))


Evenement = Literal["J-2", "J-1", "J0", "MISSED_3", "MISSED_7"]
Utilisateur = Annotated[UUID | None, Header(alias="x-devi-utilisateur")]


async def _demo_permise(conn, utilisateur: UUID | None, child_id: UUID) -> None:
    """Démo active (table parametres) et enfant du centre de l'agent connecté.

    Avant le 3 décembre, n'importe quel compte connecté pouvait effacer les messages et les
    alertes de n'importe quel enfant par ces routes.
    """
    actif = await (await conn.execute("select demo_active() as actif")).fetchone()
    if not actif["actif"]:
        raise HTTPException(403, "fonctions de démonstration désactivées")
    await enfant_accessible(conn, utilisateur, child_id, ("agent",))


@app.post("/admin/demo/{child_id}/reset", dependencies=[Depends(admin)])
async def admin_demo_reset(request: Request, child_id: UUID, utilisateur: Utilisateur = None):
    """Remet l'enfant à zéro entre deux répétitions (sql/06b_demo_envoi.sql)."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await _demo_permise(conn, utilisateur, child_id)
        await conn.execute("select demo_reset_envoi(%s)", (child_id,))
        await journaliser(conn, utilisateur, "demo", child_id, {"etape": "remise à zéro"})
    return {"ok": True}


@app.post("/admin/demo/{child_id}/{evenement}", dependencies=[Depends(admin)])
async def admin_demo(request: Request, child_id: UUID, evenement: Evenement, utilisateur: Utilisateur = None):
    """Avance rapide de la démo, avec envoi réel sur WhatsApp (sql/06b_demo_envoi.sql)."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await _demo_permise(conn, utilisateur, child_id)
        cur = await conn.execute("select * from demo_envoyer(%s, %s)", (child_id, evenement))
        regles = await cur.fetchall()
        await journaliser(conn, utilisateur, "demo", child_id, {"etape": evenement})
    return {"regles": regles, "envoi": asdict(await envoyer(request.app))}


# ---------- Simulation : la famille touche un bouton sans passer par Meta -------


class ReponseSimulee(BaseModel):
    telephone: str
    # 1 : viendra ; 2 : empêchement ; 0 : ne plus recevoir les annonces.
    cle: Literal[0, 1, 2]


# Un enfant de ce numéro suivi dans le centre de l'agent connecté.
SQL_NUMERO_DU_CENTRE = r"""
select 1 from guardians g join children c on c.id = g.child_id
where regexp_replace(g.phone, '\D', '', 'g') = %(tel)s
  and c.center_id = (select center_id from profiles where id = %(utilisateur)s and role = 'agent' and coalesce(active, true))
limit 1
"""


async def _simulation_permise(request: Request, telephone: str, utilisateur: UUID | None) -> None:
    if not request.app.state.settings.simulation:
        raise HTTPException(409, "disponible seulement en mode simulation")
    if utilisateur is None:
        return
    # L'agent ne simule que la réponse d'une famille de son centre.
    async with request.app.state.pool.connection() as conn:
        role = await (
            await conn.execute("select role from profiles where id = %s and coalesce(active, true)", (utilisateur,))
        ).fetchone()
        if role is None or role["role"] != "agent" or not await (
            await conn.execute(SQL_NUMERO_DU_CENTRE, {"tel": telephone, "utilisateur": utilisateur})
        ).fetchone():
            raise HTTPException(403, "ce numéro n'est pas celui d'une famille de votre centre")


@app.post("/simulation/reponse", dependencies=[Depends(admin)])
async def simuler_reponse(request: Request, corps: ReponseSimulee, utilisateur: Utilisateur = None):
    telephone = chiffres(corps.telephone)
    await _simulation_permise(request, telephone, utilisateur)
    await enregistrer_entrants(request.app.state.pool, {telephone: 0})
    resultat = await traiter_reponse(request.app.state.pool, Reponse(telephone, corps.cle))
    if resultat is None:
        raise HTTPException(404, "aucune relance MISSED_3 envoyée à ce numéro" if corps.cle else "numéro inconnu")
    rapport = await envoyer(request.app)
    return {**resultat, "envoi": asdict(rapport)}


class RetourSimule(BaseModel):
    telephone: str
    retour: Literal["compris", "question", "aide"]


@app.post("/simulation/retour", dependencies=[Depends(admin)])
async def simuler_retour(request: Request, corps: RetourSimule, utilisateur: Utilisateur = None):
    telephone = chiffres(corps.telephone)
    await _simulation_permise(request, telephone, utilisateur)
    await enregistrer_entrants(request.app.state.pool, {telephone: 0})
    resultat = await traiter_retour(request.app.state.pool, Retour(telephone, corps.retour))
    if resultat is None:
        raise HTTPException(404, "aucun vocal à boutons envoyé à ce numéro")
    return resultat
