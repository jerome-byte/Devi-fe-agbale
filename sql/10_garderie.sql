-- =====================================================================
-- 10_garderie.sql : présences, dépistages et signalements de la garderie
-- À exécuter après 06_securite_roles.sql et 07_comptes_structures.sql. Rejouable.
-- Peut être exécuté avant le déploiement de la nouvelle version de l'application.
--
-- - attendances : l'arrivée d'un enfant à la garderie (une ligne par enfant et par jour) ;
-- - screenings : le résultat d'un dépistage aux âges clés ;
-- - daycare_incidents : un problème signalé par l'éducatrice, et la chaîne qui suit
--   (secours si la vie de l'enfant est en danger, parents d'abord, puis agent de santé) ;
-- - l'éducatrice ne lit plus dans la base ni les vaccins, ni les messages, ni les alertes
--   qui ne lui sont pas destinées (avant, seul l'écran les cachait).
--
-- Sans danger pour la version en ligne de l'application : peut être exécuté avant le
-- déploiement. L'acte de naissance est dans 11_acte_naissance.sql, à exécuter APRÈS.
--
-- Comme pour les autres tables, personne n'écrit directement : les écritures passent
-- par le backend (apps/backend/app/routes_app.py).
-- =====================================================================

set search_path = public, extensions;

-- ---------- 0. Enfants inscrits par une éducatrice : rattachés à sa garderie --
-- Jusqu'au 2 décembre, le backend n'enregistrait pas la garderie à l'inscription :
-- l'enfant disparaissait de l'écran de l'éducatrice qui venait de l'inscrire.
update public.children c
   set daycare_id = p.daycare_id,
       zone_id = coalesce(c.zone_id, d.zone_id)
  from public.profiles p
  join public.daycares d on d.id = p.daycare_id
 where c.created_by = p.id
   and p.role = 'educatrice'
   and c.daycare_id is null;

-- ---------- 1. Présences ----------------------------------------------
create table if not exists public.attendances (
  child_id    uuid not null references public.children(id) on delete cascade,
  day         date not null,
  daycare_id  int references public.daycares(id),
  arrived_at  timestamptz not null default now(),
  recorded_by uuid references public.profiles(id) on delete set null,
  primary key (child_id, day)
);
create index if not exists idx_attendances_daycare_day on public.attendances (daycare_id, day);

-- ---------- 2. Dépistages ---------------------------------------------
create table if not exists public.screenings (
  child_id    uuid not null references public.children(id) on delete cascade,
  age_months  int  not null,
  result      text not null check (result in ('ok', 'a_orienter')),
  screened_at date not null default current_date,
  daycare_id  int references public.daycares(id),
  recorded_by uuid references public.profiles(id) on delete set null,
  primary key (child_id, age_months)
);

-- ---------- 3. Problèmes signalés à la garderie -----------------------
create table if not exists public.daycare_incidents (
  id                   uuid primary key default gen_random_uuid(),
  child_id             uuid not null references public.children(id) on delete cascade,
  daycare_id           int references public.daycares(id),
  -- Centre à alerter : celui de l'enfant, sinon le centre de santé partenaire de la garderie.
  center_id            int references public.health_centers(id),
  kind                 text not null check (kind in
                         ('fievre', 'chute', 'digestif', 'alimentation', 'respiration', 'comportement', 'autre')),
  note                 text,
  life_threatening     boolean not null default false,
  emergency_called_at  timestamptz,
  parents_contacted_at timestamptz,
  -- Colonne conservée pour d'éventuelles anciennes lignes ; l'application ne la lit ni ne l'écrit plus.
  parents_channel      text check (parents_channel in ('appel', 'vocal')),
  parents_answer       text check (parents_answer in ('viennent', 'secours', 'evacuation', 'pas_de_reponse')),
  parents_answered_at  timestamptz,
  agent_alerted_at     timestamptz,
  agent_alert_reason   text check (agent_alert_reason in ('pas_de_reponse', 'evacuation', 'persiste', 'urgence')),
  -- Copiés au moment de l'alerte : l'agent doit pouvoir agir même si l'enfant
  -- n'est pas encore suivi dans son centre (inscrit seulement par la garderie).
  child_first_name     text,
  parent_phone         text,
  closed_at            timestamptz,
  created_at           timestamptz not null default now(),
  created_by           uuid references public.profiles(id) on delete set null
);
create index if not exists idx_incidents_daycare on public.daycare_incidents (daycare_id, created_at desc);
-- Cas grave (urgence vitale) : alerte à l'UNICEF, espace de pilotage (voir 13_alertes_unicef.sql).
alter table public.daycare_incidents add column if not exists unicef_alerted_at timestamptz;
alter table public.daycare_incidents add column if not exists unicef_seen_at timestamptz;
create index if not exists idx_incidents_center on public.daycare_incidents (center_id, created_at desc)
  where agent_alerted_at is not null;

-- ---------- 4. Sécurité (RLS) -----------------------------------------
alter table public.attendances enable row level security;
alter table public.screenings enable row level security;
alter table public.daycare_incidents enable row level security;

revoke all on public.attendances, public.screenings, public.daycare_incidents from anon;
grant select on public.attendances, public.screenings, public.daycare_incidents to authenticated;

-- Présences et dépistages : visibles seulement si l'enfant l'est (même règle que les pesées).
drop policy if exists lecture_par_role on public.attendances;
create policy lecture_par_role on public.attendances for select to authenticated
  using (exists (select 1 from public.children c where c.id = attendances.child_id));

drop policy if exists lecture_par_role on public.screenings;
create policy lecture_par_role on public.screenings for select to authenticated
  using (exists (select 1 from public.children c where c.id = screenings.child_id));

-- Signalements : l'éducatrice voit ceux de sa garderie ; le pilotage (UNICEF) seulement les
-- urgences vitales ; l'agent de santé aucun (décision du 2 décembre : les parents d'abord,
-- jamais l'agent).
drop policy if exists lecture_par_role on public.daycare_incidents;
create policy lecture_par_role on public.daycare_incidents for select to authenticated
  using (
    public.mon_role() = 'admin'
    or (public.mon_role() = 'educatrice' and daycare_id = public.ma_garderie())
    or (public.mon_role() = 'pilotage' and unicef_alerted_at is not null)
  );

-- ---------- 5. Vaccins, messages et alertes cachés à l'éducatrice -------
-- Mêmes règles que dans 06_securite_roles.sql (mis à jour le même jour), pour les appliquer
-- sans rejouer 06.
-- Ce que l'éducatrice ne voit pas (décision du 2 décembre) : ni les vaccins (rendez-vous),
-- ni les messages envoyés aux familles, ni les alertes qui ne lui sont pas destinées.
-- Avant, seul l'écran les cachait : la base les lui laissait lire.
drop policy if exists lecture_par_role on public.appointments;
create policy lecture_par_role on public.appointments for select to authenticated
  using (
    public.mon_role() is distinct from 'educatrice'
    and exists (select 1 from public.children c where c.id = appointments.child_id)
  );

drop policy if exists lecture_par_role on public.messages;
create policy lecture_par_role on public.messages for select to authenticated
  using (
    public.mon_role() is distinct from 'educatrice'
    and exists (select 1 from public.children c where c.id = messages.child_id)
  );

-- Alertes : chaque rôle seulement celles qui lui sont destinées, dans son centre ou sa
-- garderie (17_alertes_risque.sql, 3 décembre).
drop policy if exists lecture_par_role on public.alerts;
create policy lecture_par_role on public.alerts for select to authenticated
  using (
    public.mon_role() = 'admin'
    or exists (
      select 1 from public.children c
       where c.id = alerts.child_id
         and ((public.mon_role() = 'agent' and alerts.target_role = 'agent'
               and coalesce(alerts.center_id, c.center_id) = public.mon_centre())
           or (public.mon_role() = 'educatrice' and alerts.target_role = 'educatrice'
               and c.daycare_id = public.ma_garderie())))
  );

-- Supabase : l'API relit le schéma pour voir les nouvelles tables tout de suite.
notify pgrst, 'reload schema';

-- ---------- 6. Vérification -------------------------------------------
-- select count(*) from public.children where created_by is not null and daycare_id is null;
-- select * from public.daycare_incidents order by created_at desc limit 5;
