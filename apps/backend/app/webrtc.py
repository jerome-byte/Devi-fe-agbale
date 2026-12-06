"""Audio d'un appel WhatsApp (WebRTC, Opus).

Le backend envoie l'offre SDP avec l'appel ; Meta renvoie la réponse SDP par le webhook.
La piste envoie du silence tant que la famille n'a pas décroché (sans paquets pendant
20 s, WhatsApp coupe l'appel), puis le vocal.
"""

import asyncio
import fractions
import time
from pathlib import Path

import av
from aiortc import (
    MediaStreamTrack,
    RTCConfiguration,
    RTCIceServer,
    RTCPeerConnection,
    RTCSessionDescription,
)
from aiortc.mediastreams import MediaStreamError

TAUX = 48000
ECHANTILLONS = 960  # 20 ms, la durée d'un paquet Opus
OCTETS = ECHANTILLONS * 2 * 2  # 16 bits, stéréo
BASE_TEMPS = fractions.Fraction(1, TAUX)
SILENCE = bytes(OCTETS)


def decouper(chemin: Path) -> list[bytes]:
    """Décode un fichier audio en trames de 20 ms, PCM 16 bits stéréo à 48 kHz."""
    reechantillonneur = av.AudioResampler(format="s16", layout="stereo", rate=TAUX, frame_size=ECHANTILLONS)
    trames: list[bytes] = []
    with av.open(str(chemin)) as conteneur:
        for trame in conteneur.decode(audio=0):
            trames += [bytes(t.planes[0])[:OCTETS] for t in reechantillonneur.resample(trame)]
        trames += [bytes(t.planes[0])[:OCTETS] for t in reechantillonneur.resample(None)]
    if trames:
        trames[-1] = trames[-1].ljust(OCTETS, b"\0")
    return trames


class PisteVocal(MediaStreamTrack):
    """Silence jusqu'à `demarrer()`, puis le vocal `repetitions` fois, séparé par une pause."""

    kind = "audio"

    def __init__(self, trames: list[bytes], repetitions: int = 2, pause_s: float = 1.5):
        super().__init__()
        pause = [SILENCE] * round(pause_s * TAUX / ECHANTILLONS)
        self._programme = (pause + trames) * repetitions + pause
        self._position: int | None = None
        self._pts = 0
        self._debut: float | None = None
        self.terminee = asyncio.Event()

    def demarrer(self) -> None:
        if self._position is None:
            self._position = 0

    async def recv(self) -> av.AudioFrame:
        if self.readyState != "live":
            raise MediaStreamError
        # Une trame toutes les 20 ms, sur une horloge qui ne dérive pas.
        if self._debut is None:
            self._debut = time.monotonic()
        attente = self._debut + self._pts / TAUX - time.monotonic()
        if attente > 0:
            await asyncio.sleep(attente)

        donnees = SILENCE
        if self._position is not None:
            if self._position < len(self._programme):
                donnees = self._programme[self._position]
                self._position += 1
            else:
                self.terminee.set()

        trame = av.AudioFrame(format="s16", layout="stereo", samples=ECHANTILLONS)
        plan = trame.planes[0]
        plan.update(donnees.ljust(plan.buffer_size, b"\0"))
        trame.sample_rate = TAUX
        trame.pts = self._pts
        trame.time_base = BASE_TEMPS
        self._pts += ECHANTILLONS
        return trame


class Session:
    """Connexion WebRTC d'un appel."""

    def __init__(self, pc: RTCPeerConnection, piste: PisteVocal):
        self.pc = pc
        self.piste = piste

    @classmethod
    async def ouvrir(cls, trames: list[bytes], serveurs_stun: list[str]) -> "Session":
        configuration = RTCConfiguration(iceServers=[RTCIceServer(urls=u) for u in serveurs_stun])
        pc = RTCPeerConnection(configuration)
        piste = PisteVocal(trames)
        pc.addTrack(piste)
        # aiortc attend la fin de la collecte ICE : tous les candidats sont dans l'offre.
        await pc.setLocalDescription(await pc.createOffer())
        return cls(pc, piste)

    @property
    def offre(self) -> str:
        return self.pc.localDescription.sdp

    async def repondre(self, sdp: str) -> None:
        await self.pc.setRemoteDescription(RTCSessionDescription(sdp=sdp, type="answer"))

    async def fermer(self) -> None:
        self.piste.stop()
        await self.pc.close()
