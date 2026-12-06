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

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from .journal import journaliser
from .securite import admin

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
