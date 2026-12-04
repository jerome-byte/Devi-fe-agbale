-- =====================================================================
-- 24_retrait_mere_relais.sql : retrait du rôle de mère relais (4 décembre 2026)
-- ---------------------------------------------------------------------
-- L'équipe a décidé de ne pas garder la mère relais. Ce script retire de la base tout ce que
-- l'ancien 24_mere_relais.sql (Cherif, 3 décembre) avait pu créer : vue, fonction, alertes,
-- comptes, colonne et valeurs des contraintes. Sans effet sur une base où il n'a jamais été
-- exécuté. Rejouable.
--
-- Le compte relais@example.com, s'il a été créé, se supprime à la main dans Supabase :
-- Authentication > Users.
-- =====================================================================

drop view if exists public.v_relais_visites;
drop function if exists public.ma_zone();

delete from public.alerts where type = 'relais_visite' or target_role = 'relais';
delete from public.profiles where role = 'relais';

alter table public.alerts drop constraint if exists alerts_type_check;
alter table public.alerts add constraint alerts_type_check check (type in
  ('missed_7d', 'growth_stagnation', 'growth_surveiller', 'growth_orient',
   'birth_cert_missing', 'screening_due', 'referral', 'reply_unavailable'));
alter table public.alerts drop constraint if exists alerts_target_role_check;
alter table public.alerts add constraint alerts_target_role_check
  check (target_role in ('agent', 'educatrice', 'pilotage'));

-- Fusion des anciens comptes « admin » dans le rôle global « pilotage » (4 décembre).
update public.profiles set role = 'pilotage' where role = 'admin';

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('agent', 'educatrice', 'pilotage'));
alter table public.profiles drop column if exists zone_id;

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- select count(*) from profiles where role = 'relais';                  -- 0
-- select to_regclass('public.v_relais_visites');                         -- null
