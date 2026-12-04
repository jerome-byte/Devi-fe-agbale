-- =====================================================================
-- 16_journal_actions.sql : journal des actions sur les dossiers des enfants
-- À exécuter après 15. Rejouable. Sans danger pour la version en ligne : peut être
-- exécuté avant le déploiement (le backend n'écrit dans le journal que si la table existe).
--
-- Qui a inscrit, vacciné, pesé, mesuré, dépisté ou consulté quel dossier, et quand.
-- - Le backend écrit une ligne à chaque action (apps/backend/app/journal.py) ; l'application
--   note chaque ouverture d'un dossier (consultation).
-- - Personne ne modifie ni n'efface une ligne : le journal ne fait que s'allonger.
-- - Lecture : l'administrateur lit tout ; l'agent de santé lit l'historique des dossiers de son
--   centre (sauf les signalements d'enfant en danger, confidentiels) ; personne d'autre.
-- - Le nom et le rôle de l'auteur sont copiés : la ligne reste lisible si le compte est supprimé.
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.journal_actions (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  acteur      uuid,                 -- profiles.id ; null pour le serveur (règles, scripts)
  acteur_nom  text,
  acteur_role text,                 -- agent, educatrice, pilotage, admin, relais, serveur
  action      text not null check (action in (
                'inscription', 'consultation', 'vaccination', 'pesee', 'acte_naissance',
                'presence', 'depistage', 'orientation', 'specialiste', 'signalement',
                'signalement_suite', 'protection', 'fusion', 'demo', 'annonce', 'alerte')),
  child_id    uuid,                 -- sans clé étrangère : la ligne reste si le dossier est fusionné
  center_id   int,                  -- centre de l'enfant au moment de l'action (filtre de lecture)
  details     jsonb
);
create index if not exists idx_journal_enfant on public.journal_actions (child_id, at desc);
create index if not exists idx_journal_acteur on public.journal_actions (acteur, at desc);
create index if not exists idx_journal_centre on public.journal_actions (center_id, at desc);

-- Le journal ne fait que s'allonger : ni modification, ni effacement.
create or replace function public.trg_journal_lecture_seule() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  raise exception 'Le journal des actions ne se modifie pas et ne s''efface pas' using errcode = '42501';
end $$;
drop trigger if exists journal_lecture_seule on public.journal_actions;
create trigger journal_lecture_seule before update or delete on public.journal_actions
  for each row execute function public.trg_journal_lecture_seule();

-- ---------- Sécurité (RLS) -----------------------------------------------
alter table public.journal_actions enable row level security;
revoke all on public.journal_actions from anon, authenticated;
revoke all on sequence public.journal_actions_id_seq from anon, authenticated;
grant select on public.journal_actions to authenticated;

drop policy if exists lecture_journal on public.journal_actions;
create policy lecture_journal on public.journal_actions for select to authenticated
  using (
    public.mon_role() = 'admin'
    or (public.mon_role() = 'agent'
        and action <> 'protection'
        and center_id = public.mon_centre())
  );

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- select at, acteur_nom, acteur_role, action, child_id, details
--   from public.journal_actions order by at desc limit 20;
