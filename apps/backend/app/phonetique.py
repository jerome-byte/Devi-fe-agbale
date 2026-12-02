"""Prononciation des prénoms et des noms de centre pour la voix éwé (MMS).

La voix ne lit que les lettres de son alphabet : pas de c, j, q, ni de chiffres.
Un nom tapé à l'inscription (« Jacques ») ou à la création d'un centre (« Djidjolé »)
est donc converti avant d'être lu :

- j -> dz (dj -> dz, pour ne pas lire « ddz ») ;
- q -> k (qu -> k) ;
- c -> s devant e, i, y ; c -> k ailleurs (ç -> s, ch -> s, chr / chl -> kr / kl) ;
- les accents que la voix ne connaît pas (â, ê, î, ô, û, ë, ï, ü...) perdent leur accent.

Si le résultat ne sonne pas juste, la personne qui inscrit l'enfant (ou le pilotage, pour un
centre) écrit le nom comme il se dit : cette prononciation passe avant les règles.
"""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

# Alphabet de facebook/mms-tts-ewe (voix/01_test_mms_ewe.ipynb, étape 3), forme NFC.
LETTRES_VOIX = set("abdefghiklmnoprstuvwxyzàáãèéìíòóùúĩŋũƒɔɖɛɣʋẽ") | {"̀", "́", "̃"}
AUTRES_VOIX = set(" '-_")
PONCTUATION = set(".,!?;:")

# Accents inconnus de la voix -> lettre simple (notebook 01 : ê -> e).
SANS_ACCENT = {
    "â": "a", "ä": "a", "ê": "e", "ë": "e", "î": "i", "ï": "i",
    "ô": "o", "ö": "o", "û": "u", "ü": "u", "ÿ": "i", "œ": "e", "æ": "e",
    "ð": "ɖ", "õ": "õ",
}

# Ordre important : les groupes de lettres avant les lettres seules.
REGLES = [
    (r"dj", "dz"),
    (r"j", "dz"),
    (r"qu", "k"),
    (r"q", "k"),
    (r"ç", "s"),
    (r"ch(?=[rl])", "k"),
    (r"ch", "s"),
    (r"ck", "k"),
    (r"cc(?=[eiyéèê])", "ks"),
    (r"cc", "k"),
    (r"c(?=[eiyéèêëîï])", "s"),
    (r"c", "k"),
]


def normaliser(texte: str) -> str:
    t = unicodedata.normalize("NFC", (texte or "").lower())
    for a, b in SANS_ACCENT.items():
        t = t.replace(a, b)
    return t


def appliquer_regles(nom: str) -> str:
    """« Jacques » -> « dzak » ; « Djidjolé » -> « dzidzolé » ; « Cécile » -> « sésile »."""
    t = normaliser(nom)
    for motif, remplacement in REGLES:
        t = re.sub(motif, remplacement, t)
    # Chiffres et symboles : la voix ne les lit pas.
    t = "".join(c for c in t if c in LETTRES_VOIX or c in AUTRES_VOIX)
    return re.sub(r"\s+", " ", t).strip(" -'_")


def illisibles(texte: str) -> list[str]:
    """Caractères que la voix ne lirait pas (elle les supprime en silence)."""
    return sorted(
        {c for c in normaliser(texte) if c not in LETTRES_VOIX and c not in AUTRES_VOIX and c not in PONCTUATION}
    )


@lru_cache
def dictionnaire(racine: Path) -> dict:
    """voix/prononciation.json : prénoms déjà choisis par Jérôme (Kosi -> Kɔssi) et voix des centres."""
    fichier = racine / "voix" / "prononciation.json"
    try:
        return json.loads(fichier.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"prononciation": {}, "centres": {}}


def appliquer_dictionnaire(texte: str, racine: Path) -> str:
    """Même remplacement que le notebook 02 : mot entier, du plus long au plus court."""
    t = normaliser(texte)
    mots = dictionnaire(racine).get("prononciation", {})
    for mot, forme in sorted(mots.items(), key=lambda kv: -len(kv[0])):
        t = re.sub(rf"(?<!\w){re.escape(normaliser(mot))}(?!\w)", normaliser(forme), t)
    return t


# « Centre de santé de Bè-Kpota » -> « Bè-Kpota » : les messages disent déjà « ... ƒe dɔyɔƒe ».
PREFIXES_CENTRE = re.compile(
    r"^\s*(?:centre\s+m[ée]dico[-\s]social|centre\s+hospitalier(?:\s+universitaire|\s+r[ée]gional)?|"
    r"centre\s+de\s+sant[ée]|unit[ée]\s+de\s+soins\s+p[ée]riph[ée]rique|h[ôo]pital|clinique|dispensaire|"
    r"maternit[ée]|chu|chr|cms|usp|csps|cs)\b\s*(?:de\s+la\s+|de\s+l'|d'|de\s+|du\s+|des\s+)?",
    re.IGNORECASE,
)


def nom_court_centre(nom: str) -> str:
    court = PREFIXES_CENTRE.sub("", nom or "").strip()
    return court or (nom or "").strip()


def voix_prenom(prenom: str, prononciation: str | None, racine: Path) -> str:
    """Forme lue par la voix : prononciation saisie, sinon prénom déjà choisi, sinon les règles."""
    if prononciation and prononciation.strip():
        return appliquer_regles(prononciation)
    connus = {normaliser(k): v for k, v in dictionnaire(racine).get("prononciation", {}).items()}
    if normaliser(prenom.strip()) in connus:
        return normaliser(connus[normaliser(prenom.strip())])
    return appliquer_regles(prenom)


def voix_centre(nom: str, prononciation: str | None, racine: Path) -> str:
    """Forme lue pour un centre : prononciation saisie, sinon voix de prononciation.json, sinon les règles."""
    if prononciation and prononciation.strip():
        return appliquer_regles(prononciation)
    court = nom_court_centre(nom)
    for c in dictionnaire(racine).get("centres", {}).values():
        if normaliser(c.get("nom_affiche", "")) == normaliser(court):
            return appliquer_regles(c.get("voix") or court)
    return appliquer_regles(court)
