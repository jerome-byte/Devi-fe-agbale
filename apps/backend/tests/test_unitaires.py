import hashlib
import hmac
import json

import httpx
import pytest

from app.catalogue import RETOURS, AudioIntrouvable, Catalogue
from app.config import RACINE_DEPOT
from app.reponses import Accuse, Reponse, Retour, lire_evenements, signature_valide
from app.whatsapp import FENETRE_FERMEE, ClientMeta, ErreurWhatsApp

catalogue = Catalogue(RACINE_DEPOT)


# ---------- Catalogue ----------


@pytest.mark.parametrize(
    "code, prenom, centre, attendu",
    [
        ("WELCOME", "Kofi", None, "voix/audio/messages/bienvenue.ogg"),
        ("J-2", None, None, "voix/audio/messages/rappel_j2.ogg"),
        ("J-1", "Ama", "Centre de santé de Bè-Kpota", "voix/audio/messages/rappel_veille__Ama__be_kpota.ogg"),
        ("J0", "kossi", "CHU Sylvanus Olympio", "voix/audio/messages/rappel_jour_j__Kosi__sylvanus_olympio.ogg"),
        ("MISSED_3", "Yao", None, "voix/audio/messages/manque_3j.ogg"),
        ("BIRTH_CERT", "Akossiwa", None, "voix/audio/messages/acte_naissance__Akosiwa.ogg"),
        ("reponse_vient", None, None, "voix/audio/messages/reponse_vient.ogg"),
        # Les 5 centres ajoutés le 4 déc. (noms tels qu'ils sont dans la base, sql/03_seed_demo.sql)
        ("J-1", "Ama", "Centre de santé de Hanoukopé", "voix/audio/messages/rappel_veille__Ama__hanoukope.ogg"),
        ("J-1", "Ama", "Centre de santé d'Adidogomé", "voix/audio/messages/rappel_veille__Ama__adidogome.ogg"),
        ("J-1", "Ama", "Centre de santé d'Agoè", "voix/audio/messages/rappel_veille__Ama__agoe.ogg"),
        ("J0", "Yao", "Centre de santé de Djidjolé", "voix/audio/messages/rappel_jour_j__Yao__djidjole.ogg"),
        ("J0", "Yao", "Centre de santé de Baguida", "voix/audio/messages/rappel_jour_j__Yao__baguida.ogg"),
        ("VITAMINE_A", "Sena", None, "voix/audio/messages/rappel_vitamine_a__Sena.ogg"),
        ("DEPARASITAGE", "Sena", None, "voix/audio/messages/rappel_deparasitage__Sena.ogg"),
    ],
)
def test_resolution_audio(code, prenom, centre, attendu):
    audio = catalogue.resoudre(code, prenom, centre)
    assert audio.relatif == attendu
    assert audio.chemin.is_file()


def test_boutons():
    # « Vaccin manqué » garde ses boutons 1 / 2 ; les vocaux d'information ont les boutons de retour.
    assert catalogue.resoudre("MISSED_3", None, None).boutons == [("1", "1"), ("2", "2")]
    assert catalogue.resoudre("J-2", None, None).boutons == RETOURS
    # Les annonces de masse du pilotage n'en ont pas (la famille répond « 0 » pour se désabonner),
    # ni les messages qui terminent un échange.
    assert catalogue.resoudre("annonce_vaccination", None, None).boutons == []
    assert catalogue.resoudre("reponse_vient", None, None).boutons == []
    assert catalogue.resoudre("reponse_empechement", None, None).boutons == []
    # Le premier message (bienvenue, avec la carte de suivi) arrive seul, sans boutons (8 déc.).
    assert catalogue.resoudre("WELCOME", None, None).boutons == []
    assert catalogue.resoudre("PESEE", "Ama", "Centre de santé de Bè-Kpota").boutons == RETOURS
    assert catalogue.resoudre("BIRTH_CERT", "Ama", "Centre de santé de Bè-Kpota").boutons == RETOURS


def test_listes_de_retour_identiques():
    # Même liste côté backend (vrai WhatsApp) et côté application (téléphone simulé).
    import re
    from pathlib import Path

    from app.catalogue import AVEC_RETOUR

    voix_ts = (Path(__file__).parents[2] / "frontend" / "src" / "lib" / "voix.ts").read_text(encoding="utf-8")
    bloc = re.search(r"const AVEC_RETOUR = new Set\(\[(.*?)\]\)", voix_ts, re.S).group(1)
    assert set(re.findall(r'"([a-z0-9_]+)"', bloc)) == AVEC_RETOUR
    # WhatsApp limite le libellé d'un bouton à 20 caractères.
    assert all(len(libelle) <= 20 for _, libelle in RETOURS)


def test_texte_des_boutons_rempli():
    texte = catalogue.resoudre("J-1", "Ama", "Centre de santé de Bè-Kpota").texte
    assert "Ama" in texte
    assert "{" not in texte


@pytest.mark.parametrize(
    "code, prenom, centre",
    [
        ("J-1", "Enyonam", "Centre de santé de Bè-Kpota"),  # prénom sans audio
        ("J-1", "Ama", "Clinique Biasa"),  # centre créé par le pilotage : pas d'audio
        ("INCONNU", None, None),
    ],
)
def test_audio_introuvable(code, prenom, centre):
    with pytest.raises(AudioIntrouvable):
        catalogue.resoudre(code, prenom, centre)


# ---------- Webhook ----------


def _payload(messages=(), statuses=()):
    return {"entry": [{"changes": [{"value": {"messages": list(messages), "statuses": list(statuses)}}]}]}


def test_lecture_bouton_texte_et_accuses():
    ev = lire_evenements(
        _payload(
            messages=[
                {"from": "22890000001", "type": "interactive", "context": {"id": "wamid.A"}, "timestamp": "1700000000",
                 "interactive": {"type": "button_reply", "button_reply": {"id": "2", "title": "2"}}},
                {"from": "22890000002", "type": "text", "text": {"body": " 1 "}, "timestamp": "1700000100"},
                {"from": "22890000003", "type": "text", "text": {"body": "bonjour"}, "timestamp": "1700000200"},
                {"from": "22890000004", "type": "button", "button": {"payload": "Écouter", "text": "Écouter"}},
                {"from": "22890000003", "type": "audio", "audio": {"id": "x"}, "timestamp": "1700000150"},
                {"from": "22890000005", "type": "interactive", "context": {"id": "wamid.E"},
                 "interactive": {"type": "button_reply", "button_reply": {"id": "aide", "title": "J'ai besoin d'aide"}}},
                {"from": "22890000006", "type": "text", "text": {"body": "aide"}},
            ],
            statuses=[
                {"id": "wamid.B", "status": "read"},
                {"id": "wamid.C", "status": "failed", "errors": [{"title": "Numéro invalide"}]},
                {"id": "wamid.D", "status": "deleted"},
            ],
        )
    )
    assert ev.reponses == [Reponse("22890000001", 2, "wamid.A"), Reponse("22890000002", 1, None)]
    # Un retour n'est reconnu que sur un bouton, pas sur un mot tapé.
    assert ev.retours == [Retour("22890000005", "aide", "wamid.E")]
    assert ev.accuses == [Accuse("wamid.B", "listened"), Accuse("wamid.C", "failed", "Numéro invalide")]
    # Tout message reçu ouvre la fenêtre, y compris « bonjour » et le bouton du modèle d'invitation.
    assert ev.entrants == {
        "22890000001": 1700000000,
        "22890000002": 1700000100,
        "22890000003": 1700000200,
        "22890000004": 0,
        "22890000005": 0,
        "22890000006": 0,
    }


def test_signature():
    corps = b'{"a":1}'
    sig = "sha256=" + hmac.new(b"secret", corps, hashlib.sha256).hexdigest()
    assert signature_valide("secret", corps, sig)
    assert not signature_valide("autre", corps, sig)
    assert not signature_valide("secret", corps, None)


# ---------- Client Meta (sans réseau) ----------


async def test_client_meta_televerse_une_fois_puis_envoie():
    appels = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        appels.append(requete)
        if requete.url.path.endswith("/media"):
            return httpx.Response(200, json={"id": "MEDIA1"})
        return httpx.Response(200, json={"messages": [{"id": f"wamid.{len(appels)}"}]})

    client = ClientMeta("JETON", "123", "v21.0", httpx.AsyncClient(transport=httpx.MockTransport(repondre)))
    audio = catalogue.resoudre("MISSED_3", None, None)
    await client.envoyer_audio("22890000001", audio.chemin)
    await client.envoyer_audio("22890000002", audio.chemin)
    wa_id = await client.envoyer_boutons("22890000001", audio.texte, audio.boutons)

    chemins = [r.url.path for r in appels]
    assert chemins == ["/v21.0/123/media", "/v21.0/123/messages", "/v21.0/123/messages", "/v21.0/123/messages"]
    assert appels[0].headers["authorization"] == "Bearer JETON"
    assert json.loads(appels[1].content)["audio"] == {"id": "MEDIA1"}
    boutons = json.loads(appels[3].content)["interactive"]["action"]["buttons"]
    assert [b["reply"]["title"] for b in boutons] == ["1", "2"]
    assert wa_id == "wamid.4"


@pytest.mark.parametrize("code, definitive", [(400, True), (429, False), (500, False)])
async def test_client_meta_erreurs(code, definitive):
    client = ClientMeta(
        "J", "1", "v21.0",
        httpx.AsyncClient(transport=httpx.MockTransport(
            lambda r: httpx.Response(code, json={"error": {"message": "refusé"}}))),
    )
    with pytest.raises(ErreurWhatsApp) as e:
        await client.envoyer_boutons("228", "t", [("1", "1")])
    assert e.value.definitive is definitive


async def test_client_meta_modele():
    appels = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        appels.append(json.loads(requete.content))
        return httpx.Response(200, json={"messages": [{"id": "wamid.T"}]})

    client = ClientMeta("J", "1", "v21.0", httpx.AsyncClient(transport=httpx.MockTransport(repondre)))
    assert await client.envoyer_modele("22890000001", "vocal_en_attente", "fr") == "wamid.T"
    assert appels[0]["type"] == "template"
    assert appels[0]["template"] == {"name": "vocal_en_attente", "language": {"code": "fr"}}


async def test_client_meta_fenetre_fermee():
    client = ClientMeta(
        "J", "1", "v21.0",
        httpx.AsyncClient(transport=httpx.MockTransport(
            lambda r: httpx.Response(400, json={"error": {"code": FENETRE_FERMEE, "message": "Re-engagement"}}))),
    )
    with pytest.raises(ErreurWhatsApp) as e:
        await client.envoyer_boutons("228", "t", [("1", "1")])
    assert e.value.code == FENETRE_FERMEE
    assert "24 h" in str(e.value)


async def test_client_meta_boutons_de_retour():
    corps = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        corps.append(json.loads(requete.content))
        return httpx.Response(200, json={"messages": [{"id": "wamid.R"}]})

    client = ClientMeta("J", "1", "v21.0", httpx.AsyncClient(transport=httpx.MockTransport(repondre)))
    await client.envoyer_boutons("22890000001", "texte", RETOURS)
    boutons = corps[0]["interactive"]["action"]["buttons"]
    assert [b["reply"] for b in boutons] == [
        {"id": "compris", "title": "J'ai compris"},
        {"id": "question", "title": "J'ai une question"},
        {"id": "aide", "title": "J'ai besoin d'aide"},
    ]


def test_liste_autorises_seulement_en_live():
    from app.config import Settings

    sim = Settings(database_url="postgresql://x", destinataires_autorises="+228 90 00 00 01")
    live = Settings(
        database_url="postgresql://x", whatsapp_mode="live", destinataires_autorises="+228 90 00 00 01"
    )
    assert sim.filtre_destinataires is None
    assert live.filtre_destinataires == ["22890000001"]


# ---------- Conseil nutrition de la semaine (règles R13 et R14) ----------


@pytest.mark.parametrize("tranche", ["0_5", "6_8", "9_11", "12_23", "24_59"])
def test_nutrition_chaque_tranche_a_son_vocal(tranche):
    audio = catalogue.resoudre(f"NUTRITION_{tranche}", None, None)
    assert audio.relatif == f"voix/audio/messages/nutrition_{tranche}.ogg"


def test_nutrition_suivi_sans_vocal_echoue_proprement():
    # R14 reste coupée (parametres.suivi_nutrition_actif) tant que ce vocal n'existe pas.
    with pytest.raises(AudioIntrouvable):
        catalogue.resoudre("NUTRITION_SUIVI", None, None)


def test_mot_de_passe_oublie_regle():
    # Même règle que l'écran et que le premier accès (10 caractères, lettres et chiffres).
    from app.mot_de_passe_oublie import refus_mot_de_passe

    assert refus_mot_de_passe("court1", "a@b.tg") is not None
    assert refus_mot_de_passe("seulementdeslettres", "a@b.tg") is not None
    assert refus_mot_de_passe("1234567890123", "a@b.tg") is not None
    assert refus_mot_de_passe("koffi2026abc", "koffi@b.tg") is not None
    assert refus_mot_de_passe("Nouveau2026x", "koffi@b.tg") is None
