"""Circuit complet sur un vrai Postgres (TEST_DATABASE_URL), sans appel à Meta.

    docker run -d --name devi-pg -e POSTGRES_PASSWORD=test -p 54329:5432 postgres:16
    TEST_DATABASE_URL=postgresql://postgres:test@localhost:54329/postgres uv run pytest
"""

import os
from pathlib import Path

import pytest
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.catalogue import Catalogue
from app.config import RACINE_DEPOT, Settings
from app.envoi import envoyer_lot
from app.reponses import (
    Accuse,
    Reponse,
    Retour,
    enregistrer_entrants,
    traiter_accuse,
    traiter_reponse,
    traiter_retour,
)
from app.whatsapp import FENETRE_FERMEE, ErreurWhatsApp

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL non défini")

ICI = Path(__file__).parent
AMA, ENYONAM, KODJO = "22890000001", "22890000002", "22890000003"


class FauxClient:
    simulation = True

    def __init__(self):
        self.envois: list[tuple[str, str]] = []

    async def envoyer_audio(self, telephone, chemin):
        self.envois.append((telephone, chemin.name))
        return f"wamid.audio{len(self.envois)}"

    async def envoyer_boutons(self, telephone, texte, boutons):
        self.envois.append((telephone, "boutons:" + "/".join(i for i, _ in boutons)))
        return f"wamid.boutons{len(self.envois)}"

    async def envoyer_modele(self, telephone, nom, langue):
        self.envois.append((telephone, f"modèle:{nom}"))
        return f"wamid.modele{len(self.envois)}"


class ClientFenetreFermee(FauxClient):
    """Meta refuse les vocaux : la base croit la fenêtre ouverte, mais elle ne l'est plus."""

    async def envoyer_audio(self, telephone, chemin):
        raise ErreurWhatsApp("Meta 400 : fenêtre de 24 h fermée", definitive=True, code=FENETRE_FERMEE)


@pytest.fixture
async def pool():
    pool = AsyncConnectionPool(URL, kwargs={"row_factory": dict_row, "autocommit": True}, open=False)
    await pool.open()
    async with pool.connection() as conn:
        await conn.execute((ICI / "schema_test.sql").read_text())
        await conn.execute((ICI.parents[2] / "sql" / "05b_whatsapp.sql").read_text())
        for script in ("27_fenetre_whatsapp", "28_retours_familles"):
            await conn.execute((ICI.parents[2] / "sql" / f"{script}.sql").read_text())
        await conn.execute(
            """
            insert into health_centers values (1, 'Centre de santé de Bè-Kpota'), (2, 'Centre de santé de Hanoukopé');
            insert into children (id, first_name, center_id) values
              ('00000000-0000-0000-0000-00000000000a', 'Ama', 1),
              ('00000000-0000-0000-0000-00000000000b', 'Enyonam', 1),
              ('00000000-0000-0000-0000-00000000000c', 'Kodjo', 2);
            insert into guardians (id, child_id, phone) values
              ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', '+228 90 00 00 01'),
              ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b', '+22890000002'),
              ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000c', '+22890000003');
            insert into appointments (id, child_id) values
              ('00000000-0000-0000-0000-0000000000a9', '00000000-0000-0000-0000-00000000000a');
            insert into messages (child_id, guardian_id, appointment_id, template_code, channel, scheduled_for) values
              -- Ama : veille du vaccin, puis relance après un vaccin manqué (canal voice chez Cherif)
              ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', null, 'J-1', 'whatsapp', now() - interval '2 hours'),
              ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a9', 'MISSED_3', 'voice', now() - interval '1 hour'),
              -- Ama : rappel trop ancien, puis rappel futur : aucun des deux ne part
              ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', null, 'J-2', 'whatsapp', now() - interval '3 days'),
              ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', null, 'J0', 'whatsapp', now() + interval '1 day'),
              -- Enyonam : prénom sans audio enregistré
              ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', null, 'J-1', 'whatsapp', now()),
              -- Kodjo : numéro hors liste autorisée (guardian_id vide -> tuteur principal)
              ('00000000-0000-0000-0000-00000000000c', null, null, 'J-2', 'whatsapp', now());
            """
        )
    yield pool
    async with pool.connection() as conn:
        await conn.execute("drop table if exists whatsapp_contacts")
    await pool.close()


async def _statuts(pool):
    async with pool.connection() as conn:
        cur = await conn.execute(
            "select c.first_name, m.template_code, m.status, m.response_key, m.error, m.audio_url "
            "from messages m join children c on c.id = m.child_id order by c.first_name, m.template_code"
        )
        return {(r["first_name"], r["template_code"]): r for r in await cur.fetchall()}


async def test_circuit_complet(pool):
    settings = Settings(database_url=URL, whatsapp_mode="live", destinataires_autorises=f"{AMA},{ENYONAM}")
    client = FauxClient()
    catalogue = Catalogue(RACINE_DEPOT)

    # 1. Envoi
    rapport = await envoyer_lot(pool, catalogue, client, settings)
    assert (rapport.envoyes, rapport.echecs, rapport.reportes) == (2, 1, 0)
    assert client.envois == [
        (AMA, "rappel_veille__Ama__be_kpota.ogg"),
        (AMA, "boutons:compris/question/aide"),
        (AMA, "manque_3j.ogg"),
        (AMA, "boutons:1/2"),
    ]
    s = await _statuts(pool)
    assert s[("Ama", "J-1")]["status"] == "sent"
    assert s[("Ama", "J-1")]["audio_url"] == "voix/audio/messages/rappel_veille__Ama__be_kpota.ogg"
    assert s[("Ama", "MISSED_3")]["status"] == "sent"
    assert s[("Ama", "J-2")]["status"] == "scheduled"  # trop ancien
    assert s[("Ama", "J0")]["status"] == "scheduled"  # futur
    assert s[("Enyonam", "J-1")]["status"] == "failed"
    assert "Enyonam" in s[("Enyonam", "J-1")]["error"]
    assert s[("Kodjo", "J-2")]["status"] == "scheduled"  # non autorisé

    # Un deuxième passage n'envoie rien de plus
    assert (await envoyer_lot(pool, catalogue, client, settings)).envoyes == 0

    # 2. La maman d'Ama touche « 2 » en réponse au message à boutons
    resultat = await traiter_reponse(pool, Reponse(AMA, 2, "wamid.boutons4"))
    assert resultat["renvoi"] == "reponse_empechement"
    # WhatsApp renvoie parfois le même événement : pas de doublon
    await traiter_reponse(pool, Reponse(AMA, 2, "wamid.boutons4"))
    rapport = await envoyer_lot(pool, catalogue, client, settings)
    assert rapport.envoyes == 1
    # Message de fin d'échange : pas de boutons après.
    assert client.envois[-1] == (AMA, "reponse_empechement.ogg")
    s = await _statuts(pool)
    assert s[("Ama", "MISSED_3")]["response_key"] == 2
    assert s[("Ama", "reponse_empechement")]["status"] == "sent"

    # Réponse d'un numéro sans relance : ignorée
    assert await traiter_reponse(pool, Reponse(ENYONAM, 1)) is None

    # 3. Accusés du vocal : « lu » puis un « distribué » en retard ne fait pas reculer le statut
    await traiter_accuse(pool, Accuse("wamid.audio3", "listened"))
    await traiter_accuse(pool, Accuse("wamid.audio3", "delivered"))
    assert (await _statuts(pool))[("Ama", "MISSED_3")]["status"] == "listened"


async def test_fenetre_fermee_invitation_puis_vocal(pool):
    settings = Settings(
        database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA, whatsapp_modele_invitation="vocal_en_attente"
    )
    client = FauxClient()
    catalogue = Catalogue(RACINE_DEPOT)

    # Ama n'a jamais écrit : un seul modèle pour ses deux messages, aucun vocal.
    rapport = await envoyer_lot(pool, catalogue, client, settings)
    assert (rapport.envoyes, rapport.invites) == (0, 2)
    assert client.envois == [(AMA, "modèle:vocal_en_attente")]
    s = await _statuts(pool)
    assert s[("Ama", "J-1")]["status"] == "scheduled"
    assert s[("Ama", "MISSED_3")]["status"] == "scheduled"

    # Tant que la famille n'a pas répondu, rien ne repart.
    assert (await envoyer_lot(pool, catalogue, client, settings)).invites == 0
    assert len(client.envois) == 1

    # La maman touche « Écouter » : les vocaux partent, dans l'ordre prévu.
    await enregistrer_entrants(pool, {AMA: 0})
    rapport = await envoyer_lot(pool, catalogue, client, settings)
    assert rapport.envoyes == 2
    assert client.envois[1:] == [
        (AMA, "rappel_veille__Ama__be_kpota.ogg"),
        (AMA, "boutons:compris/question/aide"),
        (AMA, "manque_3j.ogg"),
        (AMA, "boutons:1/2"),
    ]

    # Fenêtre ouverte : le message suivant part directement, sans modèle.
    async with pool.connection() as conn:
        await conn.execute("update messages set scheduled_for = now() where template_code = 'J0'")
    rapport = await envoyer_lot(pool, catalogue, client, settings)
    assert (rapport.envoyes, rapport.invites) == (1, 0)


async def test_fenetre_fermee_malgre_la_base(pool):
    """Meta répond 131047 alors que la base croyait la fenêtre ouverte : on invite au lieu d'échouer."""
    settings = Settings(
        database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA, whatsapp_modele_invitation="vocal_en_attente"
    )
    await enregistrer_entrants(pool, {AMA: 0})
    client = ClientFenetreFermee()

    rapport = await envoyer_lot(pool, Catalogue(RACINE_DEPOT), client, settings)
    assert (rapport.envoyes, rapport.invites, rapport.echecs) == (0, 2, 0)
    assert client.envois == [(AMA, "modèle:vocal_en_attente")]


async def test_invitation_non_remise(pool):
    settings = Settings(
        database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA, whatsapp_modele_invitation="vocal_en_attente"
    )
    client = FauxClient()
    await envoyer_lot(pool, Catalogue(RACINE_DEPOT), client, settings)

    await traiter_accuse(pool, Accuse("wamid.modele1", "failed", "Numéro inexistant"))
    s = await _statuts(pool)
    assert s[("Ama", "J-1")]["status"] == "failed"
    assert "Numéro inexistant" in s[("Ama", "J-1")]["error"]
    assert s[("Ama", "J0")]["status"] == "scheduled"  # pas encore invité


async def test_sans_modele_le_vocal_part_directement(pool):
    """Sans WHATSAPP_MODELE_INVITATION (numéro de test), comportement inchangé."""
    settings = Settings(database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA)
    rapport = await envoyer_lot(pool, Catalogue(RACINE_DEPOT), FauxClient(), settings)
    assert (rapport.envoyes, rapport.invites) == (2, 0)


async def _demandes(pool):
    async with pool.connection() as conn:
        cur = await conn.execute("select kind, child_id::text, handled_at from family_requests order by created_at")
        return await cur.fetchall()


async def test_retours_des_familles(pool):
    settings = Settings(database_url=URL, whatsapp_mode="live", destinataires_autorises=AMA)
    client = FauxClient()
    await envoyer_lot(pool, Catalogue(RACINE_DEPOT), client, settings)
    # wamid.boutons2 : boutons de retour du rappel J-1 ; wamid.boutons4 : boutons 1 / 2 de MISSED_3

    # « J'ai compris » : enregistré, aucune demande pour l'agent.
    resultat = await traiter_retour(pool, Retour(AMA, "compris", "wamid.boutons2"))
    assert resultat["demande_id"] is None
    assert (await _statuts(pool))[("Ama", "J-1")]["status"] == "sent"
    assert await _demandes(pool) == []

    # « J'ai besoin d'aide » : une demande pour l'agent du centre d'Ama, une seule même si répété.
    resultat = await traiter_retour(pool, Retour(AMA, "aide", "wamid.boutons2"))
    assert resultat["demande_id"] is not None
    await traiter_retour(pool, Retour(AMA, "aide", "wamid.boutons2"))
    demandes = await _demandes(pool)
    assert [(d["kind"], d["child_id"]) for d in demandes] == [("aide", "00000000-0000-0000-0000-00000000000a")]

    async with pool.connection() as conn:
        cur = await conn.execute("select feedback from messages where buttons_wa_id = 'wamid.boutons2'")
        assert (await cur.fetchone())["feedback"] == "aide"

    # Sans contexte (simulation), le retour va au dernier vocal à boutons de retour, jamais à MISSED_3.
    await traiter_retour(pool, Retour(AMA, "question"))
    assert [d["kind"] for d in await _demandes(pool)] == ["aide", "question"]

    # Numéro sans vocal à boutons : ignoré.
    assert await traiter_retour(pool, Retour(ENYONAM, "aide")) is None
