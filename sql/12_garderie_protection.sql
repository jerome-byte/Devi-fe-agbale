-- =====================================================================
-- 12_garderie_protection.sql : questionnaire de dépistage et signalement d'un enfant en danger
-- À exécuter après 10_garderie.sql. Rejouable. Sans danger pour une version plus
-- ancienne de l'application : peut être exécuté avant le déploiement.
--
-- - screenings : le résultat peut aussi être « à surveiller », et les réponses au
--   questionnaire sont gardées (pour l'agent de santé et le référent médical) ;
-- - child_protection_reports : signalement confidentiel d'un enfant en danger
--   (dossier, partie 2.10). Ni la famille, ni l'éducatrice, ni l'agent ne peuvent le lire ;
--   il est transmis à l'UNICEF (espace de pilotage) par 13_alertes_unicef.sql.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Dépistage : « à surveiller » et réponses ------------------
alter table public.screenings drop constraint if exists screenings_result_check;
alter table public.screenings add constraint screenings_result_check
  check (result in ('ok', 'a_surveiller', 'a_orienter'));
-- { "id de la question": true | false } ; null pour un résultat saisi sans questionnaire.
alter table public.screenings add column if not exists answers jsonb;

-- ---------- 2. Signalement d'un enfant en danger ------------------------
create table if not exists public.child_protection_reports (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references public.children(id) on delete cascade,
  daycare_id  int references public.daycares(id),
  center_id   int references public.health_centers(id),
  category    text not null check (category in
                ('violence_physique', 'negligence', 'violence_sexuelle', 'exploitation', 'autre')),
  note        text,
  -- L'auteur a aussi appelé la ligne Allô 1011.
  called_1011 boolean not null default false,
  reporter_role text check (reporter_role in ('educatrice', 'agent', 'pilotage')),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_protection_created on public.child_protection_reports (created_at desc);

-- RLS activée : seule la règle de 13_alertes_unicef.sql (pilotage, UNICEF) permet de lire.
-- Sans elle, personne ne lit cette table depuis l'application. Personne n'y écrit directement.
alter table public.child_protection_reports enable row level security;
revoke all on public.child_protection_reports from anon, authenticated;
grant select on public.child_protection_reports to authenticated;

-- Supabase : l'API relit le schéma.
notify pgrst, 'reload schema';

-- ---------- 3. Vérification -------------------------------------------
-- select category, called_1011, created_at from public.child_protection_reports order by created_at desc;
