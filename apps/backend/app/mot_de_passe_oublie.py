"""« Mot de passe oublié ? » sur la page de connexion (sql/39_mot_de_passe_oublie.sql).

1. POST /connexion/mot-de-passe-oublie : la personne donne son adresse e-mail. Si un compte
   actif existe, un code à 6 chiffres part à cette adresse (valable 15 minutes). La réponse est
   la même que le compte existe ou non : on ne révèle pas quelles adresses ont un compte.
2. POST /connexion/mot-de-passe-oublie/changer : avec l'adresse, le code et le nouveau mot de
   passe, le backend vérifie le code puis change le mot de passe dans Supabase Auth (clé
   d'administration, comme pour les mots de passe provisoires du pilotage).

Seul le serveur de l'application appelle ces routes (jeton du backend, /api/mot-de-passe-oublie).
Garde-fous : code gardé en empreinte (HMAC), 5 essais par code, un nouveau code annule les
précédents, 1 code par minute et 5 par heure pour un compte, 20 demandes par heure pour une
adresse IP. La double authentification reste demandée à la connexion suivante.
"""

import logging
import re
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from hmac import compare_digest, new as hmac_new
from secrets import randbelow
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from .comptes import auth_admin
from .courriel import CourrielNonConfigure, envoyer_code_reinitialisation
from .journal import journaliser
from .securite import admin

log = logging.getLogger("devi.courriel")

router = APIRouter(prefix="/connexion", dependencies=[Depends(admin)])

CODE_MINUTES = 15
RENVOI_S = 60
CODES_PAR_HEURE = 5
DEMANDES_IP_PAR_HEURE = 20
ESSAIS_MAX = 5

REPONSE_DEMANDE = {
    "ok": True,
    "expire_minutes": CODE_MINUTES,
    "message": "Si un compte existe avec cette adresse, un code vient d'y être envoyé.",
}


class Demande(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    ip: str | None = Field(default=None, max_length=64)

    @field_validator("email")
    @classmethod
    def minuscules(cls, v: str) -> str:
        return v.strip().lower()


class Changement(Demande):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    mot_de_passe: str = Field(min_length=1, max_length=128)


def refus_mot_de_passe(m: str, email: str) -> str | None:
    """Même règle que l'écran et que le premier accès : 10 caractères, lettres et chiffres."""
    if len(m) < 10:
        return "Le mot de passe doit faire 10 caractères au moins."
    if len(m) > 128:
        return "Le mot de passe est trop long."
    if not re.search(r"[a-zA-Z]", m) or not re.search(r"\d", m):
        return "Le mot de passe doit contenir des lettres et des chiffres."
    locale = email.split("@")[0].lower()
    if locale and locale in m.lower():
        return "Le mot de passe ne doit pas contenir votre adresse e-mail."
    return None


def _empreinte(settings, demande_id: UUID, code: str) -> str:
    secret = (settings.admin_token or "devi-reinitialisation").encode()
    return hmac_new(secret, f"reinit:{demande_id}:{code}".encode(), sha256).hexdigest()


@router.post("/mot-de-passe-oublie")
async def demander(request: Request, corps: Demande):
    """Envoie un code si un compte actif existe ; même réponse sinon."""
    settings = request.app.state.settings
    if not settings.courriel_configure:
        # Vérifié avant de chercher le compte : la réponse ne dépend pas de son existence.
        raise HTTPException(503, "l'envoi d'e-mails n'est pas configuré sur le serveur : demandez un nouveau mot de passe au pilotage")

    async with request.app.state.pool.connection() as conn, conn.transaction():
        if corps.ip:
            n_ip = await (
                await conn.execute(
                    "select count(*) as n from reinitialisations_mdp where ip = %s and envoye_le > now() - interval '1 hour'",
                    (corps.ip,),
                )
            ).fetchone()
            if n_ip["n"] >= DEMANDES_IP_PAR_HEURE:
                raise HTTPException(429, "trop de demandes depuis cet appareil : réessayez dans une heure")

        p = await (
            await conn.execute(
                """select id, email, full_name from profiles
                    where lower(email) = %s and coalesce(active, true) limit 1""",
                (corps.email,),
            )
        ).fetchone()
        if p is None:
            log.info("mot de passe oublié : aucun compte actif pour l'adresse demandée")
            return REPONSE_DEMANDE

        recents = await (
            await conn.execute(
                """select count(*) as n, max(envoye_le) as dernier from reinitialisations_mdp
                    where profile_id = %s and envoye_le > now() - interval '1 hour'""",
                (p["id"],),
            )
        ).fetchone()
        if recents["dernier"] and datetime.now(UTC) - recents["dernier"] < timedelta(seconds=RENVOI_S):
            return REPONSE_DEMANDE  # un code vient de partir : on n'en renvoie pas un autre
        if recents["n"] >= CODES_PAR_HEURE:
            log.warning("mot de passe oublié : %s codes en une heure pour %s, demande ignorée", recents["n"], p["email"])
            return REPONSE_DEMANDE

        # Un nouveau code annule les précédents.
        await conn.execute(
            "update reinitialisations_mdp set utilise_le = now() where profile_id = %s and utilise_le is null",
            (p["id"],),
        )
        code = f"{randbelow(1_000_000):06d}"
        ligne = await (
            await conn.execute(
                """insert into reinitialisations_mdp (profile_id, email, code_hash, expire_le, ip)
                   values (%s, %s, '', now() + (%s * interval '1 minute'), %s) returning id""",
                (p["id"], p["email"], CODE_MINUTES, corps.ip),
            )
        ).fetchone()
        await conn.execute(
            "update reinitialisations_mdp set code_hash = %s where id = %s",
            (_empreinte(settings, ligne["id"], code), ligne["id"]),
        )
        await conn.execute("delete from reinitialisations_mdp where envoye_le < now() - interval '30 days'")

    try:
        await envoyer_code_reinitialisation(settings, p["email"], p["full_name"] or "à vous", code, CODE_MINUTES)
    except CourrielNonConfigure as e:
        raise HTTPException(503, "l'envoi d'e-mails n'est pas configuré sur le serveur") from e
    except Exception:
        # Le code n'est pas parti : on l'annule. La réponse reste la même (le compte existe ou non).
        log.exception("mot de passe oublié : échec de l'envoi à %s", p["email"])
        async with request.app.state.pool.connection() as conn:
            await conn.execute("update reinitialisations_mdp set utilise_le = now() where id = %s", (ligne["id"],))
    return REPONSE_DEMANDE


@router.post("/mot-de-passe-oublie/changer")
async def changer(request: Request, corps: Changement):
    """Vérifie le code, puis enregistre le nouveau mot de passe dans Supabase Auth."""
    settings = request.app.state.settings
    refus = refus_mot_de_passe(corps.mot_de_passe, corps.email)
    if refus:
        raise HTTPException(422, refus)

    erreur: tuple[int, str] | None = None
    async with request.app.state.pool.connection() as conn, conn.transaction():
        d = await (
            await conn.execute(
                """select r.id, r.profile_id, r.code_hash, r.expire_le, r.essais
                     from reinitialisations_mdp r join profiles p on p.id = r.profile_id
                    where lower(r.email) = %s and r.utilise_le is null and coalesce(p.active, true)
                    order by r.envoye_le desc limit 1
                    for update of r""",
                (corps.email,),
            )
        ).fetchone()
        if d is None or d["expire_le"] <= datetime.now(UTC):
            raise HTTPException(400, "code incorrect ou expiré : demandez-en un nouveau")
        if d["essais"] >= ESSAIS_MAX:
            raise HTTPException(429, "trop d'essais avec ce code : demandez-en un nouveau")
        if not compare_digest(d["code_hash"], _empreinte(settings, d["id"], corps.code)):
            # On compte l'essai et on sort normalement de la transaction : lever l'exception ici
            # annulerait le compteur et permettrait d'essayer tous les codes.
            await conn.execute("update reinitialisations_mdp set essais = essais + 1 where id = %s", (d["id"],))
            reste = ESSAIS_MAX - d["essais"] - 1
            erreur = (400, f"code incorrect ({reste} essai{'s' if reste > 1 else ''} restant{'s' if reste > 1 else ''})"
                      if reste > 0 else "code incorrect : demandez un nouveau code")

    if erreur is not None:
        raise HTTPException(erreur[0], erreur[1])

    # Le code est bon : nouveau mot de passe dans Supabase Auth (hors transaction : appel réseau).
    await auth_admin(request).changer_mot_de_passe(str(d["profile_id"]), corps.mot_de_passe)

    async with request.app.state.pool.connection() as conn, conn.transaction():
        await conn.execute(
            "update reinitialisations_mdp set utilise_le = now() where profile_id = %s and utilise_le is null",
            (d["profile_id"],),
        )
        # Un mot de passe choisi par la personne remplace aussi un mot de passe provisoire.
        await conn.execute(
            """update profiles set must_change_password = false, temp_password_expires_at = null,
                      password_changed_at = now()
                where id = %s""",
            (d["profile_id"],),
        )
        # Les essais ratés d'avant ne bloquent plus la connexion avec le nouveau mot de passe.
        await conn.execute(
            "insert into connexions_essais (email, ip, reussi) values (%s, %s, true)",
            (corps.email, corps.ip),
        )
        await journaliser(conn, d["profile_id"], "mot_de_passe", None, {"oublie": True})
    log.info("mot de passe réinitialisé pour le compte %s", d["profile_id"])
    return {"ok": True}
