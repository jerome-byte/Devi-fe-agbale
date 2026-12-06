"""Journal des actions sur les dossiers (sql/16_journal_actions.sql).

Qui a inscrit, vacciné, pesé, dépisté ou consulté quel dossier, et quand. Chaque route du
backend qui touche un dossier appelle `journaliser` dans la même transaction que l'action :
si l'action est annulée, sa ligne de journal l'est aussi.
"""

import logging
from uuid import UUID

from psycopg import errors
from psycopg.types.json import Jsonb

SQL_JOURNAL = """
insert into journal_actions (acteur, acteur_nom, acteur_role, action, child_id, center_id, details)
select %(acteur)s::uuid, p.full_name, coalesce(p.role, 'serveur'), %(action)s, %(enfant)s::uuid,
       (select coalesce(c.center_id, d.center_id)
          from children c left join daycares d on d.id = c.daycare_id
         where c.id = %(enfant)s::uuid),
       %(details)s
from (select 1) x
left join profiles p on p.id = %(acteur)s::uuid
"""

# Une consultation par personne et par dossier toutes les 10 minutes : rouvrir l'onglet ou
# recharger la page n'ajoute pas de ligne.
SQL_CONSULTATION_RECENTE = """
select 1 from journal_actions
where action = 'consultation' and child_id = %(enfant)s::uuid
  and acteur is not distinct from %(acteur)s::uuid
  and at > now() - interval '10 minutes'
limit 1
"""


log = logging.getLogger("devi.journal")


async def journaliser(
    conn, utilisateur: UUID | None, action: str, enfant_id: UUID | None = None, details: dict | None = None
) -> None:
    """Ajoute une ligne au journal, dans la transaction en cours.

    Tant que sql/16_journal_actions.sql n'a pas été exécuté, la table manque : l'action passe
    quand même (point de sauvegarde annulé), sans ligne de journal. De même pour une action
    que la contrainte de la table ne connaît pas encore.
    """
    try:
        async with conn.transaction():
            await conn.execute(
                SQL_JOURNAL,
                {
                    "acteur": utilisateur,
                    "action": action,
                    "enfant": enfant_id,
                    "details": Jsonb(details) if details else None,
                },
            )
    except errors.UndefinedTable:
        log.warning("journal_actions absente : exécuter sql/16_journal_actions.sql")
    except errors.CheckViolation:
        # Action ajoutée après le script 16 (demande, transfert...) : sql/30 l'autorise.
        log.warning("action %r refusée par journal_actions : exécuter sql/30_premier_acces_double_auth.sql", action)


async def journaliser_consultation(conn, utilisateur: UUID | None, enfant_id: UUID) -> bool:
    """Note l'ouverture d'un dossier, sauf si la même personne l'a ouvert il y a moins de 10 minutes."""
    params = {"acteur": utilisateur, "enfant": enfant_id}
    try:
        async with conn.transaction():
            if await (await conn.execute(SQL_CONSULTATION_RECENTE, params)).fetchone():
                return False
    except errors.UndefinedTable:
        return False
    await journaliser(conn, utilisateur, "consultation", enfant_id)
    return True
