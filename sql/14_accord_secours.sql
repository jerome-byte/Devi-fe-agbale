-- =====================================================================
-- 14_accord_secours.sql : les secours selon l'accord des parents
-- À exécuter après 13. Rejouable. Sans danger pour la version en ligne.
--
-- Règle décidée le 2 décembre : quand l'éducatrice signale un problème, elle appelle
-- d'abord les parents ; selon leur accord, elle appelle les secours (118, 8200) et
-- l'UNICEF est alerté. Nouvelle réponse possible des parents : « secours ».
-- =====================================================================

set search_path = public, extensions;

alter table public.daycare_incidents drop constraint if exists daycare_incidents_parents_answer_check;
alter table public.daycare_incidents add constraint daycare_incidents_parents_answer_check
  check (parents_answer in ('viennent', 'secours', 'evacuation', 'pas_de_reponse'));

notify pgrst, 'reload schema';
