"""Catalogue des audios (voix/audio/messages/index_messages.json).

Fait correspondre un `template_code` de la base (Cherif) au bon fichier .ogg,
selon le prénom de l'enfant et son centre de santé. Le chemin vient toujours
du champ `ogg` du catalogue : on ne reconstruit jamais le nom à la main.

Prénom ou centre sans audio déjà généré (tout prénom hors des 10 de la démo, tout centre
créé par le pilotage) : `audio()` fait fabriquer le message par le service de voix, avec le
vrai prénom et le vrai centre (apps/backend/app/phonetique.py, apps/voix).
"""

import json
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from .phonetique import appliquer_dictionnaire, voix_centre, voix_prenom
from .synthese import Fabrique, TexteIllisible

# Codes de la base -> id du catalogue (voix/README_voix.md, « Correspondance avec les codes de la base »).
# Les autres messages (pesee, croissance, reponse_vient...) utilisent directement leur id.
CODES_BASE = {
    "WELCOME": "bienvenue",
    "J-2": "rappel_j2",
    "J-1": "rappel_veille",
    "J0": "rappel_jour_j",
    "MISSED_3": "manque_3j",
    "BIRTH_CERT": "acte_naissance",
    "PESEE": "pesee",
    "CROISSANCE": "croissance",
    # Rappel individuel vitamine A : l'annonce de campagne, en attendant un audio dédié.
    "VITAMINE_A": "annonce_vitamine_a",
    # DEPARASITAGE : pas encore d'audio enregistré.
}

# Réponse de la famille -> message renvoyé
REPONSES = {1: "reponse_vient", 2: "reponse_empechement"}


class AudioIntrouvable(Exception):
    """Aucun audio enregistré pour ce message, ce prénom ou ce centre."""


def normaliser(texte: str) -> str:
    sans_accents = "".join(
        c for c in unicodedata.normalize("NFKD", texte) if not unicodedata.combining(c)
    )
    return re.sub(r"[^a-z0-9]+", " ", sans_accents.lower()).strip()


@dataclass(frozen=True)
class Audio:
    message_id: str
    chemin: Path  # chemin absolu du .ogg
    relatif: str  # chemin depuis la racine du dépôt, tel que dans le catalogue
    texte: str  # texte éwé (corps du message à boutons)
    boutons: list[str] = field(default_factory=list)


class Catalogue:
    def __init__(self, racine: Path, fabrique: Fabrique | None = None):
        self.racine = racine
        self.fabrique = fabrique
        fichier = racine / "voix" / "audio" / "messages" / "index_messages.json"
        data = json.loads(fichier.read_text(encoding="utf-8"))
        self.messages: dict[str, dict] = {m["id"]: m for m in data["messages"]}
        self.centres: dict[str, str] = data["centres"]

    @staticmethod
    def id_message(template_code: str) -> str:
        return CODES_BASE.get(template_code, template_code)

    def centre_cle(self, nom_centre: str | None) -> str | None:
        """« Centre de santé de Bè-Kpota » -> « be_kpota »."""
        if not nom_centre:
            return None
        nom = normaliser(nom_centre)
        for cle, libelle in self.centres.items():
            if normaliser(libelle) in nom or normaliser(cle) in nom:
                return cle
        return None

    def resoudre(self, template_code: str, prenom: str | None, nom_centre: str | None) -> Audio:
        message_id = self.id_message(template_code)
        message = self.messages.get(message_id)
        if message is None:
            raise AudioIntrouvable(f"message « {template_code} » absent du catalogue")

        variables = set(message["variables"])
        candidats = message["audios"]
        if "prenom" in variables:
            p = normaliser(prenom or "")
            candidats = [a for a in candidats if p in {normaliser(o) for o in a["orthographes"]}]
            if not candidats:
                raise AudioIntrouvable(f"« {message_id} » : pas d'audio pour le prénom {prenom!r}")
        if "centre" in variables:
            cle = self.centre_cle(nom_centre)
            candidats = [a for a in candidats if a["centre"] == cle]
            if not candidats:
                raise AudioIntrouvable(f"« {message_id} » : pas d'audio pour le centre {nom_centre!r}")
        if not candidats:
            raise AudioIntrouvable(f"« {message_id} » : aucun audio")

        relatif = candidats[0]["ogg"]
        chemin = self.racine / relatif
        if not chemin.is_file():
            raise AudioIntrouvable(f"fichier manquant : {relatif}")
        return Audio(
            message_id=message_id,
            chemin=chemin,
            relatif=relatif,
            texte=message["modele_ewe"],
            boutons=[b["bouton"] for b in message["boutons"]],
        )

    async def audio(
        self,
        template_code: str,
        prenom: str | None,
        nom_centre: str | None,
        prononciation_prenom: str | None = None,
        prononciation_centre: str | None = None,
    ) -> Audio:
        """Audio déjà généré s'il existe ; sinon (ou si une prononciation a été corrigée),
        audio fabriqué avec le vrai prénom et le vrai centre. VoixIndisponible : réessayer plus tard."""
        message_id = self.id_message(template_code)
        message = self.messages.get(message_id)
        if message is None:
            raise AudioIntrouvable(f"message « {template_code} » absent du catalogue")
        variables = set(message["variables"])
        corrige = ("prenom" in variables and prononciation_prenom) or ("centre" in variables and prononciation_centre)
        fabrique_active = self.fabrique is not None and self.fabrique.active
        if not corrige or not fabrique_active:
            try:
                return self.resoudre(template_code, prenom, nom_centre)
            except AudioIntrouvable:
                if not variables or not fabrique_active:
                    raise

        texte = message.get("texte_voix") or ""
        if not texte:
            raise AudioIntrouvable(f"« {message_id} » : pas de texte éwé pour la voix dans le catalogue")
        if "{prenom}" in texte:
            if not prenom:
                raise AudioIntrouvable(f"« {message_id} » : prénom manquant")
            texte = texte.replace("{prenom}", voix_prenom(prenom, prononciation_prenom, self.racine))
        if "{centre}" in texte:
            if not nom_centre:
                raise AudioIntrouvable(f"« {message_id} » : l'enfant n'a pas de centre de santé")
            texte = texte.replace("{centre}", voix_centre(nom_centre, prononciation_centre, self.racine))
        texte = appliquer_dictionnaire(texte, self.racine)
        try:
            chemin = await self.fabrique.fabriquer(texte)
        except TexteIllisible as e:
            raise AudioIntrouvable(f"« {message_id} » : {e}") from e
        modele = message["modele_ewe"].replace("{prenom}", prenom or "").replace("{centre}", nom_centre or "")
        return Audio(
            message_id=message_id,
            chemin=chemin,
            relatif=f"voix-fabriquee/{chemin.name}",
            texte=modele,
            boutons=[b["bouton"] for b in message["boutons"]],
        )
