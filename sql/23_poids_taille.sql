-- =====================================================================
-- 23_poids_taille.sql : poids pour la taille (normes OMS 2006)
-- À exécuter après 22. Rejouable. Sans danger pour la version en ligne.
--
-- Tables OMS officielles (who.int, 4 décembre) dans donnees_sante/ : « poids pour la longueur »
-- (couché, 45 à 110 cm) et « poids pour la taille » (debout, 65 à 120 cm), chargées par
-- `npm run db:reference`. Comme la courbe PCIME « Poids-pour-taille couchée/debout » : table
-- couchée sous 87 cm, table debout à partir de 87 cm.
--
-- Le z-score poids pour la taille est calculé à chaque mesure (colonne weigh_ins.wfh_z) et
-- tracé sur la courbe du dossier. Il n'entre PAS encore dans le statut « à surveiller /
-- à orienter » ni dans les alertes : Gerson doit d'abord valider les seuils.
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.who_weight_for_height (
  sex        char(1) check (sex in ('M', 'F')),
  band       text not null check (band in ('couche', 'debout')),  -- couché : sous 87 cm
  height_cm  numeric not null,                                   -- pas de 0,5 cm
  l numeric, m numeric, s numeric,
  sd3neg numeric, sd2neg numeric, sd1neg numeric, sd0 numeric,
  sd1 numeric, sd2 numeric, sd3 numeric,
  primary key (sex, band, height_cm)
);
alter table public.who_weight_for_height enable row level security;
drop policy if exists lecture_referentiel on public.who_weight_for_height;
create policy lecture_referentiel on public.who_weight_for_height for select to anon, authenticated using (true);
grant select on public.who_weight_for_height to anon, authenticated;

alter table public.weigh_ins add column if not exists wfh_z numeric;

-- Calcul à l'insertion d'une mesure (après le déclencheur weigh_ins_compute, ordre alphabétique).
-- Table couchée sous 87 cm, debout à partir de 87 cm (règle PCIME de la courbe couchée/debout).
create or replace function public.trg_poids_taille() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  c record; r record;
begin
  if new.height_cm is null or new.height_cm <= 0 or new.wfh_z is not null then
    return new;
  end if;
  select birth_date, sex into c from children where id = new.child_id;
  select * into r from who_weight_for_height
   where sex = c.sex
     and band = case when new.height_cm < 87 then 'couche' else 'debout' end
     and height_cm = round(new.height_cm * 2) / 2;
  if found then
    new.wfh_z := round(lms_z(new.weight_kg, r.l, r.m, r.s), 2);
  end if;
  return new;
end $$;
drop trigger if exists weigh_ins_poids_taille on public.weigh_ins;
create trigger weigh_ins_poids_taille before insert on public.weigh_ins
  for each row execute function public.trg_poids_taille();

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- select sex, band, count(*) from who_weight_for_height group by 1, 2;
-- select measured_at, weight_kg, height_cm, wfh_z from weigh_ins where wfh_z is not null limit 5;
