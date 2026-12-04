-- =====================================================================
-- 20_districts.sql : plusieurs districts et plusieurs administrateurs
-- À exécuter après 19, puis rejouer 02_views.sql (vues filtrées par district). Rejouable.
-- À exécuter AVANT le déploiement du backend du 3 décembre.
--
-- - Chaque zone appartient à un district ; les zones existantes vont au district du Golfe.
-- - Un compte de pilotage est rattaché à un district : il ne voit que les chiffres, les
--   structures, les comptes, les annonces et les alertes graves de son district.
-- - L'administrateur (rôle admin, national) voit tous les districts, crée les districts et
--   les comptes de pilotage et d'administration. Il peut y avoir plusieurs administrateurs.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Districts ---------------------------------------------
create table if not exists public.districts (
  id     int primary key,
  name   text not null,
  region text
);
create unique index if not exists districts_nom_unique on public.districts (lower(name));
insert into public.districts (id, name, region) values (1, 'Golfe', 'Grand Lomé') on conflict (id) do nothing;

alter table public.zones add column if not exists district_id int references public.districts(id);
update public.zones set district_id = 1 where district_id is null;
alter table public.zones alter column district_id set default 1;
alter table public.zones alter column district_id set not null;

alter table public.profiles add column if not exists district_id int references public.districts(id);
-- Les comptes de pilotage existants : district du Golfe.
update public.profiles set district_id = 1 where role = 'pilotage' and district_id is null;

-- Référentiel : lecture libre, comme les zones.
alter table public.districts enable row level security;
drop policy if exists lecture_referentiel on public.districts;
create policy lecture_referentiel on public.districts for select to anon, authenticated using (true);
grant select on public.districts to anon, authenticated;

-- ---------- 2. District de la personne connectée ----------------------
create or replace function public.mon_district() returns int
language sql stable security definer set search_path = public as $$
  select district_id from profiles where id = auth.uid() and active
$$;
grant execute on function public.mon_district() to authenticated;

-- ---------- 3. Annonces par district ---------------------------------
alter table public.annonces add column if not exists district_id int references public.districts(id);
update public.annonces set district_id = 1 where district_id is null;

drop policy if exists lecture_pilotage on public.annonces;
create policy lecture_pilotage on public.annonces for select to authenticated
  using (public.mon_role() = 'admin'
         or (public.mon_role() = 'pilotage' and district_id = public.mon_district()));

-- Familles ciblées : seulement dans le district de l'annonce.
drop function if exists public.familles_cibles(int);
create or replace function public.familles_cibles(p_zone_id int, p_district_id int default null)
returns table(child_id uuid, guardian_id uuid, language text)
language sql stable set search_path = public, extensions as $$
  select distinct on (telephone_cle(g.phone)) c.id, g.id, coalesce(g.language, 'ewe')
    from children c
    join zones z on z.id = c.zone_id
    join guardians g on g.child_id = c.id and g.is_primary
   where (p_zone_id is null or c.zone_id = p_zone_id)
     and (p_district_id is null or z.district_id = p_district_id)
     and telephone_cle(g.phone) is not null
     and not exists (select 1 from guardians x
                      where telephone_cle(x.phone) = telephone_cle(g.phone)
                        and x.annonces_refusees_at is not null)
   order by telephone_cle(g.phone), c.birth_date desc
$$;
do $$
begin
  revoke execute on function public.familles_cibles(int, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.familles_cibles(int, int) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.familles_cibles(int, int) from authenticated;
  end if;
end $$;

-- ---------- 4. Alertes graves des garderies : par district ------------
-- Le pilotage d'un district reçoit les cas graves des garderies de son district ;
-- l'administrateur (national) les reçoit tous.
drop policy if exists lecture_par_role on public.daycare_incidents;
create policy lecture_par_role on public.daycare_incidents for select to authenticated
  using (
    public.mon_role() = 'admin'
    or (public.mon_role() = 'educatrice' and daycare_id = public.ma_garderie())
    or (public.mon_role() = 'pilotage' and unicef_alerted_at is not null
        and exists (select 1 from public.daycares d join public.zones z on z.id = d.zone_id
                     where d.id = daycare_incidents.daycare_id and z.district_id = public.mon_district()))
  );

drop policy if exists lecture_unicef on public.child_protection_reports;
create policy lecture_unicef on public.child_protection_reports for select to authenticated
  using (
    public.mon_role() = 'admin'
    -- (Le pilotage ne lit pas les enfants : le district vient de la garderie ou du centre du signalement.)
    or (public.mon_role() = 'pilotage'
        and exists (select 1 from public.zones z
                     where z.district_id = public.mon_district()
                       and z.id = coalesce(
                         (select d.zone_id from public.daycares d where d.id = child_protection_reports.daycare_id),
                         (select h.zone_id from public.health_centers h where h.id = child_protection_reports.center_id))))
  );

notify pgrst, 'reload schema';

-- ---------- 5. Vérification -------------------------------------------
-- select d.name, count(z.*) from districts d left join zones z on z.district_id = d.id group by 1;
-- select email, role, district_id from profiles where role in ('pilotage', 'admin');
