-- =====================================================================
-- 37_silence_inscription.sql : le jour de l'inscription, la maman ne reçoit que la bienvenue ;
-- les autres vocaux partent ensuite, chacun à son heure (8 déc.).
-- Exécuter après 04_rules.sql et 06b_demo_envoi.sql. Rejouable.
--
-- Bug corrigé : à l'inscription d'un enfant, la maman recevait un vocal « pesée » (et ses
-- boutons) AVANT le vocal de bienvenue, à 22 h 48.
-- Cause : POST /app/enfants appelle run_rules(current_date, enfant) juste après le WELCOME ;
-- les règles écrivent leurs messages pour « aujourd'hui 8 h / 9 h / 10 h » ; l'heure étant
-- passée, le backend les envoyait aussitôt, et avant la bienvenue.
-- La pesée elle-même est corrigée dans 04_rules.sql (R8 compte depuis l'inscription).
--
-- Ce que fait ce script, pour un enfant inscrit AUJOURD'HUI, sur les messages des règles :
--   - rappels datés J-2, J-1, J0 : non écrits (« demain », « aujourd'hui » seraient faux le
--     lendemain ; l'agent est avec la maman au moment de l'inscription) ;
--   - les autres (acte de naissance, croissance, vitamine A, déparasitage, nutrition, relance) :
--     décalés au LENDEMAIN, à la même heure que prévu (9 h pour l'acte...), boutons compris
--     (le backend envoie toujours le vocal puis ses boutons ensemble).
-- Passent sans changement : le WELCOME, les réponses aux boutons, les annonces, l'orientation,
-- les messages simulés de la démo, et les vrais envois de démo (demo_envoyer, sql/06b).
--
-- Désactiver :  update parametres set valeur = 'false' where cle = 'silence_inscription';
-- Retirer :     drop trigger if exists silence_inscription on messages;
-- =====================================================================

set search_path = public, extensions;

-- Ancienne version de ce script (24 h de blocage), remplacée le même jour.
delete from parametres where cle = 'silence_inscription_h';
insert into parametres (cle, valeur) values ('silence_inscription', 'true')
on conflict (cle) do nothing;

-- Messages écrits par run_rules (04_rules.sql), plus NUTRITION_* (voir le déclencheur).
-- Même liste que AUTOMATIQUES dans apps/backend/app/envoi.py. Une nouvelle règle qui écrit
-- des messages doit être ajoutée aux deux endroits.
create or replace function messages_automatiques() returns text[]
language sql immutable as $$
  select array['J-2', 'J-1', 'J0', 'MISSED_3', 'BIRTH_CERT', 'PESEE', 'CROISSANCE',
               'VITAMINE_A', 'DEPARASITAGE']
$$;

create or replace function trg_silence_inscription() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_cree timestamptz;
  v_demain timestamptz;
begin
  -- Hors du champ : simulé, déjà envoyé, ou message qui n'est pas une règle.
  if new.is_simulated or new.status <> 'scheduled' then
    return new;
  end if;
  if not (new.template_code = any(messages_automatiques()) or new.template_code like 'NUTRITION%') then
    return new;
  end if;
  -- Vrai envoi de démo (demo_envoyer, sql/06b) : rien ne change pour cet appel.
  if current_setting('devi.silence_inscription', true) = 'off' then
    return new;
  end if;
  if coalesce((select valeur from parametres where cle = 'silence_inscription'), 'true') <> 'true' then
    return new;
  end if;

  select created_at into v_cree from children where id = new.child_id;
  if v_cree is null or v_cree::date <> current_date then
    return new;  -- enfant inscrit avant aujourd'hui : rien à faire
  end if;

  if new.template_code in ('J-2', 'J-1', 'J0') then
    raise log 'silence_inscription : % non écrit pour l''enfant % (inscrit aujourd''hui)',
      new.template_code, new.child_id;
    return null;  -- la ligne n'est pas insérée ; run_rules la compte simplement en moins
  end if;

  -- Demain, à la même heure que prévu (9 h par défaut si l'heure manque).
  v_demain := (current_date + 1)::timestamptz
              + coalesce(new.scheduled_for - date_trunc('day', new.scheduled_for), interval '9 hours');
  if new.scheduled_for is null or new.scheduled_for < v_demain then
    raise log 'silence_inscription : % de l''enfant % décalé au %', new.template_code, new.child_id, v_demain;
    new.scheduled_for := v_demain;
  end if;
  return new;
end $$;

drop trigger if exists silence_inscription on messages;
create trigger silence_inscription
  before insert on messages
  for each row execute function trg_silence_inscription();

-- Contrôle : doit renvoyer une ligne « silence_inscription ».
--   select tgname from pg_trigger where tgrelid = 'messages'::regclass and tgname = 'silence_inscription';
-- Après une inscription de test : WELCOME maintenant, le reste demain à son heure.
--   select template_code, status, scheduled_for from messages
--    where child_id = '<id de l''enfant>' order by scheduled_for;
