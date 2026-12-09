"""Envoi par l'API WhatsApp Cloud (Meta), ou simulation sans appel réseau."""

import logging
import time
import uuid
from pathlib import Path
from typing import Protocol

import httpx

log = logging.getLogger("devi.whatsapp")

# Un média téléversé reste valable 30 jours chez Meta ; on le réutilise 25 jours.
DUREE_MEDIA_S = 25 * 24 * 3600

# Codes d'erreur Meta
FENETRE_FERMEE = 131047  # le destinataire n'a pas écrit depuis plus de 24 h
PERMISSION_APPEL_ABSENTE = 138006  # appel sans autorisation de la famille
PERMISSION_APPEL_LIMITE = 138009  # 1 demande d'autorisation par 24 h, 2 par 7 jours
PERMISSION_APPEL_PERMANENTE = 138017  # la famille a déjà autorisé les appels sans limite de durée


class ErreurWhatsApp(Exception):
    def __init__(self, message: str, definitive: bool, code: int | None = None):
        super().__init__(message)
        self.definitive = definitive  # True : inutile de réessayer (numéro invalide, jeton refusé...)
        self.code = code  # code d'erreur Meta, s'il y en a un


class ClientWhatsApp(Protocol):
    simulation: bool

    async def envoyer_audio(self, telephone: str, chemin: Path) -> str: ...

    async def envoyer_boutons(self, telephone: str, texte: str, boutons: list[tuple[str, str]]) -> str: ...

    async def envoyer_modele(self, telephone: str, nom: str, langue: str) -> str: ...

    async def envoyer_texte(self, telephone: str, texte: str) -> str: ...

    async def envoyer_document(self, telephone: str, contenu: bytes, nom: str, legende: str) -> str: ...


class ClientSimulation:
    """Ne contacte pas Meta : journalise et renvoie un faux identifiant."""

    simulation = True

    async def envoyer_audio(self, telephone: str, chemin: Path) -> str:
        log.info("[simulation] audio %s -> %s", chemin.name, telephone)
        return f"sim-{uuid.uuid4()}"

    async def envoyer_boutons(self, telephone: str, texte: str, boutons: list[tuple[str, str]]) -> str:
        log.info("[simulation] boutons %s -> %s", "/".join(i for i, _ in boutons), telephone)
        return f"sim-{uuid.uuid4()}"

    async def envoyer_modele(self, telephone: str, nom: str, langue: str) -> str:
        log.info("[simulation] modèle %s (%s) -> %s", nom, langue, telephone)
        return f"sim-{uuid.uuid4()}"

    async def envoyer_texte(self, telephone: str, texte: str) -> str:
        log.info("[simulation] texte de %d caractères -> %s", len(texte), telephone)
        return f"sim-{uuid.uuid4()}"

    async def envoyer_document(self, telephone: str, contenu: bytes, nom: str, legende: str) -> str:
        log.info("[simulation] document %s (%d octets) -> %s", nom, len(contenu), telephone)
        return f"sim-{uuid.uuid4()}"


class ClientMeta:
    simulation = False

    def __init__(self, token: str, phone_number_id: str, version: str, http: httpx.AsyncClient | None = None):
        self.base = f"https://graph.facebook.com/{version}/{phone_number_id}"
        self.http = http or httpx.AsyncClient(timeout=30)
        self.http.headers["Authorization"] = f"Bearer {token}"
        self._medias: dict[Path, tuple[str, float]] = {}

    async def fermer(self) -> None:
        await self.http.aclose()

    @staticmethod
    def _verifier(reponse: httpx.Response) -> dict:
        if reponse.is_success:
            return reponse.json()
        code = None
        try:
            erreur = reponse.json().get("error", {})
            detail = erreur.get("message", reponse.text)
            code = erreur.get("code")
            if code == FENETRE_FERMEE:
                detail = (
                    "fenêtre de 24 h fermée : ce numéro doit d'abord écrire au numéro WhatsApp du projet (131047)"
                )
        except ValueError:
            detail = reponse.text
        # 4xx (sauf 429, limite de débit) : la requête elle-même est refusée, réessayer ne sert à rien.
        definitive = 400 <= reponse.status_code < 500 and reponse.status_code != 429
        raise ErreurWhatsApp(f"Meta {reponse.status_code} : {detail}", definitive, code)

    async def _media(self, chemin: Path) -> str:
        en_cache = self._medias.get(chemin)
        if en_cache and time.time() - en_cache[1] < DUREE_MEDIA_S:
            return en_cache[0]
        try:
            reponse = await self.http.post(
                f"{self.base}/media",
                data={"messaging_product": "whatsapp", "type": "audio/ogg"},
                files={"file": (chemin.name, chemin.read_bytes(), "audio/ogg")},
            )
        except httpx.HTTPError as e:
            raise ErreurWhatsApp(f"téléversement impossible : {e}", definitive=False) from e
        media_id = self._verifier(reponse)["id"]
        self._medias[chemin] = (media_id, time.time())
        return media_id

    async def _post(self, chemin: str, payload: dict) -> dict:
        try:
            reponse = await self.http.post(f"{self.base}/{chemin}", json=payload)
        except httpx.HTTPError as e:
            raise ErreurWhatsApp(f"envoi impossible : {e}", definitive=False) from e
        return self._verifier(reponse)

    async def _message(self, telephone: str, contenu: dict) -> str:
        payload = {"messaging_product": "whatsapp", "recipient_type": "individual", "to": telephone, **contenu}
        return (await self._post("messages", payload))["messages"][0]["id"]

    async def envoyer_audio(self, telephone: str, chemin: Path) -> str:
        media_id = await self._media(chemin)
        return await self._message(telephone, {"type": "audio", "audio": {"id": media_id}})

    async def envoyer_boutons(self, telephone: str, texte: str, boutons: list[tuple[str, str]]) -> str:
        # L'identifiant revient dans la réponse ; le libellé est limité à 20 caractères par WhatsApp.
        return await self._message(
            telephone,
            {
                "type": "interactive",
                "interactive": {
                    "type": "button",
                    "body": {"text": texte[:1024]},
                    "action": {
                        "buttons": [{"type": "reply", "reply": {"id": i, "title": t[:20]}} for i, t in boutons]
                    },
                },
            },
        )

    async def envoyer_modele(self, telephone: str, nom: str, langue: str) -> str:
        # Seul type de message accepté hors fenêtre de 24 h. Le modèle n'a pas de variable.
        return await self._message(
            telephone, {"type": "template", "template": {"name": nom, "language": {"code": langue}}}
        )

    async def envoyer_texte(self, telephone: str, texte: str) -> str:
        """Texte libre, avec l'aperçu du lien : seulement dans la fenêtre de 24 h."""
        return await self._message(telephone, {"type": "text", "text": {"body": texte[:4096], "preview_url": True}})

    async def envoyer_document(self, telephone: str, contenu: bytes, nom: str, legende: str) -> str:
        """PDF généré à la volée (carnet de l'enfant) : pas de cache, il change par enfant."""
        try:
            reponse = await self.http.post(
                f"{self.base}/media",
                data={"messaging_product": "whatsapp", "type": "application/pdf"},
                files={"file": (nom, contenu, "application/pdf")},
            )
        except httpx.HTTPError as e:
            raise ErreurWhatsApp(f"téléversement impossible : {e}", definitive=False) from e
        media_id = self._verifier(reponse)["id"]
        return await self._message(
            telephone, {"type": "document", "document": {"id": media_id, "filename": nom, "caption": legende[:1024]}}
        )

    # ---------- Appels WhatsApp (Cloud API Calling) ----------

    async def activer_appels(self) -> None:
        """Active les appels sur le numéro (une seule fois ; exige une limite d'envoi d'au moins 2 000)."""
        await self._post("settings", {"calling": {"status": "ENABLED"}})

    async def demander_permission_appel(self, telephone: str, texte: str) -> str:
        """Demande à la famille l'autorisation de l'appeler. Seulement dans la fenêtre de 24 h."""
        return await self._message(
            telephone,
            {
                "type": "interactive",
                "interactive": {
                    "type": "call_permission_request",
                    "action": {"name": "call_permission_request"},
                    "body": {"text": texte[:1024]},
                },
            },
        )

    async def appeler(self, telephone: str, sdp: str, opaque: str) -> str:
        """Lance l'appel avec notre offre SDP ; la réponse SDP arrive par le webhook « calls »."""
        reponse = await self._post(
            "calls",
            {
                "messaging_product": "whatsapp",
                "to": telephone,
                "action": "connect",
                "session": {"sdp_type": "offer", "sdp": sdp},
                "biz_opaque_callback_data": opaque[:512],
            },
        )
        return reponse["calls"][0]["id"]

    async def raccrocher(self, call_id: str) -> None:
        # À faire même après la fin du son : Meta facture la durée jusqu'à cet appel.
        await self._post("calls", {"messaging_product": "whatsapp", "call_id": call_id, "action": "terminate"})
