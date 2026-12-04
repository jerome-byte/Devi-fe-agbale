-- =====================================================================
-- 22_tableau_de_bord.sql : carte, dépistages réalisés et écoute des messages (pilotage)
-- À exécuter après 21 (et après 02 rejoué avec 20 : vue zones_visibles). Rejouable. Sans
-- danger pour la version en ligne : peut être exécuté avant le déploiement.
--
-- Toujours aucune donnée nominative : des totaux par zone, filtrés par district
-- (zones_visibles, sql/02_views.sql).
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Position des zones (carte du tableau de bord) ----------
-- Positions APPROXIMATIVES du centre de chaque quartier de Lomé, pour placer les zones sur
-- une carte schématique ; à corriger au besoin. Une zone créée par le pilotage n'a pas de
-- position : elle s'affiche sous la carte.
alter table public.zones add column if not exists lat numeric;
alter table public.zones add column if not exists lng numeric;
update public.zones z set lat = v.lat, lng = v.lng
  from (values
    ('Bè-Kpota',   6.1530, 1.2470),
    ('Hanoukopé',  6.1340, 1.2190),
    ('Adidogomé',  6.1850, 1.1700),
    ('Agoè-Nyivé', 6.2250, 1.2050),
    ('Djidjolé',   6.1700, 1.2050),
    ('Baguida',    6.1600, 1.3300)
  ) as v(nom, lat, lng)
 where z.name = v.nom and z.lat is null;

create or replace view public.v_zones_carte as
select z.id as zone_id, z.name as zone, z.lat, z.lng
  from public.zones z
 where z.id in (select id from public.zones_visibles);

-- ---------- 2. Dépistages réalisés -----------------------------------
-- Par zone (zone 0 = toutes zones) : enfants en âge d'être dépistés (9 mois à 6 ans), enfants
-- dépistés, résultats, orientations et passages chez le spécialiste. Seuls les dépistages des
-- enfants encore en âge sont comptés : un dépistage fait avant 6 ans ne doit pas gonfler le taux
-- d'un enfant qui a dépassé l'âge des questionnaires.
create or replace view public.v_screening_by_zone as
with e as (
  select c.id, c.zone_id, z.name as zone,
         (c.birth_date <= current_date - interval '9 months'
          and c.birth_date > current_date - interval '72 months') as en_age
    from public.children c join public.zones_visibles z on z.id = c.zone_id
)
select coalesce(e.zone_id, 0)                                         as zone_id,
       coalesce(e.zone, 'Toutes zones')                               as zone,
       count(distinct e.id) filter (where e.en_age)                   as children_eligible,
       count(distinct s.child_id)                                     as children_screened,
       count(s.child_id)                                              as screenings,
       count(s.child_id) filter (where s.result = 'ok')               as ok,
       count(s.child_id) filter (where s.result = 'a_surveiller')     as a_surveiller,
       count(s.child_id) filter (where s.result = 'a_orienter')       as a_orienter,
       count(s.child_id) filter (where s.result = 'a_orienter' and s.specialiste_vu_le is not null) as specialiste_vu,
       count(s.child_id) filter (where s.screened_at >= current_date - 30) as last_30d
  from e left join public.screenings s on s.child_id = e.id and e.en_age
 group by grouping sets ((e.zone_id, e.zone), ());

-- ---------- 3. Écoute des messages par type -----------------------------
create or replace view public.v_listen_by_template as
select m.template_code,
       count(*) filter (where m.status in ('sent', 'delivered', 'listened')) as sent,
       count(*) filter (where m.status = 'listened')                         as listened,
       round(100.0 * count(*) filter (where m.status = 'listened')
             / nullif(count(*) filter (where m.status in ('sent', 'delivered', 'listened')), 0), 1) as listen_pct
  from public.messages m
  join public.children c on c.id = m.child_id
  join public.zones_visibles z on z.id = c.zone_id
 group by m.template_code;

-- ---------- 4. Droits ---------------------------------------------------
do $$
declare v text;
begin
  foreach v in array array['v_zones_carte', 'v_screening_by_zone', 'v_listen_by_template'] loop
    execute format('revoke all on public.%I from anon', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ---------- 5. Vérification -------------------------------------------
-- select * from v_screening_by_zone order by zone_id;
-- select * from v_listen_by_template order by sent desc;
