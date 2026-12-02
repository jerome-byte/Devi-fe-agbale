-- =====================================================================
-- 13_alertes_unicef.sql : les cas graves de la garderie vont à l'UNICEF (pilotage)
-- À exécuter après 10 et 12. Rejouable. Sans danger pour une version plus ancienne
-- de l'application : peut être exécuté avant le déploiement.
--
-- Règle décidée le 2 décembre :
-- - l'éducatrice prévient les parents, jamais l'agent de santé ;
-- - si c'est grave (urgence vitale, ou enfant en danger), elle appelle les secours et
--   l'UNICEF (espace de pilotage) est alerté, avec le prénom de l'enfant et le numéro
--   des parents pour pouvoir agir. C'est la seule exception à la règle « le pilotage ne
--   voit aucun nom » ; le reste du pilotage reste anonyme.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Problème grave à la garderie (urgence vitale) ------------
alter table public.daycare_incidents add column if not exists unicef_alerted_at timestamptz;
alter table public.daycare_incidents add column if not exists unicef_seen_at timestamptz;

-- Urgences vitales déjà signalées : alertées à l'UNICEF à leur date de création.
update public.daycare_incidents i
   set unicef_alerted_at = i.created_at,
       child_first_name = coalesce(i.child_first_name, c.first_name),
       parent_phone = coalesce(i.parent_phone, (select g.phone from public.guardians g
                                                 where g.child_id = c.id order by g.is_primary desc limit 1))
  from public.children c
 where c.id = i.child_id and i.life_threatening and i.unicef_alerted_at is null;

-- L'agent de santé ne reçoit plus rien : l'éducatrice voit les signalements de sa garderie,
-- le pilotage seulement les urgences vitales.
drop policy if exists lecture_par_role on public.daycare_incidents;
create policy lecture_par_role on public.daycare_incidents for select to authenticated
  using (
    public.mon_role() = 'admin'
    or (public.mon_role() = 'educatrice' and daycare_id = public.ma_garderie())
    or (public.mon_role() = 'pilotage' and unicef_alerted_at is not null)
  );

-- ---------- 2. Enfant en danger : transmis à l'UNICEF ---------------------
alter table public.child_protection_reports add column if not exists child_first_name text;
alter table public.child_protection_reports add column if not exists parent_phone text;
alter table public.child_protection_reports add column if not exists daycare_name text;
alter table public.child_protection_reports add column if not exists seen_at timestamptz;

update public.child_protection_reports r
   set child_first_name = coalesce(r.child_first_name, c.first_name),
       parent_phone = coalesce(r.parent_phone, (select g.phone from public.guardians g
                                                 where g.child_id = c.id order by g.is_primary desc limit 1)),
       daycare_name = coalesce(r.daycare_name, (select d.name from public.daycares d where d.id = r.daycare_id))
  from public.children c
 where c.id = r.child_id;

-- Lisible seulement par le pilotage (UNICEF) et l'administrateur. L'auteur, la famille et
-- les autres utilisateurs ne le voient toujours pas.
grant select on public.child_protection_reports to authenticated;
drop policy if exists lecture_unicef on public.child_protection_reports;
create policy lecture_unicef on public.child_protection_reports for select to authenticated
  using (public.mon_role() in ('pilotage', 'admin'));

-- Supabase : l'API relit le schéma.
notify pgrst, 'reload schema';

-- ---------- 3. Vérification -------------------------------------------
-- select child_first_name, life_threatening, unicef_alerted_at from public.daycare_incidents order by created_at desc limit 5;
-- select category, child_first_name, daycare_name, seen_at from public.child_protection_reports order by created_at desc;
