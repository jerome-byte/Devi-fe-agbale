"""Voix fabriquée avec le vrai prénom et le vrai centre (phonetique.py, synthese.py, Catalogue.audio)."""

from pathlib import Path

import pytest

from app.catalogue import AudioIntrouvable, Catalogue
from app.config import RACINE_DEPOT
from app.phonetique import appliquer_regles, illisibles, nom_court_centre, voix_centre, voix_prenom
from app.synthese import Fabrique, VoixIndisponible


@pytest.mark.parametrize(
    "nom, attendu",
    [
        ("Jacques", "dzakes"),
        ("Djidjolé", "dzidzolé"),
        ("Cécile", "sésile"),
        ("Christelle", "kristelle"),
        ("Tchalla", "tsalla"),
        ("Coffi", "koffi"),
        ("Quentin", "kentin"),
        ("Françoise", "fransoise"),
        ("Noël", "noel"),
        ("Edem", "edem"),
    ],
)
def test_regles(nom, attendu):
    assert appliquer_regles(nom) == attendu
    assert illisibles(appliquer_regles(nom)) == []


def test_prenoms_et_centres():
    # Prénom déjà choisi par Jérôme (prononciation.json) : sa forme est gardée.
    assert voix_prenom("Kossi", None, RACINE_DEPOT) == "kɔssi"
    # Prononciation saisie à l'inscription : elle passe avant tout.
    assert voix_prenom("Christelle", "Kristel", RACINE_DEPOT) == "kristel"
    assert nom_court_centre("Centre de santé de Bè-Kpota") == "Bè-Kpota"
    assert nom_court_centre("CHU Sylvanus Olympio") == "Sylvanus Olympio"
    assert voix_centre("CHU Sylvanus Olympio", None, RACINE_DEPOT) == "silvanus olimpio"
    assert voix_centre("Centre de santé de Djidjolé", None, RACINE_DEPOT) == "dzidzolé"
    assert voix_centre("Centre de santé de Tokoin", "Tokoyin", RACINE_DEPOT) == "tokoyin"


class FausseFabrique(Fabrique):
    def __init__(self, tmp: Path, active: bool = True):
        super().__init__("http://voix.test" if active else "", "jeton" if active else "", tmp)
        self.textes: list[tuple[str, float]] = []

    async def fabriquer(self, texte, vitesse=1.0):
        if not self.active:
            raise VoixIndisponible("non configuré")
        self.textes.append((texte, vitesse))
        f = self.chemin(texte, vitesse)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"OggS")
        return f


async def test_audio_deja_genere_garde(tmp_path):
    fab = FausseFabrique(tmp_path)
    cat = Catalogue(RACINE_DEPOT, fab)
    audio = await cat.audio("J-1", "Ama", "Centre de santé de Bè-Kpota")
    assert audio.relatif.endswith("rappel_veille__Ama__be_kpota.ogg")
    assert fab.textes == []


async def test_prenom_hors_demo_fabrique(tmp_path):
    fab = FausseFabrique(tmp_path)
    cat = Catalogue(RACINE_DEPOT, fab)
    audio = await cat.audio("J-1", "Jacques", "Centre de santé de Djidjolé")
    texte, vitesse = fab.textes[0]
    assert "dzakes" in texte and "dzidzolé" in texte and "{" not in texte
    assert illisibles(texte) == []
    assert vitesse == 1.0
    assert audio.relatif.startswith("voix-fabriquee/") and audio.chemin.is_file()


async def test_prononciation_corrigee_passe_avant_l_audio_genere(tmp_path):
    fab = FausseFabrique(tmp_path)
    cat = Catalogue(RACINE_DEPOT, fab)
    await cat.audio("PESEE", "Ama", None, "Aama")
    assert "aama" in fab.textes[0][0]


async def test_sans_service_comme_avant(tmp_path):
    cat = Catalogue(RACINE_DEPOT, FausseFabrique(tmp_path, active=False))
    with pytest.raises(AudioIntrouvable):
        await cat.audio("J-1", "Jacques", "Centre de santé de Bè-Kpota")
    # Les audios déjà générés marchent toujours.
    assert (await cat.audio("WELCOME", None, None)).relatif.endswith("bienvenue.ogg")


async def test_centre_manquant(tmp_path):
    cat = Catalogue(RACINE_DEPOT, FausseFabrique(tmp_path))
    with pytest.raises(AudioIntrouvable):
        await cat.audio("J-1", "Jacques", None)
