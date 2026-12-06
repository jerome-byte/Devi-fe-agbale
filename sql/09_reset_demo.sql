-- 09_reset_demo.sql — remettre la démo à zéro avant une répétition ou le pitch.
--
-- Ce que fait ce script : il supprime les annonces vocales du pilotage et les
-- vocaux d'orientation de la garderie. Ce sont les deux seules familles de
-- messages créées en dehors du seed de démonstration.
--
-- Ce qu'il ne touche pas : les enfants, les rendez-vous, les pesées, les alertes.
-- Pour l'enfant de démonstration (Kossi), relancer ensuite `sql/05_demo.sql` :
-- il le replace à 96 jours avec un rendez-vous à J+2, et efface ses messages.
--
-- Rejouable autant de fois que nécessaire.

-- 1) Aperçu : ce qui serait supprimé (lancer d'abord cette requête seule).
--
--   select template_code, count(*) as messages
--     from messages
--    where template_code in ('annonce_vaccination','annonce_vitamine_a','annonce_journee_sante','orientation')
--    group by 1 order by 2 desc;

begin;

delete from messages
 where template_code in (
   'annonce_vaccination',
   'annonce_vitamine_a',
   'annonce_journee_sante',
   'orientation'
 );

-- Annonces de la répétition (sql/19_annonces.sql) : sinon la limite de deux annonces par
-- semaine bloquerait la répétition suivante. Les désabonnements « 0 » de la démo sont levés.
do $$
begin
  if to_regclass('public.annonces') is not null then
    delete from messages where annonce_id is not null;
    delete from annonces;
    update guardians set annonces_refusees_at = null where annonces_refusees_at is not null;
  end if;
end $$;

commit;

-- 2) Contrôle après exécution : ces deux compteurs doivent être à 0.
--
--   select count(*) from messages
--    where template_code in ('annonce_vaccination','annonce_vitamine_a','annonce_journee_sante','orientation');
--
--   select * from v_kpis;

-- 3) Ensuite, pour recalier l'enfant de démonstration sur la date du jour :
--
--   cd scripts
--   npm run db:sql -- ../sql/05_demo.sql
