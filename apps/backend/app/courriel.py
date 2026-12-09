"""E-mails du pilotage : invitation d'un nouveau compte, nouveau mot de passe provisoire, code 2FA.

Deux façons d'envoyer, choisies selon la configuration :
- l'API Gmail en HTTPS (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN), prioritaire.
  C'est celle qui marche sur une instance gratuite de Render, qui bloque les ports SMTP (25, 465, 587) ;
- sinon le SMTP de Gmail (STARTTLS, port 587) avec un mot de passe d'application.
Le mot de passe provisoire n'est valable que MOT_DE_PASSE_PROVISOIRE_H heures, et la
personne doit en choisir un autre à sa première connexion (sql/30_premier_acces_double_auth.sql).
"""

import asyncio
import base64
import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr
from html import escape

import httpx

from .config import Settings

log = logging.getLogger("devi.courriel")

# Sujet et nom d'expéditeur en lettres latines simples : les filtres anti-spam se méfient des
# lettres comme ɖ, ƒ ou ẽ dans ces champs (elles servent à imiter des noms connus). Le nom éwé
# reste écrit en entier dans le corps des messages.
EXPEDITEUR_NOM = "Devi fe agbale"
PIED_TEXTE = (
    "Message automatique de l'application ɖevi ƒe agbalẽ (suivi de la santé des enfants), "
    "envoyé parce qu'un compte existe à votre nom. Pour toute question, répondez à ce message."
)
PIED_HTML = (
    '<hr style="border:none;border-top:1px solid #dfe7e2;margin:20px 0 10px">'
    f'<p style="color:#5b6b63;font-size:12px">{escape(PIED_TEXTE)}</p>'
)


GOOGLE_JETON_URL = "https://oauth2.googleapis.com/token"
GMAIL_ENVOI_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"


class CourrielNonConfigure(Exception):
    """Ni l'API Gmail ni le SMTP ne sont configurés."""


class EchecEnvoi(OSError):
    """L'API Gmail a refusé l'envoi (ou Google n'a pas répondu).

    Hérite d'OSError pour être traitée comme un échec réseau SMTP par les appelants.
    """


@dataclass(frozen=True)
class Acces:
    nom: str
    email: str
    fonction: str
    structure: str
    mot_de_passe: str


def _corps(acces: Acces, settings: Settings, nouveau_compte: bool) -> tuple[str, str, str]:
    lien = settings.app_url.rstrip("/") + "/connexion"
    heures = settings.mot_de_passe_provisoire_h
    if nouveau_compte:
        sujet = "Bienvenue sur Devi fe agbale : votre compte est prêt"
        intro = f"Un compte « {acces.fonction} » a été créé pour vous ({acces.structure})."
    else:
        sujet = "Devi fe agbale : vos nouveaux identifiants"
        intro = "Le pilotage a demandé un nouveau mot de passe provisoire pour votre compte."
    lignes = [
        f"Bonjour {acces.nom},",
        "",
        intro,
        "",
        f"Adresse e-mail : {acces.email}",
        f"Mot de passe provisoire : {acces.mot_de_passe}",
        f"Valable {heures} heures.",
        "",
        f"Connectez-vous sur {lien}",
        "À la première connexion, vous choisirez votre propre mot de passe.",
        "",
        "Ne transmettez ce mot de passe à personne. Si vous n'attendiez pas ce message, ignorez-le.",
        "",
        PIED_TEXTE,
    ]
    texte = "\n".join(lignes)
    html = f"""<!doctype html>
<html lang="fr"><body style="font-family:Arial,sans-serif;color:#14211b;line-height:1.5">
<p>Bonjour {escape(acces.nom)},</p>
<p>{escape(intro)}</p>
<table style="border-collapse:collapse;margin:12px 0">
<tr><td style="padding:4px 12px 4px 0;color:#5b6b63">Adresse e-mail</td><td><strong>{escape(acces.email)}</strong></td></tr>
<tr><td style="padding:4px 12px 4px 0;color:#5b6b63">Mot de passe provisoire</td>
<td><code style="font-size:16px;background:#f1f5f2;padding:2px 6px">{escape(acces.mot_de_passe)}</code>
(valable {heures} heures)</td></tr>
</table>
<p><a href="{escape(lien)}" style="background:#1f7a4d;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Se connecter</a></p>
<p>À la première connexion, vous choisirez votre propre mot de passe.</p>
<p style="color:#5b6b63;font-size:13px">Ne transmettez ce mot de passe à personne.
Si vous n'attendiez pas ce message, ignorez-le.</p>
{PIED_HTML}
</body></html>"""
    return sujet, texte, html


def _message(settings: Settings, destinataire: str, sujet: str, texte: str, html: str) -> EmailMessage:
    message = EmailMessage()
    adresse = settings.smtp_expediteur or settings.smtp_utilisateur
    if adresse:
        message["From"] = formataddr((EXPEDITEUR_NOM, adresse))
        # Une adresse à laquelle on peut répondre : un message « sans réponse possible » paraît suspect.
        message["Reply-To"] = adresse
    # Sans adresse, l'API Gmail met d'elle-même l'adresse du compte autorisé.
    message["To"] = destinataire
    message["Subject"] = sujet
    message.set_content(texte)
    message.add_alternative(html, subtype="html")
    return message


def _envoyer_gmail_api(settings: Settings, message: EmailMessage) -> None:
    """Envoi par l'API Gmail : jeton d'accès obtenu avec le jeton de renouvellement, puis envoi."""
    try:
        with httpx.Client(timeout=20) as http:
            jeton = http.post(
                GOOGLE_JETON_URL,
                data={
                    "client_id": settings.gmail_client_id,
                    "client_secret": settings.gmail_client_secret,
                    "refresh_token": settings.gmail_refresh_token,
                    "grant_type": "refresh_token",
                },
            )
            if jeton.status_code != 200:
                # invalid_grant : autorisation retirée, ou expirée (application Google restée en « Testing »).
                raise EchecEnvoi(f"jeton Google refusé ({jeton.status_code}) : {jeton.text[:300]}")
            acces = jeton.json()["access_token"]
            brut = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
            envoi = http.post(GMAIL_ENVOI_URL, headers={"Authorization": f"Bearer {acces}"}, json={"raw": brut})
            if envoi.status_code != 200:
                raise EchecEnvoi(f"API Gmail : envoi refusé ({envoi.status_code}) : {envoi.text[:300]}")
    except httpx.HTTPError as e:
        raise EchecEnvoi(f"API Gmail injoignable : {e}") from e


def _envoyer_smtp(settings: Settings, message: EmailMessage) -> None:
    with smtplib.SMTP(settings.smtp_hote, settings.smtp_port, timeout=20) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(settings.smtp_utilisateur, settings.smtp_mot_de_passe)
        smtp.send_message(message)


def _envoyer(settings: Settings, destinataire: str, sujet: str, texte: str, html: str) -> None:
    message = _message(settings, destinataire, sujet, texte, html)
    if settings.gmail_api_configuree:
        _envoyer_gmail_api(settings, message)
    else:
        _envoyer_smtp(settings, message)


async def envoyer_acces(settings: Settings, acces: Acces, nouveau_compte: bool) -> None:
    """Envoie l'e-mail. Lève CourrielNonConfigure, ou smtplib.SMTPException / OSError (dont EchecEnvoi)."""
    if not settings.courriel_configure:
        raise CourrielNonConfigure("ni l'API Gmail (GMAIL_*) ni le SMTP (SMTP_*) ne sont configurés")
    sujet, texte, html = _corps(acces, settings, nouveau_compte)
    await asyncio.to_thread(_envoyer, settings, acces.email, sujet, texte, html)
    log.info("e-mail d'accès envoyé à %s", acces.email)


async def envoyer_code_2fa(settings: Settings, destinataire: str, nom: str, code: str, minutes: int = 10) -> None:
    """Code à 6 chiffres pour la double authentification par e-mail.

    Lève CourrielNonConfigure si rien n'est réglé, ou smtplib.SMTPException / OSError (dont EchecEnvoi).
    """
    if not settings.courriel_configure:
        raise CourrielNonConfigure("ni l'API Gmail (GMAIL_*) ni le SMTP (SMTP_*) ne sont configurés")

    sujet = "Votre code de connexion Devi fe agbale"
    lignes = [
        f"Bonjour {nom},",
        "",
        "Voici votre code de connexion :",
        "",
        code,
        "",
        f"Il est valable {minutes} minutes et ne peut servir qu'une fois.",
        "Si vous n'êtes pas à l'origine de cette connexion, changez votre mot de passe.",
        "",
        "Ne transmettez ce code à personne.",
        "",
        PIED_TEXTE,
    ]
    texte = "\n".join(lignes)
    html = f"""<!doctype html>
<html lang="fr"><body style="font-family:Arial,sans-serif;color:#14211b;line-height:1.5">
<p>Bonjour {escape(nom)},</p>
<p>Voici votre code de connexion :</p>
<p style="font-size:30px;font-weight:bold;letter-spacing:6px;background:#f1f5f2;padding:12px 18px;border-radius:8px;display:inline-block">{escape(code)}</p>
<p>Il est valable <strong>{minutes} minutes</strong> et ne peut servir qu'une fois.</p>
<p>Si vous n'êtes pas à l'origine de cette connexion, changez votre mot de passe.</p>
<p style="color:#5b6b63;font-size:13px">Ne transmettez ce code à personne.</p>
{PIED_HTML}
</body></html>"""
    await asyncio.to_thread(_envoyer, settings, destinataire, sujet, texte, html)
    log.info("code 2FA envoyé à %s", destinataire)


async def envoyer_code_reinitialisation(
    settings: Settings, destinataire: str, nom: str, code: str, minutes: int = 15
) -> None:
    """Code à 6 chiffres pour choisir un nouveau mot de passe (« Mot de passe oublié ? »).

    Lève CourrielNonConfigure si rien n'est réglé, ou smtplib.SMTPException / OSError (dont EchecEnvoi).
    """
    if not settings.courriel_configure:
        raise CourrielNonConfigure("ni l'API Gmail (GMAIL_*) ni le SMTP (SMTP_*) ne sont configurés")

    lien = settings.app_url.rstrip("/") + "/connexion"
    sujet = "Devi fe agbale : code pour changer votre mot de passe"
    lignes = [
        f"Bonjour {nom},",
        "",
        "Vous avez demandé à changer votre mot de passe. Voici votre code :",
        "",
        code,
        "",
        f"Il est valable {minutes} minutes et ne peut servir qu'une fois.",
        f"Entrez-le sur la page de connexion ({lien}), dans « Mot de passe oublié ? », puis choisissez votre nouveau mot de passe.",
        "",
        "Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.",
        "Ne transmettez ce code à personne.",
        "",
        PIED_TEXTE,
    ]
    texte = "\n".join(lignes)
    html = f"""<!doctype html>
<html lang="fr"><body style="font-family:Arial,sans-serif;color:#14211b;line-height:1.5">
<p>Bonjour {escape(nom)},</p>
<p>Vous avez demandé à changer votre mot de passe. Voici votre code :</p>
<p style="font-size:30px;font-weight:bold;letter-spacing:6px;background:#f1f5f2;padding:12px 18px;border-radius:8px;display:inline-block">{escape(code)}</p>
<p>Il est valable <strong>{minutes} minutes</strong> et ne peut servir qu'une fois.
Entrez-le sur <a href="{escape(lien)}">la page de connexion</a>, dans « Mot de passe oublié ? », puis choisissez votre nouveau mot de passe.</p>
<p>Si vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.</p>
<p style="color:#5b6b63;font-size:13px">Ne transmettez ce code à personne.</p>
{PIED_HTML}
</body></html>"""
    await asyncio.to_thread(_envoyer, settings, destinataire, sujet, texte, html)
    log.info("code de réinitialisation envoyé à %s", destinataire)
