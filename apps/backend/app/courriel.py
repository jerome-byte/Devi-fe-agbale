"""E-mails du pilotage : invitation d'un nouveau compte, nouveau mot de passe provisoire.

Envoi par le SMTP de Gmail (STARTTLS, port 587) avec un mot de passe d'application.
Le mot de passe provisoire n'est valable que MOT_DE_PASSE_PROVISOIRE_H heures, et la
personne doit en choisir un autre à sa première connexion (sql/30_premier_acces_double_auth.sql).
"""

import asyncio
import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr
from html import escape

from .config import Settings

log = logging.getLogger("devi.courriel")

EXPEDITEUR_NOM = "ɖevi ƒe agbalẽ"


class CourrielNonConfigure(Exception):
    """SMTP_UTILISATEUR ou SMTP_MOT_DE_PASSE manquant."""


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
        sujet = "Votre compte ɖevi ƒe agbalẽ"
        intro = f"Un compte « {acces.fonction} » a été créé pour vous ({acces.structure})."
    else:
        sujet = "Votre nouveau mot de passe provisoire ɖevi ƒe agbalẽ"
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
</body></html>"""
    return sujet, texte, html


def _envoyer(settings: Settings, destinataire: str, sujet: str, texte: str, html: str) -> None:
    message = EmailMessage()
    message["From"] = formataddr((EXPEDITEUR_NOM, settings.smtp_expediteur or settings.smtp_utilisateur))
    message["To"] = destinataire
    message["Subject"] = sujet
    message.set_content(texte)
    message.add_alternative(html, subtype="html")
    with smtplib.SMTP(settings.smtp_hote, settings.smtp_port, timeout=20) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(settings.smtp_utilisateur, settings.smtp_mot_de_passe)
        smtp.send_message(message)


async def envoyer_acces(settings: Settings, acces: Acces, nouveau_compte: bool) -> None:
    """Envoie l'e-mail. Lève CourrielNonConfigure, ou smtplib.SMTPException / OSError."""
    if not settings.courriel_configure:
        raise CourrielNonConfigure("SMTP_UTILISATEUR ou SMTP_MOT_DE_PASSE non configuré")
    sujet, texte, html = _corps(acces, settings, nouveau_compte)
    await asyncio.to_thread(_envoyer, settings, acces.email, sujet, texte, html)
    log.info("e-mail d'accès envoyé à %s", acces.email)


async def envoyer_code_2fa(settings: Settings, destinataire: str, nom: str, code: str, minutes: int = 10) -> None:
    """Code à 6 chiffres pour la double authentification par e-mail.

    Lève CourrielNonConfigure si le SMTP n'est pas réglé, ou smtplib.SMTPException / OSError.
    """
    if not settings.courriel_configure:
        raise CourrielNonConfigure("SMTP_UTILISATEUR ou SMTP_MOT_DE_PASSE non configuré")

    sujet = "Votre code de connexion ɖevi ƒe agbalẽ"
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
</body></html>"""
    await asyncio.to_thread(_envoyer, settings, destinataire, sujet, texte, html)
    log.info("code 2FA envoyé à %s", destinataire)
