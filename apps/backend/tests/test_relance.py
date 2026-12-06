"""Relance par appel : webhooks d'appel, requêtes Meta, audio WebRTC, puis circuit sur Postgres."""

import asyncio
import json
import os
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.catalogue import Catalogue
from app.config import RACINE_DEPOT, Settings
from app.envoi import envoyer_lot
from app.relance import (
    Appels,
    demander_permissions,
    enregistrer_permission,
    heure_d_appel,
    relancer_lot,
    traiter_evenement_appel,
)
from app.reponses import (
    EvenementAppel,
    PermissionAppel,
    enregistrer_entrants,
    lire_evenements,
)
from app.webrtc import OCTETS, PisteVocal, Session, decouper
from app.whatsapp import PERMISSION_APPEL_PERMANENTE, ClientMeta, ErreurWhatsApp

catalogue = Catalogue(RACINE_DEPOT)
AUDIO = catalogue.resoudre("MISSED_3", None, None).chemin


# ---------- Webhook ----------


def test_lecture_autorisations_et_appels():
    ev = lire_evenements(
        {"entry": [{"changes": [{"value": {
            "messages": [
                {"from": "22890000001", "type": "interactive", "context": {"id": "wamid.P"},
                 "interactive": {"type": "call_permission_reply", "call_permission_reply": {
                     "response": "accept", "is_permanent": False, "expiration_timestamp": "1768550400",
                     "response_source": "user_action"}}},
                {"from": "22890000002", "type": "interactive",
                 "interactive": {"type": "call_permission_reply", "call_permission_reply": {
                     "response": "accept", "is_permanent": True, "response_source": "user_action"}}},
                {"from": "22890000003", "type": "interactive",
                 "interactive": {"type": "call_permission_reply", "call_permission_reply": {
                     "response": "reject", "response_source": "user_action"}}},
            ],
            "calls": [
                {"id": "wacid.A", "event": "connect", "direction": "BUSINESS_INITIATED",
                 "session": {"sdp_type": "answer", "sdp": "v=0..."}},
                {"id": "wacid.A", "event": "terminate", "status": "COMPLETED", "duration": 42},
                {"id": "wacid.B", "event": "terminate", "status": "COMPLETED"},
                {"id": "wacid.C", "event": "terminate", "status": "FAILED",
                 "errors": [{"code": 138021, "message": "Réseau"}]},
            ],
            "statuses": [
                {"id": "wacid.A", "type": "call", "status": "RINGING"},
                {"id": "wacid.A", "type": "call", "status": "ACCEPTED"},
                {"id": "wamid.X", "status": "read"},
            ],
        }}]}]}
    )
    assert ev.permissions == [
        PermissionAppel("22890000001", acceptee=True, permanente=False, expiration=1768550400),
        PermissionAppel("22890000002", acceptee=True, permanente=True),
        PermissionAppel("22890000003", acceptee=False),
    ]
    assert ev.appels == [
        EvenementAppel("wacid.A", "connect", sdp="v=0..."),
        EvenementAppel("wacid.A", "terminate", duree=42),
        EvenementAppel("wacid.B", "terminate"),
        EvenementAppel("wacid.C", "terminate", echec=True, erreur="Réseau"),
        EvenementAppel("wacid.A", "ringing"),
        EvenementAppel("wacid.A", "accepted"),
    ]
    # Les réponses d'autorisation ne sont ni des réponses 1 / 2 ni des retours, mais ouvrent la fenêtre.
    assert ev.reponses == [] and ev.retours == []
    assert set(ev.entrants) == {"22890000001", "22890000002", "22890000003"}
    assert [a.wa_message_id for a in ev.accuses] == ["wamid.X"]


# ---------- Client Meta ----------


async def test_client_meta_appels():
    appels = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        appels.append((requete.url.path, json.loads(requete.content)))
        if requete.url.path.endswith("/calls") and json.loads(requete.content)["action"] == "connect":
            return httpx.Response(200, json={"messaging_product": "whatsapp", "calls": [{"id": "wacid.1"}]})
        if requete.url.path.endswith("/messages"):
            return httpx.Response(200, json={"messages": [{"id": "wamid.P"}]})
        return httpx.Response(200, json={"success": True})

    client = ClientMeta("J", "123", "v21.0", httpx.AsyncClient(transport=httpx.MockTransport(repondre)))
    await client.activer_appels()
    assert await client.demander_permission_appel("22890000001", "Texte") == "wamid.P"
    assert await client.appeler("22890000001", "v=0 offre", "message-1") == "wacid.1"
    await client.raccrocher("wacid.1")

    assert appels[0] == ("/v21.0/123/settings", {"calling": {"status": "ENABLED"}})
    assert appels[1][1]["interactive"] == {
        "type": "call_permission_request",
        "action": {"name": "call_permission_request"},
        "body": {"text": "Texte"},
    }
    assert appels[2] == ("/v21.0/123/calls", {
        "messaging_product": "whatsapp", "to": "22890000001", "action": "connect",
        "session": {"sdp_type": "offer", "sdp": "v=0 offre"}, "biz_opaque_callback_data": "message-1",
    })
    assert appels[3] == ("/v21.0/123/calls", {"messaging_product": "whatsapp", "call_id": "wacid.1", "action": "terminate"})


# ---------- Audio ----------


def test_decoupage_en_trames_de_20_ms():
    trames = decouper(AUDIO)
    assert len(trames) > 100
    assert {len(t) for t in trames} == {OCTETS}


async def test_piste_silence_puis_vocal():
    vocal = [b"\x01" * OCTETS] * 3
    piste = PisteVocal(vocal, repetitions=2, pause_s=0.02)
    # Avant le décroché : silence, sans fin.
    for _ in range(3):
        assert bytes((await piste.recv()).planes[0])[:OCTETS] == bytes(OCTETS)
    assert not piste.terminee.is_set()

    piste.demarrer()
    lu = [bytes((await piste.recv()).planes[0])[:OCTETS] for _ in range(9)]
    assert lu.count(b"\x01" * OCTETS) == 6  # deux fois le vocal
    await piste.recv()
    assert piste.terminee.is_set()


async def test_offre_sdp():
    session = await Session.ouvrir(decouper(AUDIO)[:10], [])
    try:
        assert "opus/48000/2" in session.offre
        assert "a=candidate" in session.offre  # pas de trickle ICE : candidats dans l'offre
        assert "a=setup:actpass" in session.offre
    finally:
        await session.fermer()


def test_heures_d_appel():
    s = Settings(database_url="postgresql://x")
    assert heure_d_appel(s, datetime(2026, 12, 6, 10, tzinfo=UTC))
    assert not heure_d_appel(s, datetime(2026, 12, 6, 19, tzinfo=UTC))
    assert not heure_d_appel(s, datetime(2026, 12, 6, 6, tzinfo=UTC))


# ---------- Circuit sur Postgres ----------

URL = os.environ.get("TEST_DATABASE_URL")
ICI = Path(__file__).parent
AMA = "22890000001"


class FausseTelephonie:
    def __init__(self):
        self.appels: list[str] = []
        self.raccroches: list[str] = []
        self.permissions: list[str] = []
        self.erreur_permission: ErreurWhatsApp | None = None

    async def appeler(self, telephone, sdp, opaque):
        assert "opus" in sdp
        self.appels.append(telephone)
        return f"wacid.{len(self.appels)}"

    async def raccrocher(self, call_id):
        self.raccroches.append(call_id)

    async def demander_permission_appel(self, telephone, texte):
        if self.erreur_permission:
            raise self.erreur_permission
        self.permissions.append(telephone)
        return "wamid.permission"


class FauxClient:
    simulation = False

    async def envoyer_audio(self, telephone, chemin):
        return f"wamid.audio.{chemin.name}"

    async def envoyer_boutons(self, telephone, texte, boutons):
        return f"wamid.boutons.{len(boutons)}"


@pytest.fixture
async def pool():
    if not URL:
        pytest.skip("TEST_DATABASE_URL non défini")
    pool = AsyncConnectionPool(URL, kwargs={"row_factory": dict_row, "autocommit": True}, open=False)
    await pool.open()
    async with pool.connection() as conn:
        await conn.execute((ICI / "schema_test.sql").read_text())
        for script in ("05b_whatsapp", "27_fenetre_whatsapp", "28_retours_familles", "29_relance_appel"):
            await conn.execute((ICI.parents[2] / "sql" / f"{script}.sql").read_text())
        await conn.execute(
            """
            insert into health_centers values (1, 'Centre de santé de Bè-Kpota');
            insert into children (id, first_name, center_id) values ('00000000-0000-0000-0000-00000000000a', 'Ama', 1);
            insert into guardians (id, child_id, phone) values
              ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', '+228 90 00 00 01');
            insert into messages (child_id, guardian_id, template_code, channel, scheduled_for) values
              ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'J-1', 'whatsapp', now()),
              ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'J-2', 'whatsapp', now());
            """
        )
    yield pool
    async with pool.connection() as conn:
        await conn.execute("drop table if exists whatsapp_contacts")
    await pool.close()


async def _messages(pool):
    async with pool.connection() as conn:
        cur = await conn.execute(
            "select template_code, status, call_id, call_status, call_duration_s from messages order by template_code"
        )
        return {r["template_code"]: r for r in await cur.fetchall()}


async def test_autorisation_puis_relance_par_appel(pool):
    settings = Settings(database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA)
    telephonie = FausseTelephonie()
    appels = Appels(telephonie, [])
    try:
        await envoyer_lot(pool, catalogue, FauxClient(), settings)

        # Pas d'autorisation : aucun appel. La mère écrit : la demande d'autorisation part, une seule fois.
        assert (await relancer_lot(pool, catalogue, appels, settings, delai_h=0)).appels == 0
        await enregistrer_entrants(pool, {AMA: 0})
        assert (await relancer_lot(pool, catalogue, appels, settings, delai_h=0)).permissions_demandees == 1
        assert (await relancer_lot(pool, catalogue, appels, settings, delai_h=0)).permissions_demandees == 0
        assert telephonie.permissions == [AMA]

        # Elle accepte pour 7 jours : un seul appel par jour, pour le plus ancien vocal non écouté.
        expiration = int(datetime.now(UTC).timestamp()) + 7 * 86400
        await enregistrer_permission(pool, PermissionAppel(AMA, acceptee=True, expiration=expiration))
        rapport = await relancer_lot(pool, catalogue, appels, settings, delai_h=0)
        assert rapport.appels == 1
        assert telephonie.appels == [AMA]
        assert list(appels.sessions) == ["wacid.1"]
        assert (await relancer_lot(pool, catalogue, appels, settings, delai_h=0)).appels == 0

        m = await _messages(pool)
        relance = next(v for v in m.values() if v["call_id"] == "wacid.1")
        assert relance["call_status"] == "initiated"

        # Elle décroche : le vocal démarre ; à la fin de l'appel, le vocal passe à « écouté ».
        await traiter_evenement_appel(pool, appels, EvenementAppel("wacid.1", "ringing"))
        await traiter_evenement_appel(pool, appels, EvenementAppel("wacid.1", "accepted"))
        assert appels.sessions["wacid.1"].piste._position == 0
        await traiter_evenement_appel(pool, appels, EvenementAppel("wacid.1", "terminate", duree=38))
        assert appels.sessions == {}
        relance = next(v for v in (await _messages(pool)).values() if v["call_id"] == "wacid.1")
        assert (relance["status"], relance["call_status"], relance["call_duration_s"]) == ("listened", "completed", 38)
    finally:
        await appels.fermer()


async def test_appel_sans_reponse(pool):
    settings = Settings(database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA)
    appels = Appels(FausseTelephonie(), [])
    try:
        await envoyer_lot(pool, catalogue, FauxClient(), settings)
        await enregistrer_permission(pool, PermissionAppel(AMA, acceptee=True, permanente=True))
        await relancer_lot(pool, catalogue, appels, settings, delai_h=0)
        await traiter_evenement_appel(pool, appels, EvenementAppel("wacid.1", "terminate"))
        relance = next(v for v in (await _messages(pool)).values() if v["call_id"] == "wacid.1")
        assert (relance["status"], relance["call_status"]) == ("sent", "unanswered")
    finally:
        await appels.fermer()


async def test_autorisation_permanente_deja_donnee(pool):
    settings = Settings(database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA)
    telephonie = FausseTelephonie()
    telephonie.erreur_permission = ErreurWhatsApp("déjà autorisé", definitive=True, code=PERMISSION_APPEL_PERMANENTE)
    await enregistrer_entrants(pool, {AMA: 0})
    assert await demander_permissions(pool, telephonie, settings) == 0
    async with pool.connection() as conn:
        cur = await conn.execute("select call_permission from whatsapp_contacts where phone = %s", (AMA,))
        assert (await cur.fetchone())["call_permission"] == "permanent"


async def test_raccroche_a_la_fin_du_vocal():
    telephonie = FausseTelephonie()
    appels = Appels(telephonie, [])
    call_id = await appels.lancer(AMA, AUDIO, "m")
    session = appels.sessions[call_id]
    session.piste._programme = session.piste._programme[:3]
    session.piste.demarrer()
    # Personne ne consomme la piste ici (pas de connexion) : on la lit comme le ferait aiortc.
    while not session.piste.terminee.is_set():
        await session.piste.recv()
    await asyncio.sleep(0.05)
    assert telephonie.raccroches == [call_id]
    assert appels.sessions == {}
