"""Blocage de la connexion après plusieurs essais ratés (audit de sécurité du 3 décembre).

La connexion passe par le serveur de l'application (apps/frontend, /api/connexion) :
1. il demande ici si l'e-mail ou l'adresse IP est bloqué ;
2. il essaie le mot de passe auprès de Supabase Auth ;
3. il note le résultat ici.

Règle : 5 échecs pour un même e-mail en 15 minutes (depuis la dernière connexion réussie),
ou 20 échecs depuis une même adresse IP : connexion refusée pendant 15 minutes.
Table : sql/15_securite_connexion.sql. Seul le serveur de l'application appelle ces routes
(jeton du backend) ; le mot de passe ne passe jamais par ici.

Premier accès (sql/30_premier_acces_double_auth.sql) : un mot de passe provisoire expiré est
refusé, et le serveur de l'application signale ici le mot de passe choisi par la personne.
"""

import logging
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from hmac import compare_digest, new as hmac_new
from secrets import randbelow
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from .courriel import CourrielNonConfigure, envoyer_code_2fa
from .journal import journaliser
from .securite import admin

log = logging.getLogger("devi.courriel")

router = APIRouter(prefix="/connexion", dependencies=[Depends(admin)])

ECHECS_EMAIL = 5
ECHECS_IP = 20
FENETRE = timedelta(minutes=15)


class Essai(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    ip: str | None = Field(default=None, max_length=64)

    @field_validator("email")
    @classmethod
    def minuscules(cls, v: str) -> str:
        return v.strip().lower()


class Resultat(Essai):
    reussi: bool


class MotDePasseChange(BaseModel):
    utilisateur: UUID


class CodeEmail(BaseModel):
    utilisateur: UUID
    session_id: str = Field(min_length=8, max_length=128)


class CodeEmailVerification(CodeEmail):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


EMAIL_CODE_MINUTES = 10
EMAIL_CODE_RESEND_S = 60
EMAIL_CODE_MAX_ATTEMPTS = 5
EMAIL_SESSION_HOURS = 12


def _hash_code(settings, session_id: str, code: str) -> str:
    """HMAC du code : un code à 6 chiffres seul serait trop facile à retrouver."""
    secret = (settings.admin_token or "devi-2fa-email").encode()
    return hmac_new(secret, f"{session_id}:{code}".encode(), sha256).hexdigest()


async def _profil_pour_code(conn, utilisateur: UUID) -> dict:
    """Profil actif et adresse e-mail réelle ; le code ne part jamais à une adresse vide."""
    p = await (
        await conn.execute(
            "select id, email, full_name from profiles where id = %s and coalesce(active, true)",
            (utilisateur,),
        )
    ).fetchone()
    if p is None:
        raise HTTPException(404, "compte introuvable")
    if not p["email"]:
        raise HTTPException(422, "aucune adresse e-mail sur ce compte : utilisez l'application d'authentification")
    return p


@router.post("/code-email")
async def envoyer_code_email(request: Request, corps: CodeEmail):
    """Envoie un code à 6 chiffres à l'adresse e-mail du profil pour cette session.

    Le navigateur ne choisit pas l'adresse : elle vient du profil authentifié. Le code est
    lié à l'identifiant de session Supabase et ne peut pas servir pour une autre connexion.
    """
    settings = request.app.state.settings
    async with request.app.state.pool.connection() as conn, conn.transaction():
        p = await _profil_pour_code(conn, corps.utilisateur)
        deja = await (
            await conn.execute(
                "select email_verified_until from sessions_2fa where session_id = %s and profile_id = %s",
                (corps.session_id, corps.utilisateur),
            )
        ).fetchone()
        if deja and deja["email_verified_until"] and deja["email_verified_until"] > datetime.now(UTC):
            return {"ok": True, "deja": True, "expire_minutes": EMAIL_CODE_MINUTES}

        precedent = await (
            await conn.execute(
                "select email_code_sent_at from sessions_2fa where session_id = %s and profile_id = %s",
                (corps.session_id, corps.utilisateur),
            )
        ).fetchone()
        if precedent and precedent["email_code_sent_at"]:
            ecart = (datetime.now(UTC) - precedent["email_code_sent_at"]).total_seconds()
            if ecart < EMAIL_CODE_RESEND_S:
                raise HTTPException(429, f"attendez {int(EMAIL_CODE_RESEND_S - ecart)} s avant de redemander un code")

        code = f"{randbelow(1_000_000):06d}"
        hash_code = _hash_code(settings, corps.session_id, code)
        await conn.execute(
            """insert into sessions_2fa
                 (session_id, profile_id, email_code_hash, email_code_expires_at,
                  email_code_attempts, email_code_sent_at, email_verified_at, email_verified_until)
               values (%s, %s, %s, now() + (%s * interval '1 minute'), 0, now(), null, null)
               on conflict (session_id) do update
                  set profile_id = excluded.profile_id,
                      email_code_hash = excluded.email_code_hash,
                      email_code_expires_at = excluded.email_code_expires_at,
                      email_code_attempts = 0,
                      email_code_sent_at = now(),
                      email_verified_at = null,
                      email_verified_until = null""",
            (corps.session_id, corps.utilisateur, hash_code, EMAIL_CODE_MINUTES),
        )
        await conn.execute("delete from sessions_2fa where created_at < now() - interval '30 days'")

    try:
        await envoyer_code_2fa(settings, p["email"], p["full_name"] or "à vous", code, EMAIL_CODE_MINUTES)
    except CourrielNonConfigure as e:
        log.warning("code 2FA : SMTP non configuré : %s", e)
        async with request.app.state.pool.connection() as conn:
            await conn.execute("update sessions_2fa set email_code_hash = null where session_id = %s", (corps.session_id,))
        raise HTTPException(503, "envoi d'e-mail non configuré sur le serveur") from e
    except Exception as e:
        log.exception("code 2FA : échec de l'envoi à %s", p["email"])
        async with request.app.state.pool.connection() as conn:
            await conn.execute("update sessions_2fa set email_code_hash = null where session_id = %s", (corps.session_id,))
        raise HTTPException(503, "l'e-mail n'a pas pu partir, réessayez") from e

    return {"ok": True, "expire_minutes": EMAIL_CODE_MINUTES}


@router.post("/code-email/verifier")
async def verifier_code_email(request: Request, corps: CodeEmailVerification):
    """Valide le code e-mail et marque cette session comme vérifiée (12 heures)."""
    settings = request.app.state.settings
    erreur: tuple[int, str] | None = None
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await _profil_pour_code(conn, corps.utilisateur)
        ligne = await (
            await conn.execute(
                """select email_code_hash, email_code_expires_at, email_code_attempts
                     from sessions_2fa
                    where session_id = %s and profile_id = %s
                    for update""",
                (corps.session_id, corps.utilisateur),
            )
        ).fetchone()
        if ligne is None or not ligne["email_code_hash"]:
            raise HTTPException(400, "aucun code en attente pour cette connexion")
        if ligne["email_code_expires_at"] is None or ligne["email_code_expires_at"] <= datetime.now(UTC):
            raise HTTPException(400, "code expiré : demandez-en un nouveau")
        if ligne["email_code_attempts"] >= EMAIL_CODE_MAX_ATTEMPTS:
            raise HTTPException(429, "trop de tentatives : demandez un nouveau code")

        attendu = _hash_code(settings, corps.session_id, corps.code)
        if not compare_digest(ligne["email_code_hash"], attendu):
            # On incrémente puis on sort normalement de la transaction : si on levait
            # l'exception ici, le rollback annulerait le compteur et permettrait le bruteforce.
            await conn.execute(
                "update sessions_2fa set email_code_attempts = email_code_attempts + 1 where session_id = %s",
                (corps.session_id,),
            )
            erreur = (400, "code incorrect")
        else:
            await conn.execute(
                """update sessions_2fa
                      set email_verified_at = now(),
                          email_verified_until = now() + (%s * interval '1 hour'),
                          email_code_hash = null,
                          email_code_expires_at = null
                    where session_id = %s""",
                (EMAIL_SESSION_HOURS, corps.session_id),
            )

    if erreur is not None:
        raise HTTPException(erreur[0], erreur[1])
    return {"ok": True}



# Mot de passe provisoire dépassé : le pilotage doit en générer un nouveau.
SQL_PROVISOIRE_EXPIRE = """
select 1 from profiles
 where lower(email) = %s and must_change_password and temp_password_expires_at < now()
"""


# Échecs depuis la dernière réussite, dans la fenêtre ; puis échecs de l'adresse IP.
SQL_ETAT = """
select
  (select count(*) from connexions_essais e
    where lower(e.email) = %(email)s and not e.reussi and e.at > now() - %(fenetre)s
      and e.at > coalesce((select max(x.at) from connexions_essais x
                            where lower(x.email) = %(email)s and x.reussi), '-infinity')) as echecs_email,
  (select max(e.at) from connexions_essais e
    where lower(e.email) = %(email)s and not e.reussi and e.at > now() - %(fenetre)s) as dernier_email,
  (select count(*) from connexions_essais e
    where %(ip)s::text is not null and e.ip = %(ip)s::text and not e.reussi
      and e.at > now() - %(fenetre)s) as echecs_ip,
  (select max(e.at) from connexions_essais e
    where %(ip)s::text is not null and e.ip = %(ip)s::text and not e.reussi
      and e.at > now() - %(fenetre)s) as dernier_ip
"""


def etat_blocage(ligne: dict, maintenant: datetime) -> dict:
    """{bloque, attendre_s, essais_restants} à partir des compteurs de la base."""
    fins = []
    if ligne["echecs_email"] >= ECHECS_EMAIL and ligne["dernier_email"]:
        fins.append(ligne["dernier_email"] + FENETRE)
    if ligne["echecs_ip"] >= ECHECS_IP and ligne["dernier_ip"]:
        fins.append(ligne["dernier_ip"] + FENETRE)
    fin = max(fins) if fins else None
    attendre = int((fin - maintenant).total_seconds()) if fin else 0
    return {
        "bloque": attendre > 0,
        "attendre_s": max(attendre, 0),
        "essais_restants": max(ECHECS_EMAIL - ligne["echecs_email"], 0),
    }


async def _etat(conn, email: str, ip: str | None) -> dict:
    ligne = await (await conn.execute(SQL_ETAT, {"email": email, "ip": ip, "fenetre": FENETRE})).fetchone()
    return etat_blocage(ligne, datetime.now(UTC))


@router.post("/verifier")
async def verifier(request: Request, corps: Essai):
    async with request.app.state.pool.connection() as conn:
        return await _etat(conn, corps.email, corps.ip)


@router.post("/resultat")
async def resultat(request: Request, corps: Resultat):
    async with request.app.state.pool.connection() as conn, conn.transaction():
        await conn.execute(
            "insert into connexions_essais (email, ip, reussi) values (%s, %s, %s)",
            (corps.email, corps.ip, corps.reussi),
        )
        # Ménage : on ne garde pas les essais au-delà de 30 jours.
        await conn.execute("delete from connexions_essais where at < now() - interval '30 days'")
        etat = await _etat(conn, corps.email, corps.ip)
        expire = corps.reussi and bool(await (await conn.execute(SQL_PROVISOIRE_EXPIRE, (corps.email,))).fetchone())
        return {**etat, "provisoire_expire": expire}


@router.post("/mot-de-passe-change")
async def mot_de_passe_change(request: Request, corps: MotDePasseChange):
    """Appelé par le serveur de l'application une fois le nouveau mot de passe accepté par Supabase Auth."""
    async with request.app.state.pool.connection() as conn, conn.transaction():
        ligne = await (
            await conn.execute(
                """update profiles set must_change_password = false, temp_password_expires_at = null,
                          password_changed_at = now()
                    where id = %s returning id""",
                (corps.utilisateur,),
            )
        ).fetchone()
        if ligne is None:
            raise HTTPException(404, "compte introuvable")
        await journaliser(conn, corps.utilisateur, "mot_de_passe")
    return {"ok": True}
