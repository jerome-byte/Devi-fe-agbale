-- 15_voix_noms.sql — Prononciation des prénoms et des centres (2 déc. 2026)
--
-- Les messages vocaux sont fabriqués avec le vrai prénom de l'enfant et le vrai nom de son
-- centre (service de voix apps/voix). Les lettres que la voix ne lit pas (c, j, q) sont
-- converties automatiquement. Si le résultat sonne faux, la personne qui inscrit l'enfant
-- (ou le pilotage, pour un centre) écrit le nom comme il se dit : on le garde ici.
--
-- À exécuter AVANT de déployer le backend qui lit ces colonnes. Rejouable.

set search_path = public, extensions;

alter table public.children add column if not exists first_name_voice text;
alter table public.health_centers add column if not exists name_voice text;

comment on column public.children.first_name_voice is
  'Prénom écrit comme il se dit, pour la voix éwé (facultatif ; sinon règles automatiques).';
comment on column public.health_centers.name_voice is
  'Nom du centre écrit comme il se dit, pour la voix éwé (facultatif ; sinon règles automatiques).';

notify pgrst, 'reload schema';
