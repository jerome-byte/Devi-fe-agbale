-- =====================================================================
-- 24_mere_relais.sql : rôle de mère relais (dossier de candidature)
-- À exécuter après 23 et après le 04 du 3 décembre (règle R4b). Rejouable. Sans danger
-- pour la version en ligne : peut être exécuté avant le déploiement.
--
-- La mère relais est une volontaire d'un quartier (zone). Quand un enfant de son quartier a
-- manqué un vaccin depuis 7 jours, elle reçoit, en même temps que l'agent de santé, une alerte
-- « visite » : passer voir la famille. Elle ne voit que le strict nécessaire pour cette visite
-- (prénom et âge de l'enfant, nom et téléphone de la mère, vaccin manqué), par la vue
-- v_relais_visites : ni le dossier, ni les mesures, ni les messages, ni l'acte de naissance.
-- Le pilotage crée son compte (page Comptes), rattaché à une zone de son district.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Rôle, zone, type d'alerte ------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('agent', 'educatrice', 'pilotage', 'admin', 'relais'));
alter table public.profiles add column if not exists zone_id int references public.zones(id);

alter table public.alerts drop constraint if exists alerts_type_check;
alter table public.alerts add constraint alerts_type_check check (type in
  ('missed_7d', 'growth_stagnation', 'growth_surveiller', 'growth_orient',
   'birth_cert_missing', 'screening_due', 'referral', 'reply_unavailable', 'relais_visite'));
alter table public.alerts drop constraint if exists alerts_target_role_check;
alter table public.alerts add constraint alerts_target_role_check
  check (target_role in ('agent', 'educatrice', 'pilotage', 'relais'));

create or replace function public.ma_zone() returns int
language sql stable security definer set search_path = public as $$
  select zone_id from profiles where id = auth.uid() and active and role = 'relais'
$$;
grant execute on function public.ma_zone() to authenticated;

-- ---------- 2. Ce que voit la mère relais -------------------------------
create or replace view public.v_relais_visites with (security_barrier = true) as
select a.id as alerte_id, a.status as statut, a.created_at as cree_le,
       c.first_name as prenom, c.birth_date as naissance, z.name as quartier,
       g.name as mere, g.phone as telephone,
       s.contact_label as contact, a2.due_date as date_prevue,
       (current_date - a2.due_date) as jours_retard
  from public.alerts a
  join public.children c on c.id = a.child_id
  join public.zones z on z.id = c.zone_id
  left join public.appointments a2 on a2.id = a.appointment_id
  left join public.vaccine_schedule s on s.id = a2.schedule_id
  left join lateral (select g.name, g.phone from public.guardians g
                      where g.child_id = c.id order by g.is_primary desc limit 1) g on true
 where a.type = 'relais_visite' and a.target_role = 'relais'
   and a.status in ('open', 'acknowledged')
   and (public.mon_role() = 'admin'
        or (public.mon_role() = 'relais' and c.zone_id = public.ma_zone()));
revoke all on public.v_relais_visites from anon;
grant select on public.v_relais_visites to authenticated;

-- ---------- 3. Compte de démonstration ----------------------------------
-- Créer d'abord relais@example.com dans Supabase (Authentication > Users > Add user,
-- « Auto Confirm User »). Cette partie lui donne son rôle et son quartier (Bè-Kpota).
insert into public.profiles (id, full_name, role, zone_id, email)
select u.id, 'Afiwa Mensah', 'relais', 1, lower(u.email)
  from auth.users u where lower(u.email) = 'relais@example.com'
on conflict (id) do update set role = 'relais', zone_id = 1, full_name = excluded.full_name;

notify pgrst, 'reload schema';

-- ---------- 4. Vérification -------------------------------------------
-- select * from run_rules();                       -- ligne « alertes mère relais +7 j »
-- select * from v_relais_visites;                  -- en tant que mère relais
