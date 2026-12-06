"""Premier accès (e-mail), espace famille (« carnet »), annonces enregistrées (conversion, tranche d'âge)."""

import io
import math
import struct

import av
import pytest
from pydantic import ValidationError

from app.annonces import AnnonceEnregistree, Ciblage
from app.audio import AudioInvalide, vers_vocal
from app.config import Settings
from app.courriel import Acces, _corps
from app.reponses import lire_evenements


def _webm_opus(secondes: float) -> bytes:
    """Enregistrement comme en produit Chrome : WebM/Opus stéréo 48 kHz (la 440 Hz)."""
    sortie = io.BytesIO()
    with av.open(sortie, "w", format="webm") as conteneur:
        flux = conteneur.add_stream("libopus", rate=48_000, layout="stereo")
        n = 960
        for k in range(int(secondes * 48_000 / n)):
            trame = av.AudioFrame(format="s16", layout="stereo", samples=n)
            trame.sample_rate = 48_000
            trame.pts = k * n
            echantillons = (int(8000 * math.sin(2 * math.pi * 440 * (k * n + i) / 48_000)) for i in range(n))
            trame.planes[0].update(b"".join(struct.pack("<hh", v, v) for v in echantillons))
            for paquet in flux.encode(trame):
                conteneur.mux(paquet)
        for paquet in flux.encode(None):
            conteneur.mux(paquet)
    return sortie.getvalue()


# ---------- Annonces enregistrées ----------


def test_enregistrement_converti_en_vocal_whatsapp():
    vocal = vers_vocal(_webm_opus(2))
    assert vocal.ogg.startswith(b"OggS")
    assert vocal.duree_s == pytest.approx(2, abs=0.1)
    with av.open(io.BytesIO(vocal.ogg)) as c:
        flux = c.streams.audio[0]
        assert (flux.codec_context.name, flux.rate, flux.layout.name) == ("opus", 48_000, "mono")


@pytest.mark.parametrize("donnees, message", [(b"", "vide"), (b"pas un audio" * 20, "illisible")])
def test_enregistrement_refuse(donnees, message):
    with pytest.raises(AudioInvalide, match=message):
        vers_vocal(donnees)


def test_enregistrement_trop_court():
    with pytest.raises(AudioInvalide, match="trop court"):
        vers_vocal(_webm_opus(0.4))


def test_tranche_d_age():
    assert Ciblage(age_min_mois=0, age_max_mois=11).age_max_mois == 11
    assert Ciblage().age_min_mois is None
    with pytest.raises(ValidationError):
        Ciblage(age_min_mois=24, age_max_mois=12)
    with pytest.raises(ValidationError):
        Ciblage(age_max_mois=80)
    with pytest.raises(ValidationError):
        AnnonceEnregistree(audio="")


# ---------- Espace famille : « carnet » écrit au numéro du projet ----------


def test_demande_du_carnet():
    payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "messages": [
                                {"from": "22890000001", "type": "text", "text": {"body": "Carnet"}},
                                {"from": "22890000001", "type": "text", "text": {"body": "carnet"}},
                                {"from": "22890000002", "type": "text", "text": {"body": "ɖevi ƒe agbalẽ"}},
                                {"from": "22890000003", "type": "text", "text": {"body": "bonjour"}},
                            ]
                        }
                    }
                ]
            }
        ]
    }
    assert lire_evenements(payload).demandes_carnet == ["22890000001", "22890000002"]


# ---------- Premier accès : e-mail d'invitation ----------


def test_courriel_d_invitation():
    settings = Settings(database_url="postgresql://x", app_url="https://devi.example.org/", mot_de_passe_provisoire_h=72)
    acces = Acces(nom="Ama <b>", email="ama@example.org", fonction="Agent de santé", structure="CMS Bè", mot_de_passe="Kp4-xY9-qR2")
    sujet, texte, html = _corps(acces, settings, nouveau_compte=True)
    assert "compte" in sujet
    assert "Kp4-xY9-qR2" in texte and "72 heures" in texte
    assert "https://devi.example.org/connexion" in texte
    # Le nom vient du pilotage : échappé dans la version HTML.
    assert "Ama &lt;b&gt;" in html and "Ama <b>" not in html
