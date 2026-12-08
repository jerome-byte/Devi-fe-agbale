"""Envoi des e-mails par l'API Gmail (HTTPS), sans réseau : transport httpx simulé."""

import base64
import email
import json

import httpx
import pytest

from app import courriel
from app.config import Settings


def _reglages(**kw) -> Settings:
    base = {
        "database_url": "postgresql://x",
        "gmail_client_id": "id",
        "gmail_client_secret": "secret",
        "gmail_refresh_token": "rt",
        "smtp_utilisateur": "equipe@gmail.com",
        "smtp_mot_de_passe": "",
    }
    base.update(kw)
    return Settings(**base)


def _simuler(monkeypatch, reponses):
    appels = []

    def traiter(requete: httpx.Request) -> httpx.Response:
        appels.append(requete)
        return reponses[str(requete.url)]

    vrai_client = httpx.Client
    monkeypatch.setattr(courriel.httpx, "Client", lambda **kw: vrai_client(transport=httpx.MockTransport(traiter), **kw))
    return appels


def test_api_gmail_prioritaire_et_configuree():
    s = _reglages()
    assert s.gmail_api_configuree and s.courriel_configure
    assert not _reglages(gmail_refresh_token="").gmail_api_configuree
    assert not _reglages(gmail_refresh_token="", smtp_mot_de_passe="").courriel_configure


def test_envoi_par_api_gmail(monkeypatch):
    appels = _simuler(
        monkeypatch,
        {
            courriel.GOOGLE_JETON_URL: httpx.Response(200, json={"access_token": "AT"}),
            courriel.GMAIL_ENVOI_URL: httpx.Response(200, json={"id": "m1"}),
        },
    )
    monkeypatch.setattr(courriel, "_envoyer_smtp", lambda *a: pytest.fail("le SMTP ne doit pas servir"))
    courriel._envoyer(_reglages(), "mere@example.org", "Sujet é", "texte", "<p>html</p>")

    jeton, envoi = appels
    assert b"grant_type=refresh_token" in jeton.content and b"refresh_token=rt" in jeton.content
    assert envoi.headers["Authorization"] == "Bearer AT"
    brut = base64.urlsafe_b64decode(json.loads(envoi.content)["raw"])
    message = email.message_from_bytes(brut)
    assert message["To"] == "mere@example.org"
    assert "equipe@gmail.com" in message["From"]


def test_jeton_refuse_donne_un_echec_reseau(monkeypatch):
    _simuler(monkeypatch, {courriel.GOOGLE_JETON_URL: httpx.Response(400, json={"error": "invalid_grant"})})
    with pytest.raises(OSError, match="invalid_grant"):
        courriel._envoyer(_reglages(), "a@example.org", "s", "t", "<p>h</p>")


def test_sans_api_gmail_on_garde_le_smtp(monkeypatch):
    vus = []
    monkeypatch.setattr(courriel, "_envoyer_smtp", lambda s, m: vus.append(m["To"]))
    courriel._envoyer(_reglages(gmail_client_id="", smtp_mot_de_passe="x"), "a@example.org", "s", "t", "<p>h</p>")
    assert vus == ["a@example.org"]
