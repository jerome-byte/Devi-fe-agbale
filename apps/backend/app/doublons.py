"""Anti-doublon entre la garderie et le centre de santé (sql/18_doublons.sql).

Un même enfant est reconnu à son prénom, sa date de naissance et le téléphone de sa mère.
- Les trois concordent : on complète le dossier existant au lieu d'en créer un second.
- Deux sur trois : doute. L'agent de santé tranche ; l'éducatrice ne voit jamais cet écran
  (son inscription crée un dossier, et le doute part chez l'agent).
- Deux numéros différents : les deux sont gardés (second responsable).
"""

from datetime import date
from uuid import UUID

from fastapi import HTTPException

# Candidats : même date et même prénom, ou même date et même téléphone, ou même prénom et même
# téléphone avec une date proche (erreur de saisie d'un mois au plus).
SQL_CANDIDATS = """
with s as (select prenom_cle(%(prenom)s) as p, %(naissance)s::date as n, telephone_cle(%(telephone)s) as t),
c2 as (
  select c.id, c.first_name, c.birth_date, c.sex, c.center_id, c.daycare_id, c.created_at,
         d.center_id as centre_garderie, hc.name as centre, d.name as garderie,
         prenom_cle(c.first_name) = s.p as meme_prenom,
         c.birth_date = s.n as meme_date,
         (s.t is not null and exists (select 1 from guardians g
                                       where g.child_id = c.id and telephone_cle(g.phone) = s.t)) as meme_tel,
         (select g.phone from guardians g where g.child_id = c.id order by g.is_primary desc limit 1) as telephone
    from children c cross join s
    left join daycares d on d.id = c.daycare_id
    left join health_centers hc on hc.id = c.center_id
   where c.id <> all(%(sauf)s::uuid[])
     and c.birth_date between s.n - 31 and s.n + 31
)
select * from c2
 where (meme_date and meme_prenom) or (meme_date and meme_tel) or (meme_prenom and meme_tel)
 order by (meme_date and meme_prenom and meme_tel) desc, created_at
 limit 20
"""


def certitude(c: dict) -> str:
    return "sur" if c["meme_prenom"] and c["meme_date"] and c["meme_tel"] else "doute"


def raison(c: dict) -> str:
    if c["meme_prenom"] and c["meme_date"]:
        return "prenom_date"
    if c["meme_date"] and c["meme_tel"]:
        return "date_telephone"
    return "prenom_telephone"


def masquer(telephone: str | None) -> str | None:
    """« +228 90 12 34 56 » -> « •• •• •• 56 » : de quoi reconnaître la famille, sans tout montrer."""
    chiffres = "".join(ch for ch in (telephone or "") if ch.isdigit())
    return f"•• •• •• {chiffres[-2:]}" if len(chiffres) >= 2 else None


def dans_le_perimetre(c: dict, role: str | None, centre: int | None, garderie: int | None) -> bool:
    """L'agent compare avec les enfants sans centre (inscrits par une garderie) et ceux de son
    centre ; l'éducatrice avec les enfants sans garderie et ceux de la sienne. Le serveur, tous."""
    if role == "agent":
        return c["center_id"] is None or c["center_id"] == centre or c["centre_garderie"] == centre
    if role == "educatrice":
        return c["daycare_id"] is None or c["daycare_id"] == garderie
    return role in (None, "admin")


def resume(c: dict) -> dict:
    """Ce que l'agent voit d'un dossier candidat : le strict nécessaire pour trancher."""
    lieux = [x for x in (c.get("garderie"), c.get("centre")) if x]
    return {
        "id": str(c["id"]),
        "prenom": c["first_name"],
        "naissance": c["birth_date"].isoformat(),
        "sexe": c["sex"],
        "lieu": " · ".join(lieux) or "Sans structure",
        "telephone": masquer(c.get("telephone")),
        "certitude": certitude(c),
        "raison": raison(c),
    }


async def candidats(
    conn, prenom: str, naissance: date, telephone: str, role: str | None, centre: int | None,
    garderie: int | None, sauf: list[UUID] | None = None,
) -> list[dict]:
    lignes = await (
        await conn.execute(
            SQL_CANDIDATS, {"prenom": prenom, "naissance": naissance, "telephone": telephone, "sauf": sauf or []}
        )
    ).fetchall()
    return [c for c in lignes if dans_le_perimetre(c, role, centre, garderie)]


async def noter_doute(
    conn, nouveau: UUID, candidat: dict, statut: str = "a_verifier", par: UUID | None = None, centre: int | None = None
) -> None:
    """Doute à trancher par l'agent qui inscrit (centre), sinon par celui du centre de l'enfant
    existant, ou du centre partenaire de sa garderie."""
    await conn.execute(
        """insert into doublons_possibles (child_id, candidat_id, raison, center_id, statut, decided_by, decided_at)
           values (%s, %s, %s, coalesce(%s, %s, %s,
                   (select d.center_id from children c join daycares d on d.id = c.daycare_id where c.id = %s)),
                   %s, (select id from profiles where id = %s), case when %s <> 'a_verifier' then now() end)
           on conflict do nothing""",
        (
            nouveau, candidat["id"], raison(candidat), centre, candidat["center_id"], candidat["centre_garderie"], nouveau,
            statut, par if statut != "a_verifier" else None, statut,
        ),
    )


def verifier_choix(choisi: UUID, liste: list[dict]) -> dict:
    for c in liste:
        if c["id"] == choisi:
            return c
    raise HTTPException(409, "ce dossier ne correspond pas à l'enfant inscrit, ou n'est pas dans votre centre")
