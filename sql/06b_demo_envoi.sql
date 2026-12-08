-- =====================================================================
-- 06b_demo_envoi.sql : boutons de démo qui envoient de VRAIS messages WhatsApp
-- À exécuter après 04_rules.sql (Cherif). N'écrase aucune fonction existante.
--
-- demo_fast_forward (Cherif) crée des messages « simulés », déjà marqués envoyés :
-- rien ne part sur WhatsApp. demo_envoyer prend la même date cible, mais crée des
-- messages « scheduled » datés de maintenant : le backend les envoie aussitôt.
--
--   select * from demo_envoyer('<child_id>', 'J-1');   -- J-2 | J-1 | J0 | MISSED_3 | MISSED_7
--   select demo_reset_envoi('<child_id>');             -- entre deux répétitions
-- =====================================================================

set search_path = public, extensions;

-- Sécurité (3 décembre) : ces deux fonctions ne sont appelées que par le backend, qui vérifie
-- d'abord que l'utilisateur est l'agent du centre de l'enfant. Elles refusent tout appel venu
-- de l'API de Supabase (navigateur), et se coupent avec la démo :
--   update parametres set valeur = 'false' where cle = 'demo_active';
-- appel_serveur() et demo_active() viennent de sql/04_rules.sql.

create or replace function demo_envoyer(p_child_id uuid, p_event text)
returns table(simulated_date date, rule text, n int)
language plpgsql set search_path = public, extensions as $$
declare
  v_due date; v_as_of date;
begin
  if not appel_serveur() then
    raise exception 'demo_envoyer : réservé au backend' using errcode = '42501';
  end if;
  if not demo_active() then
    raise exception 'Fonctions de démonstration désactivées' using errcode = '42501';
  end if;
  -- Même rendez-vous cible que demo_fast_forward.
  select min(due_date) into v_due from appointments
   where child_id = p_child_id and status in ('planned','missed') and due_date >= current_date - 1;
  if v_due is null then
    select min(due_date) into v_due from appointments
     where child_id = p_child_id and status = 'planned';
  end if;
  if v_due is null then raise exception 'Aucun rendez-vous planifié pour cet enfant'; end if;
  v_as_of := case p_event
    when 'J-2' then v_due - 2 when 'J-1' then v_due - 1 when 'J0' then v_due
    when 'MISSED_3' then v_due + 3 when 'MISSED_7' then v_due + 7
    else null end;
  if v_as_of is null then raise exception 'Événement inconnu : %', p_event; end if;

  -- Démo sur un enfant inscrit le jour même : lever le silence d'après inscription
  -- (sql/37_silence_inscription.sql), pour cet appel seulement (local à la transaction).
  perform set_config('devi.silence_inscription', 'off', true);
  return query select v_as_of, r.rule, r.n from run_rules(v_as_of, p_child_id, false) r;

  -- Les messages décidés pour la date simulée partent maintenant.
  update messages set scheduled_for = now()
   where child_id = p_child_id and status = 'scheduled' and not is_simulated
     and scheduled_for::date = v_as_of;
end $$;

-- Remise à zéro complète, messages réels compris (sinon la contrainte unique
-- empêcherait de renvoyer le même rappel à la répétition suivante).
-- Seuls les rendez-vous « manqués » repassent à « prévu » : les vaccins déjà faits
-- restent faits (comme demo_reset_child de Cherif).
create or replace function demo_reset_envoi(p_child_id uuid) returns void
language plpgsql set search_path = public, extensions as $$
begin
  if not appel_serveur() then
    raise exception 'demo_reset_envoi : réservé au backend' using errcode = '42501';
  end if;
  if not demo_active() then
    raise exception 'Fonctions de démonstration désactivées' using errcode = '42501';
  end if;
  delete from messages where child_id = p_child_id;
  delete from alerts   where child_id = p_child_id;
  update appointments set status = 'planned', done_at = null
   where child_id = p_child_id and status = 'missed';
end $$;

-- Personne d'autre que le serveur : ni visiteur, ni utilisateur connecté.
do $$
declare
  f text;
begin
  foreach f in array array['demo_envoyer(uuid, text)', 'demo_reset_envoi(uuid)'] loop
    execute format('revoke execute on function public.%s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function public.%s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke execute on function public.%s from authenticated', f);
    end if;
  end loop;
end $$;
