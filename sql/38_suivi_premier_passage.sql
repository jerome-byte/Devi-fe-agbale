-- =====================================================================
-- 38_suivi_premier_passage.sql : le suivi de santé commence au premier passage au centre (9 déc.).
-- Exécuter après 04_rules.sql et 37_silence_inscription.sql. Rejouable.
--
-- Un enfant inscrit par une garderie n'a pas de centre de santé (children.center_id vide) tant
-- qu'un agent ne l'a pas rattaché à son centre (scan de la carte, puis « Rattacher à mon centre »,
-- apps/backend/app/hors_centre.py). Décision de l'équipe : son suivi de santé commence à ce
-- moment-là. Avant, on ne sait pas quels vaccins il a déjà reçus (carnet papier), ni s'il a son
-- acte de naissance : la garderie ne les note pas.
--
-- Ce que fait ce script, pour un enfant SANS centre de santé, sur les messages des règles :
--   - non écrits : rappels de vaccin (J-2, J-1, J0), relance « vaccin manqué » (MISSED_3), acte de
--     naissance (BIRTH_CERT), croissance (CROISSANCE : « l'agent de santé va vous appeler »),
--     vitamine A et déparasitage ;
--   - passent sans changement : la bienvenue, la pesée du mois (« au centre de santé ou à la
--     garderie »), les conseils de nutrition, les réponses aux boutons, les annonces, les messages
--     simulés de la démo.
-- Dès que l'enfant est rattaché à un centre, la règle suivante (run_rules) écrit ces messages
-- normalement : comme ils n'ont jamais été écrits, rien ne les bloque.
-- Une exception après le rattachement : pas de « vaccin manqué » (MISSED_3) pour un vaccin dont la
-- date était AVANT le rattachement. Ce jour-là, l'agent a vu la mère, noté les vaccins du carnet
-- papier et prévu le rattrapage ; un vocal « votre enfant n'est pas venu » serait faux. L'agent
-- garde ses alertes de retard (missed_7d) pour ces vaccins. La date du rattachement est lue dans
-- le journal des actions (action « transfert », détail « rattachement », sql/16).
--
-- Les rappels « veille » et « jour J » citent le centre de santé : sans centre, leur envoi échouait
-- (« pas d'audio pour le centre None »).
--
-- Désactiver :  update parametres set valeur = 'false' where cle = 'suivi_premier_passage';
-- Retirer :     drop trigger if exists suivi_premier_passage on messages;
-- =====================================================================

set search_path = public, extensions;

insert into parametres (cle, valeur) values ('suivi_premier_passage', 'true')
on conflict (cle) do nothing;

-- Messages réservés aux enfants qui ont un centre de santé.
create or replace function messages_suivi_centre() returns text[]
language sql immutable as $$
  select array['J-2', 'J-1', 'J0', 'MISSED_3', 'BIRTH_CERT', 'CROISSANCE', 'VITAMINE_A', 'DEPARASITAGE']
$$;

create or replace function trg_suivi_premier_passage() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.is_simulated or new.status <> 'scheduled' then
    return new;
  end if;
  if not (new.template_code = any(messages_suivi_centre())) then
    return new;
  end if;
  if coalesce((select valeur from parametres where cle = 'suivi_premier_passage'), 'true') <> 'true' then
    return new;
  end if;
  if exists (select 1 from children where id = new.child_id and center_id is null) then
    raise log 'suivi_premier_passage : % non écrit pour l''enfant % (pas encore rattaché à un centre)',
      new.template_code, new.child_id;
    return null;  -- la ligne n'est pas insérée ; run_rules la compte simplement en moins
  end if;
  -- Rattaché : pas de relance pour un vaccin dû avant le rattachement.
  if new.template_code = 'MISSED_3' and new.appointment_id is not null
     and to_regclass('public.journal_actions') is not null
     and exists (
       select 1
         from journal_actions j, appointments a
        where a.id = new.appointment_id
          and j.child_id = new.child_id
          and j.action = 'transfert'
          and j.details ->> 'rattachement' = 'true'
          and a.due_date < j.at::date) then
    raise log 'suivi_premier_passage : MISSED_3 non écrit pour l''enfant % (vaccin dû avant le rattachement)',
      new.child_id;
    return null;
  end if;
  return new;
end $$;

drop trigger if exists suivi_premier_passage on messages;
create trigger suivi_premier_passage
  before insert on messages
  for each row execute function trg_suivi_premier_passage();

-- Messages de ce type déjà prévus pour un enfant sans centre, et pas encore partis : retirés.
-- Ils n'ont jamais été envoyés ; ils seront réécrits par les règles après le rattachement.
delete from messages m
 using children c
 where c.id = m.child_id
   and c.center_id is null
   and m.status = 'scheduled'
   and not m.is_simulated
   and m.template_code = any(messages_suivi_centre());

-- Contrôles :
--   select tgname from pg_trigger where tgrelid = 'messages'::regclass and tgname = 'suivi_premier_passage';
--   -- doit renvoyer 0 :
--   select count(*) from messages m join children c on c.id = m.child_id
--    where c.center_id is null and m.status = 'scheduled' and m.template_code = any(messages_suivi_centre());
