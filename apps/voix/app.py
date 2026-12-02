"""Service de voix éwé de ɖevi ƒe agbalẽ (Space Hugging Face).

Fabrique l'audio d'un texte éwé déjà prêt pour la voix (prénom et centre déjà remplacés
par le backend), avec les mêmes réglages que voix/02_generation_audios.ipynb :
modèle facebook/mms-tts-ewe, graine 42, bruit 0,667, vitesse 1,0, pauses de 0,45 s après
. ! ? ; : et de 0,2 s après une virgule. Renvoie un fichier OGG/Opus, le format des
messages vocaux WhatsApp.

POST /synthese  {"texte": "...", "vitesse": 1.0}  -> audio/ogg
GET  /          -> état du service

Le jeton VOIX_TOKEN (secret du Space) est exigé dans l'en-tête x-voix-token.
Licence du modèle MMS : CC-BY-NC 4.0 (usage non commercial).
"""

import hmac
import os
import re
import subprocess
import tempfile
import threading
import unicodedata

import numpy as np
import scipy.io.wavfile as wavfile
import torch
from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, Field
from transformers import AutoTokenizer, VitsModel, set_seed

MODELE = os.environ.get("VOIX_MODELE", "facebook/mms-tts-ewe")
JETON = os.environ.get("VOIX_TOKEN", "")
REGLAGES = {"bruit": 0.667, "graine": 42, "vitesse": 1.0, "pause_phrase_s": 0.45, "pause_virgule_s": 0.2}
REMPLACEMENTS = {"õ": "õ", "ê": "e", "ð": "ɖ"}
PONCTUATION = set(".,!?;:")

torch.set_num_threads(max(1, os.cpu_count() or 1))
tok = AutoTokenizer.from_pretrained(MODELE)
mod = VitsModel.from_pretrained(MODELE).eval()
SR = mod.config.sampling_rate
VOCAB = set(tok.get_vocab().keys())
# Un seul calcul à la fois : la graine et la vitesse sont des réglages globaux du modèle.
VERROU = threading.Lock()

app = FastAPI(title="ɖevi ƒe agbalẽ — voix éwé")


class Demande(BaseModel):
    texte: str = Field(min_length=1, max_length=1200)
    vitesse: float = Field(default=1.0, ge=0.5, le=1.5)


def nettoyer(texte: str) -> str:
    t = re.sub(r"[\"“”«»]", "", texte or "")
    t = re.sub(r"([.!?;:,])(?=[^\s.!?;:,])", r"\1 ", t)
    t = re.sub(r"\s+([,.!?;:])", r"\1", t)
    return re.sub(r"\s+", " ", t).strip()


def normaliser(texte: str) -> str:
    t = unicodedata.normalize("NFC", texte.lower())
    for a, b in REMPLACEMENTS.items():
        t = t.replace(a, b)
    return t


def illisibles(texte: str) -> list[str]:
    return sorted({c for c in texte if c not in VOCAB and not c.isspace() and c not in PONCTUATION})


def decouper(texte: str) -> list[tuple[str, float]]:
    m = re.split(r"([.!?;:]+|,)", texte)
    out = []
    for i in range(0, len(m), 2):
        bout, signe = m[i].strip(), (m[i + 1] if i + 1 < len(m) else "")
        if bout:
            pause = REGLAGES["pause_virgule_s"] if signe == "," else (REGLAGES["pause_phrase_s"] if signe else 0.0)
            out.append((bout, pause))
    return out


def voix(texte: str, vitesse: float) -> np.ndarray:
    parties = []
    with VERROU, torch.no_grad():
        for bout, pause in decouper(texte):
            set_seed(REGLAGES["graine"])
            mod.speaking_rate, mod.noise_scale = vitesse, REGLAGES["bruit"]
            parties.append(mod(**tok(bout, return_tensors="pt")).waveform[0].cpu().numpy())
            if pause:
                parties.append(np.zeros(int(pause * SR), dtype=np.float32))
    if not parties:
        raise HTTPException(422, "texte vide")
    return np.concatenate(parties)


def en_ogg(onde: np.ndarray) -> bytes:
    with tempfile.TemporaryDirectory() as d:
        wav, ogg = f"{d}/a.wav", f"{d}/a.ogg"
        wavfile.write(wav, SR, (np.clip(onde, -1, 1) * 32767).astype(np.int16))
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libopus", "-b:a", "24k", ogg], check=True
        )
        with open(ogg, "rb") as f:
            return f.read()


def verifier_jeton(jeton: str | None) -> None:
    if not JETON:
        raise HTTPException(503, "VOIX_TOKEN n'est pas configuré dans les secrets du Space")
    if not jeton or not hmac.compare_digest(jeton, JETON):
        raise HTTPException(401, "jeton invalide")


@app.get("/")
def etat():
    return {"ok": True, "modele": MODELE, "frequence": SR}


@app.post("/synthese")
def synthese(demande: Demande, x_voix_token: str | None = Header(default=None)):
    verifier_jeton(x_voix_token)
    texte = normaliser(nettoyer(demande.texte))
    inconnus = illisibles(texte)
    if inconnus:
        raise HTTPException(422, f"caractères non lus par la voix : {inconnus}")
    onde = voix(texte, demande.vitesse)
    return Response(
        content=en_ogg(onde),
        media_type="audio/ogg",
        headers={"x-duree-s": f"{len(onde) / SR:.1f}"},
    )
