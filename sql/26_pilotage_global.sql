-- =====================================================================
-- 26_pilotage_global.sql : fusion de « admin » dans « pilotage » (4 décembre)
-- À exécuter après 24. Rejouer 20_districts.sql (s'il n'est pas déjà à jour), puis 02_views.sql.
-- Rejouable.
--
-- Modèle final : trois rôles seulement — pilotage, agent, educatrice.
-- Le pilotage (UNICEF + administration) est global : aucun rattachement à un district.
-- Les agents et éducatrices restent rattachés à leur structure.
-- La confidentialité des dossiers enfants ne change pas : le pilotage ne lit pas
-- children/guardians/appointments/weigh_ins/messages/alerts ; il lit les agrégats,
-- les structures, les comptes, les annonces et les alertes graves des garderies.
-- =====================================================================

set search_path = public, extensions;

-- 1. Les anciens comptes « admin » deviennent « pilotage ».
update public.profiles
   set role = 'pilotage'
 where role = 'admin';

-- 2. Le pilotage n'est plus rattaché à un district (si la colonne existe déjà via 20).
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'profiles' and column_name = 'district_id'
  ) then
    update public.profiles set district_id = null where role = 'pilotage';
  end if;
end $$;

-- 3. Trois rôles seulement.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('agent', 'educatrice', 'pilotage'));

-- 4. Le pilotage global lit tous les profils (page Comptes), pas seulement le sien.
drop policy if exists lecture_profil on public.profiles;
create policy lecture_profil on public.profiles for select to authenticated
  using (id = auth.uid() or public.mon_role() = 'pilotage');

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- select role, count(*) from profiles group by role;   -- agent / educatrice / pilotage
-- select email, role, district_id from profiles where role = 'pilotage';
