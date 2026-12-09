"""Catalogue des audios (voix/audio/messages/index_messages.json).

Fait correspondre un `template_code` de la base (Cherif) au bon fichier .ogg,
selon le prénom de l'enfant et son centre de santé. Le chemin vient toujours
du champ `ogg` du catalogue : on ne reconstruit jamais le nom à la main.
"""

import json
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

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
    # Rappels individuels du mois de la dose (prénom de l'enfant), audios enregistrés le 4 déc.
    "VITAMINE_A": "rappel_vitamine_a",
    "DEPARASITAGE": "rappel_deparasitage",
    # Conseil nutrition de la semaine (règle R13) par tranche d'âge, audios enregistrés le 4 déc.
    # Textes de Gerson, voix de Jérôme.
    "NUTRITION_0_5": "nutrition_0_5",
    "NUTRITION_6_8": "nutrition_6_8",
    "NUTRITION_9_11": "nutrition_9_11",
    "NUTRITION_12_23": "nutrition_12_23",
    "NUTRITION_24_59": "nutrition_24_59",
    # « Avez-vous pu le faire ? » (règle R14, boutons 1 / 2) : pas encore d'audio, la règle
    # reste coupée (parametres.suivi_nutrition_actif) tant qu'il n'est pas enregistré.
    "NUTRITION_SUIVI": "nutrition_suivi",
}

# Réponse de la famille -> message renvoyé
REPONSES = {1: "reponse_vient", 2: "reponse_empechement"}

# Boutons de retour après un vocal d'information : (identifiant, libellé affiché, 20 caractères au plus).
RETOURS = [("compris", "J'ai compris"), ("question", "J'ai une question"), ("aide", "J'ai besoin d'aide")]

# Vocaux qui reçoivent les boutons de retour (8 déc.) : ceux qui demandent quelque chose à la
# maman (venir, déclarer, peser, nourrir...), où une question ou une demande d'aide a un sens.
# Liste fermée : un nouveau message n'a pas de boutons tant qu'il n'est pas ajouté ici, et dans
# AVEC_RETOUR de apps/frontend/src/lib/voix.ts (même liste, pour le téléphone simulé).
# Sans boutons :
#   - bienvenue : premier message, il arrive avec la carte de suivi ; rien à répondre ;
#   - consentement : lu par l'agent à l'inscription, pas envoyé ;
#   - reponse_vient, reponse_empechement : ils terminent un échange ;
#   - annonces de masse : la famille y répond « 0 » pour se désabonner ;
#   - appel_* : messages de l'appel vocal (touches du téléphone, pas de boutons).
# manque_3j garde ses propres boutons 1 / 2 (champ « boutons » du catalogue).
AVEC_RETOUR = {
    "rappel_j2", "rappel_veille", "rappel_jour_j",
    "acte_naissance", "pesee", "croissance",
    "depistage", "orientation",
    "rappel_vitamine_a", "rappel_deparasitage",
    "nutrition_0_5", "nutrition_6_8", "nutrition_9_11", "nutrition_12_23", "nutrition_24_59", "nutrition_1",
}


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
    texte: str  # texte éwé, variables remplies (corps du message à boutons)
    boutons: list[tuple[str, str]] = field(default_factory=list)  # (identifiant, libellé)


class Catalogue:
    def __init__(self, racine: Path):
        self.racine = racine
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
            texte=self._remplir(message["modele_ewe"], prenom, nom_centre),
            boutons=self._boutons(message),
        )

    def _remplir(self, modele: str, prenom: str | None, nom_centre: str | None) -> str:
        cle = self.centre_cle(nom_centre)
        centre = self.centres.get(cle, nom_centre or "") if cle else (nom_centre or "")
        return modele.replace("{prenom}", prenom or "").replace("{centre}", centre)

    @staticmethod
    def _boutons(message: dict) -> list[tuple[str, str]]:
        """Boutons propres au message (« 1 » / « 2 »), sinon boutons de retour pour les vocaux de
        AVEC_RETOUR, sinon aucun (bienvenue, réponses, annonces de masse, appel vocal)."""
        if message["boutons"]:
            return [(b["bouton"], b["bouton"]) for b in message["boutons"]]
        if message["id"] in AVEC_RETOUR and message.get("destinataire") == "Famille":
            return list(RETOURS)
        return []
