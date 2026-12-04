-- =====================================================================
-- 21_specialiste.sql : vérifier le rendez-vous chez le spécialiste après un dépistage
-- « à orienter » (dossier de candidature)
-- À exécuter après 20 et après le 04 du 3 décembre (règle R12). Rejouable. Sans danger pour
-- la version en ligne : peut être exécuté avant le déploiement.
--
-- - Un dépistage « à orienter » n'envoie plus de vocal d'orientation automatique : l'éducatrice
--   ou l'agent propose aux parents d'aller consulter, ou les oriente vers un pédiatre (Gerson).
-- - Si l'agent n'a pas noté le passage chez le spécialiste 30 jours plus tard, le moteur
--   (run_rules, règle R12) crée une alerte « referral » pour l'agent du centre de l'enfant (ou
--   du centre partenaire de sa garderie) : appeler la famille, vérifier le rendez-vous.
-- - L'agent note le passage (date, ce qu'a dit le spécialiste) : l'alerte se ferme.
-- =====================================================================

set search_path = public, extensions;

alter table public.screenings add column if not exists specialiste_vu_le date;
alter table public.screenings add column if not exists specialiste_note text;
alter table public.screenings add column if not exists specialiste_note_par uuid references public.profiles(id) on delete set null;

-- Délai avant l'alerte, en jours (réglable).
insert into public.parametres (cle, valeur) values ('specialiste_delai_jours', '30') on conflict (cle) do nothing;

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- select child_id, age_months, screened_at, specialiste_vu_le from screenings where result = 'a_orienter';
-- select * from run_rules();   -- ligne « alertes spécialiste à vérifier »
