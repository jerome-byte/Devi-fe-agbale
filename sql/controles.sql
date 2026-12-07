-- controles.sql : contrôles après une installation ou une mise en ligne (SQL Editor).
-- Lancer chaque requête et comparer au résultat attendu. Ne modifie rien.

select count(*) as tables_nouvelles from information_schema.tables
 where table_schema = 'public'
   and table_name in ('parametres','connexions_essais','journal_actions','doublons_possibles',
                      'annonces','districts','who_weight_for_height');   -- 7

select has_function_privilege('anon', 'run_rules(date,uuid,boolean,integer)', 'execute') as anon_peut_lancer;  -- false

select cle, valeur from parametres order by cle;       -- demo_active = true ; conseil_nutrition_actif = false

select count(*) as tables_poids_taille from who_weight_for_height;   -- 484

select count(*) as zones_carte from v_zones_carte;     -- 6 (quartiers de la démo)

select count(*) as enfants_demo from children where is_demo;   -- 300 (données fictives)
select count(*) as profils_demo from profiles
 where lower(email) in ('agent@example.com', 'educatrice@example.com', 'pilotage@example.com');  -- 3
