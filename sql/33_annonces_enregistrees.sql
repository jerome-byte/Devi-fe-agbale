-- =====================================================================
-- 33_annonces_enregistrees.sql : annonces enregistrées au micro par le pilotage, ciblage par âge
-- À exécuter après 20 (familles_cibles par district) et 30. Rejouable.
--
-- - Le pilotage enregistre sa voix dans l'application ; le backend convertit l'audio en OGG/Opus
--   (format des vocaux WhatsApp) et le garde dans annonces_audio. Mêmes règles que les annonces
--   du catalogue : brouillon, validation par une autre personne, 20 familles au moins, deux
--   envois par semaine, journal.
-- - Ciblage par tranche d'âge : la famille reçoit l'annonce si l'un de ses enfants a l'âge visé.
-- - Les messages d'une annonce enregistrée ont le code 'annonce_vocale' et leur annonce_id.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Tranche d'âge visée ------------------------------------
alter table public.annonces add column if not exists age_min_mois int check (age_min_mois between 0 and 72);
alter table public.annonces add column if not exists age_max_mois int check (age_max_mois between 0 and 72);

-- ---------- 2. Audio des annonces enregistrées -------------------------
-- Table à part : le journal des annonces (lu par le pilotage) ne transporte pas l'audio.
-- Lu et écrit par le backend seulement.
create table if not exists public.annonces_audio (
  annonce_id  uuid primary key references public.annonces(id) on delete cascade,
  ogg         bytea not null,
  duree_s     numeric(5, 1) not null check (duree_s > 0 and duree_s <= 180),
  cree_le     timestamptz not null default now()
);
alter table public.annonces_audio enable row level security;
revoke all on public.annonces_audio from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.annonces_audio from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.annonces_audio from authenticated;
  end if;
end $$;

-- ---------- 3. Familles ciblées, avec l'âge ----------------------------
-- Une ligne par numéro de téléphone, sans les désabonnés. Avec une tranche d'âge, seuls les
-- enfants de cet âge comptent ; le message est rattaché au plus jeune d'entre eux.
drop function if exists public.familles_cibles(int, int);
create or replace function public.familles_cibles(
  p_zone_id int, p_district_id int default null, p_age_min_mois int default null, p_age_max_mois int default null
)
returns table(child_id uuid, guardian_id uuid, language text)
language sql stable set search_path = public, extensions as $$
  select distinct on (telephone_cle(g.phone)) c.id, g.id, coalesce(g.language, 'ewe')
    from children c
    join zones z on z.id = c.zone_id
    join guardians g on g.child_id = c.id and g.is_primary
    cross join lateral (
      select (extract(year from age(current_date, c.birth_date)) * 12
              + extract(month from age(current_date, c.birth_date)))::int as mois
    ) a
   where (p_zone_id is null or c.zone_id = p_zone_id)
     and (p_district_id is null or z.district_id = p_district_id)
     and (p_age_min_mois is null or a.mois >= p_age_min_mois)
     and (p_age_max_mois is null or a.mois <= p_age_max_mois)
     and telephone_cle(g.phone) is not null
     and not exists (select 1 from guardians x
                      where telephone_cle(x.phone) = telephone_cle(g.phone)
                        and x.annonces_refusees_at is not null)
   order by telephone_cle(g.phone), c.birth_date desc
$$;
do $$
begin
  revoke execute on function public.familles_cibles(int, int, int, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.familles_cibles(int, int, int, int) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.familles_cibles(int, int, int, int) from authenticated;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ---------- 4. Vérification -------------------------------------------
-- select count(*) from familles_cibles(null, null, 0, 11);   -- familles d'un enfant de moins d'un an
-- select a.id, a.statut, a.age_min_mois, a.age_max_mois, x.duree_s, length(x.ogg)
--   from annonces a join annonces_audio x on x.annonce_id = a.id order by a.cree_le desc;
