"""Conversion des annonces enregistrées au micro en vocal WhatsApp.

Le navigateur enregistre en WebM/Opus (Chrome, Firefox) ou en MP4/AAC (Safari). WhatsApp
n'affiche comme message vocal qu'un fichier OGG/Opus : on décode, on passe en mono 48 kHz et
on réencode en Opus à 32 kbit/s, ce qui suffit largement pour la voix.
"""

import io
import tempfile
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

import av

from .catalogue import Audio, AudioIntrouvable

# Code des messages d'une annonce enregistrée (le vocal est dans annonces_audio).
MODELE_ENREGISTRE = "annonce_vocale"
# Vocaux des annonces, copiés de la base une fois par annonce pour l'envoi WhatsApp.
DOSSIER_ANNONCES = Path(tempfile.gettempdir()) / "devi-annonces"

TAUX = 48_000
DEBIT = 32_000
DUREE_MIN_S = 1.0
DUREE_MAX_S = 120.0
# Deux minutes en Opus du navigateur pèsent moins d'un mégaoctet ; en AAC, un peu plus.
TAILLE_MAX = 5 * 1024 * 1024


class AudioInvalide(Exception):
    """Enregistrement illisible, vide ou trop long."""


@dataclass(frozen=True)
class Vocal:
    ogg: bytes
    duree_s: float


def vers_vocal(donnees: bytes) -> Vocal:
    """Convertit un enregistrement du navigateur en OGG/Opus mono 48 kHz."""
    if not donnees:
        raise AudioInvalide("enregistrement vide")
    if len(donnees) > TAILLE_MAX:
        raise AudioInvalide("enregistrement trop lourd")

    sortie = io.BytesIO()
    echantillons = 0
    try:
        with av.open(io.BytesIO(donnees)) as entree:
            if not entree.streams.audio:
                raise AudioInvalide("aucune piste audio")
            flux = entree.streams.audio[0]
            with av.open(sortie, "w", format="ogg") as ogg:
                opus = ogg.add_stream("libopus", rate=TAUX, layout="mono")
                opus.bit_rate = DEBIT
                reechantillonneur = av.AudioResampler(format="s16", layout="mono", rate=TAUX)

                def encoder(trames) -> None:
                    nonlocal echantillons
                    for trame in trames:
                        echantillons += trame.samples
                        if echantillons > DUREE_MAX_S * TAUX:
                            raise AudioInvalide(f"enregistrement trop long : {int(DUREE_MAX_S)} secondes au plus")
                        for paquet in opus.encode(trame):
                            ogg.mux(paquet)

                for trame in entree.decode(flux):
                    encoder(reechantillonneur.resample(trame))
                encoder(reechantillonneur.resample(None))
                for paquet in opus.encode(None):
                    ogg.mux(paquet)
    except av.FFmpegError as e:
        raise AudioInvalide("enregistrement illisible") from e

    duree = round(echantillons / TAUX, 1)
    if duree < DUREE_MIN_S:
        raise AudioInvalide("enregistrement trop court")
    return Vocal(ogg=sortie.getvalue(), duree_s=duree)


async def vocal_annonce(conn, annonce_id: UUID | None, dossier: Path = DOSSIER_ANNONCES) -> Audio:
    """Le vocal d'une annonce enregistrée, prêt pour l'envoi (fichier gardé pour les envois suivants)."""
    if annonce_id is None:
        raise AudioIntrouvable("annonce enregistrée sans annonce")
    chemin = dossier / f"{annonce_id}.ogg"
    if not chemin.is_file():
        ligne = await (await conn.execute("select ogg from annonces_audio where annonce_id = %s", (annonce_id,))).fetchone()
        if ligne is None:
            raise AudioIntrouvable(f"enregistrement de l'annonce {annonce_id} introuvable")
        dossier.mkdir(parents=True, exist_ok=True)
        provisoire = chemin.with_suffix(".tmp")
        provisoire.write_bytes(ligne["ogg"])
        provisoire.replace(chemin)
    return Audio(message_id=MODELE_ENREGISTRE, chemin=chemin, relatif=f"annonces/{annonce_id}.ogg", texte="")
