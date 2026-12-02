"""Client du service de voix éwé (apps/voix, Space Hugging Face).

Fabrique l'audio d'un texte prêt pour la voix et le garde sur le disque : un même texte
(même prénom, même centre, même message) n'est fabriqué qu'une fois.
"""

import hashlib
import logging
import os
from pathlib import Path

import httpx

log = logging.getLogger("devi.voix")


class VoixIndisponible(Exception):
    """Le service de voix ne répond pas (veille, réseau) : on réessaiera plus tard."""


class TexteIllisible(Exception):
    """Le service refuse le texte (caractère que la voix ne lit pas) : inutile de réessayer."""


class Fabrique:
    def __init__(self, url: str, jeton: str, cache: Path, delai_s: float = 150):
        self.url = url.rstrip("/")
        self.jeton = jeton
        self.cache = cache
        self.delai_s = delai_s

    @property
    def active(self) -> bool:
        return bool(self.url and self.jeton)

    def chemin(self, texte: str, vitesse: float) -> Path:
        cle = hashlib.sha256(f"{vitesse:.2f}|{texte}".encode()).hexdigest()[:32]
        return self.cache / f"{cle}.ogg"

    async def fabriquer(self, texte: str, vitesse: float = 1.0) -> Path:
        fichier = self.chemin(texte, vitesse)
        if fichier.is_file():
            return fichier
        if not self.active:
            raise VoixIndisponible("service de voix non configuré (VOIX_SERVICE_URL, VOIX_SERVICE_TOKEN)")
        try:
            # Le Space gratuit se réveille en une à deux minutes : délai large.
            async with httpx.AsyncClient(timeout=self.delai_s) as client:
                r = await client.post(
                    f"{self.url}/synthese",
                    json={"texte": texte, "vitesse": vitesse},
                    headers={"x-voix-token": self.jeton},
                )
        except httpx.HTTPError as e:
            raise VoixIndisponible(f"service de voix injoignable : {e.__class__.__name__}") from e
        if r.status_code == 422:
            raise TexteIllisible(r.json().get("detail", "texte refusé par la voix"))
        if r.status_code != 200 or not r.content.startswith(b"OggS"):
            raise VoixIndisponible(f"service de voix : réponse {r.status_code}")
        self.cache.mkdir(parents=True, exist_ok=True)
        provisoire = fichier.with_suffix(f".{os.getpid()}.tmp")
        provisoire.write_bytes(r.content)
        provisoire.replace(fichier)
        log.info("audio fabriqué : %s (%s octets)", fichier.name, len(r.content))
        return fichier
