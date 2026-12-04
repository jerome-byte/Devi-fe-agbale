-- =====================================================================
-- 04_rules.sql : moteur de règles + avance rapide pour la démo
-- Exécuter après 01_schema.sql. Idempotent : peut tourner autant de fois que voulu,
-- avant ou après 06_securite_roles.sql (il ne rouvre plus rien aux visiteurs).
-- Production : select * from run_rules();   (pg_cron toutes les heures, ou appel serveur)
--
-- Sécurité (3 décembre) : les fonctions appelables depuis l'application
-- (run_rules, demo_fast_forward, demo_reset_child, ack_alert, resolve_alert) sont
-- « security definer » : elles passent outre les règles d'accès (RLS). Chacune vérifie
-- donc elle-même qui l'appelle :
--   - le serveur (backend, scripts : connexion directe sans jeton) peut tout faire ;
--   - l'administrateur peut tout faire ;
--   - l'agent de santé n'agit que sur les enfants et les alertes de son centre ;
--   - l'éducatrice seulement sur les alertes qui lui sont destinées, dans sa garderie ;
--   - le pilotage et les visiteurs non connectés n'agissent sur rien.
-- Les fonctions de démonstration se coupent en production :
--   update parametres set valeur = 'false' where cle = 'demo_active';
-- =====================================================================

set search_path = public, extensions;

-- ---------- 0. Qui appelle ? -------------------------------------------
-- Paramètres de l'application, lus par les fonctions. Personne ne les lit depuis le
-- navigateur (RLS sans règle) : on les change dans le SQL Editor.
create table if not exists parametres (
  cle    text primary key,
  valeur text not null
);
alter table parametres enable row level security;
-- La démo reste active sur la base de démonstration ; à mettre à 'false' en production.
insert into parametres (cle, valeur) values ('demo_active', 'true') on conflict (cle) do nothing;
-- Conseil nutrition de la semaine (R13, R14) : coupé tant que les vocaux de chaque tranche
-- d'âge ne sont pas enregistrés (textes de Gerson, voix de Jérôme). Seules les tranches listées
-- reçoivent le conseil ; 6-23 mois ont déjà leur vocal (nutrition_1).
insert into parametres (cle, valeur) values
  ('conseil_nutrition_actif', 'false'),
  ('conseil_nutrition_tranches', '6_8,9_11,12_23')
on conflict (cle) do nothing;
-- Activité d'éveil de la semaine (R15) : coupée tant que les activités (Gerson), vocaux et
-- vidéos (Jérôme) n'existent pas. NB : l'équipe avait mis l'éveil de côté le 2 décembre.
insert into parametres (cle, valeur) values ('activite_eveil_actif', 'false') on conflict (cle) do nothing;

-- Vrai pour une connexion serveur : connexion directe à la base sans jeton (backend,
-- scripts), ou jeton « service_role ». L'API de Supabase pose toujours un jeton
-- (rôle anon ou authenticated) : un navigateur n'est jamais pris pour le serveur.
create or replace function appel_serveur() returns boolean
language plpgsql stable set search_path = public, extensions as $$
declare
  v_role text;
begin
  v_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role');
  return v_role is null or v_role = 'service_role';
end $$;

create or replace function demo_active() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select valeur = 'true' from parametres where cle = 'demo_active'), false)
$$;

-- Rôle, centre et garderie de l'utilisateur connecté : mon_role(), mon_centre() et
-- ma_garderie() (06_securite_roles.sql, 07_comptes_structures.sql), lus à l'exécution.
-- Vrai si l'appelant peut agir sur cet enfant avec l'un des rôles donnés.
create or replace function peut_agir_sur_enfant(p_child_id uuid, p_roles text[] default array['agent'])
returns boolean
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_role text;
  c record;
begin
  if appel_serveur() then return true; end if;
  v_role := mon_role();
  if v_role is null then return false; end if;
  if v_role = 'admin' then return true; end if;
  if not v_role = any(p_roles) then return false; end if;
  select center_id, daycare_id into c from children where id = p_child_id;
  if not found then return false; end if;
  return (v_role = 'agent' and c.center_id is not null and c.center_id = mon_centre())
      or (v_role = 'educatrice' and c.daycare_id is not null and c.daycare_id = ma_garderie());
end $$;

-- Vrai si l'appelant peut prendre en charge ou résoudre cette alerte : l'agent pour les
-- alertes « agent » de son centre, l'éducatrice pour les alertes « éducatrice » de sa garderie.
create or replace function peut_traiter_alerte(p_id uuid) returns boolean
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_role text;
  a record;
begin
  if appel_serveur() then return true; end if;
  v_role := mon_role();
  if v_role is null then return false; end if;
  if v_role = 'admin' then return true; end if;
  select x.target_role, coalesce(x.center_id, c.center_id) as center_id, c.daycare_id
    into a
    from alerts x join children c on c.id = x.child_id
   where x.id = p_id;
  if not found then return false; end if;
  return (v_role = 'agent' and a.target_role = 'agent' and a.center_id = mon_centre())
      or (v_role = 'educatrice' and a.target_role = 'educatrice' and a.daycare_id = ma_garderie());
end $$;

create or replace function refuser(p_message text) returns void
language plpgsql as $$
begin
  raise exception '%', p_message using errcode = '42501';  -- insufficient_privilege
end $$;

-- ---------- 1. Calendrier vaccinal créé à l'inscription ---------------
-- (les enfants is_demo reçoivent leurs rendez-vous du seed)
create or replace function trg_generate_appointments() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not new.is_demo then
    insert into appointments (child_id, schedule_id, due_date)
    select new.id, s.id, new.birth_date + s.age_days
    from vaccine_schedule s
    on conflict (child_id, schedule_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists children_generate_appointments on children;
create trigger children_generate_appointments
  after insert on children for each row execute function trg_generate_appointments();

-- ---------- 2. Moteur de règles ---------------------------------------
-- p_as_of     : date de référence (aujourd'hui en production)
-- p_child_id  : limiter à un enfant (boutons de démo) ; null = tous
-- p_simulated : true = messages marqués « simulés » et immédiatement « sent »
create or replace function run_rules(
  p_as_of date default current_date,
  p_child_id uuid default null,
  p_simulated boolean default false,
  p_lookback_days int default 60      -- relances/alertes seulement sur les rendez-vous récents
) returns table(rule text, n int)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_n int;
  v_off int;
  v_tpl text;
begin
  -- Tout le district : serveur ou administrateur. Un enfant : l'agent de son centre.
  -- Une date simulée ou des messages « simulés » : seulement si la démo est active.
  if not appel_serveur() then
    if p_child_id is null then
      if mon_role() is distinct from 'admin' then
        perform refuser('run_rules : réservé au serveur pour tout le district');
      end if;
    elsif not peut_agir_sur_enfant(p_child_id, array['agent']) then
      perform refuser('run_rules : enfant hors de votre centre');
    end if;
    if (p_simulated or p_as_of is distinct from current_date) and not demo_active() then
      perform refuser('run_rules : fonctions de démonstration désactivées');
    end if;
  end if;

  -- R1 : rappels J-2, J-1, J0 — UN message par enfant et par contact vaccinal
  foreach v_off in array array[2, 1, 0] loop
    v_tpl := case v_off when 2 then 'J-2' when 1 then 'J-1' else 'J0' end;
    with ins as (
      insert into messages (child_id, guardian_id, appointment_id, template_code, channel, language,
                            scheduled_for, sent_at, status, is_simulated)
      select rep.child_id, g.id, rep.id, v_tpl, 'whatsapp', g.language,
             p_as_of::timestamptz + interval '8 hours',
             case when p_simulated then now() end,
             case when p_simulated then 'sent' else 'scheduled' end,
             p_simulated
      from (select distinct on (a.child_id, s.contact_no) a.id, a.child_id, s.contact_no
            from appointments a join vaccine_schedule s on s.id = a.schedule_id
            where a.status = 'planned' and a.due_date - p_as_of = v_off
              and (p_child_id is null or a.child_id = p_child_id)
            order by a.child_id, s.contact_no, s.id) rep
      join guardians g on g.child_id = rep.child_id and g.is_primary
      on conflict (appointment_id, template_code, channel) do nothing
      returning 1)
    select count(*) into v_n from ins;
    rule := 'rappel ' || v_tpl; n := v_n; return next;
  end loop;

  -- R2 : rendez-vous planifié non honoré à J+3 -> « missed »
  with upd as (
    update appointments a set status = 'missed'
    where a.status = 'planned' and a.due_date + 3 <= p_as_of
      and (p_child_id is null or a.child_id = p_child_id)
    returning 1)
  select count(*) into v_n from upd;
  rule := 'rendez-vous manqués (J+3)'; n := v_n; return next;

  -- R3 : relance vocale après un contact manqué (appel avec réponse 1/2/3), 1 par contact
  with ins as (
    insert into messages (child_id, guardian_id, appointment_id, template_code, channel, language,
                          scheduled_for, sent_at, status, is_simulated)
    select rep.child_id, g.id, rep.id, 'MISSED_3', 'whatsapp', g.language,
           (rep.due_date + 3)::timestamptz + interval '10 hours',
           case when p_simulated then now() end,
           case when p_simulated then 'sent' else 'scheduled' end,
           p_simulated
    from (select distinct on (a.child_id, s.contact_no) a.id, a.child_id, a.due_date, s.contact_no
          from appointments a join vaccine_schedule s on s.id = a.schedule_id
          where a.status = 'missed' and a.due_date + 3 <= p_as_of
            and a.due_date >= p_as_of - p_lookback_days
            and (p_child_id is null or a.child_id = p_child_id)
          order by a.child_id, s.contact_no, s.id) rep
    join guardians g on g.child_id = rep.child_id and g.is_primary
    on conflict (appointment_id, template_code, channel) do nothing
    returning 1)
  select count(*) into v_n from ins;
  rule := 'relance WhatsApp MISSED_3'; n := v_n; return next;

  -- R4 : contact manqué depuis 7 jours -> UNE alerte agent de santé (+ mère relais)
  with ins as (
    insert into alerts (child_id, appointment_id, type, target_role, center_id)
    select rep.child_id, rep.id, 'missed_7d', 'agent', c.center_id
    from (select distinct on (a.child_id, s.contact_no) a.id, a.child_id, s.contact_no
          from appointments a join vaccine_schedule s on s.id = a.schedule_id
          where a.status = 'missed' and a.due_date + 7 <= p_as_of
            and a.due_date >= p_as_of - p_lookback_days
            and (p_child_id is null or a.child_id = p_child_id)
          order by a.child_id, s.contact_no, s.id) rep
    join children c on c.id = rep.child_id
    where not exists (select 1 from alerts x where x.child_id = rep.child_id
                      and x.appointment_id = rep.id and x.type = 'missed_7d' and x.status in ('open','acknowledged'))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'alertes manqué +7 j'; n := v_n; return next;

  -- R4b : même contact manqué depuis 7 jours -> alerte « visite » à la mère relais du quartier,
  -- s'il y en a une (sql/24_mere_relais.sql : profiles.zone_id, rôle relais).
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'profiles' and column_name = 'zone_id') then
    execute $r4b$
      with ins as (
        insert into alerts (child_id, appointment_id, type, target_role, center_id)
        select rep.child_id, rep.id, 'relais_visite', 'relais', c.center_id
          from (select distinct on (a.child_id, s.contact_no) a.id, a.child_id
                  from appointments a join vaccine_schedule s on s.id = a.schedule_id
                 where a.status = 'missed' and a.due_date + 7 <= $1
                   and a.due_date >= $1 - $3
                   and ($2::uuid is null or a.child_id = $2)
                 order by a.child_id, s.contact_no, s.id) rep
          join children c on c.id = rep.child_id
         where exists (select 1 from profiles p
                        where p.role = 'relais' and p.zone_id = c.zone_id and coalesce(p.active, true))
           and not exists (select 1 from alerts x where x.child_id = rep.child_id
                            and x.appointment_id = rep.id and x.type = 'relais_visite'
                            and x.status in ('open', 'acknowledged'))
        returning 1)
      select count(*) from ins $r4b$
      into v_n using p_as_of, p_child_id, p_lookback_days;
  else
    v_n := 0;
  end if;
  rule := 'alertes mère relais +7 j'; n := v_n; return next;

  -- R5 : acte de naissance manquant -> message + alerte
  with ins as (
    insert into messages (child_id, guardian_id, template_code, channel, language,
                          scheduled_for, sent_at, status, is_simulated)
    select c.id, g.id, 'BIRTH_CERT', 'whatsapp', g.language, p_as_of::timestamptz + interval '9 hours',
           case when p_simulated then now() end,
           case when p_simulated then 'sent' else 'scheduled' end,
           p_simulated
    from children c join guardians g on g.child_id = c.id and g.is_primary
    where not c.has_birth_certificate
      and (p_child_id is null or c.id = p_child_id)
      and not exists (select 1 from messages m where m.child_id = c.id and m.template_code = 'BIRTH_CERT')
    returning 1)
  select count(*) into v_n from ins;
  rule := 'messages acte de naissance'; n := v_n; return next;

  -- L'acte de naissance reste du ressort de l'agent de santé, pas de la garderie,
  -- même pour un enfant inscrit via une garderie.
  with ins as (
    insert into alerts (child_id, type, target_role, center_id)
    select c.id, 'birth_cert_missing', 'agent', c.center_id
    from children c
    where not c.has_birth_certificate
      and (p_child_id is null or c.id = p_child_id)
      and not exists (select 1 from alerts x where x.child_id = c.id
                      and x.type = 'birth_cert_missing' and x.status in ('open','acknowledged'))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'alertes acte manquant'; n := v_n; return next;

  -- R6 : stagnation / chute de croissance (pesée récente de moins de 45 jours)
  with ins as (
    insert into alerts (child_id, type, target_role, center_id)
    select l.child_id, 'growth_stagnation', 'agent', c.center_id
    from v_last_weigh_in l join children c on c.id = l.child_id
    where l.trend <> 'ok' and l.measured_at >= p_as_of - 45
      and (p_child_id is null or l.child_id = p_child_id)
      and not exists (select 1 from alerts x where x.child_id = l.child_id
                      and x.type = 'growth_stagnation' and x.status in ('open','acknowledged'))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'alertes croissance'; n := v_n; return next;

  -- R7 : statut OMS (poids, taille ou IMC) -> alerte à l'agent
  with ins as (
    insert into alerts (child_id, type, target_role, center_id)
    select l.child_id,
           case when l.status = 'a_orienter' then 'growth_orient' else 'growth_surveiller' end,
           'agent', c.center_id
    from v_last_weigh_in l join children c on c.id = l.child_id
    where l.status in ('a_surveiller','a_orienter')
      and l.measured_at >= p_as_of - 45
      and (p_child_id is null or l.child_id = p_child_id)
      and not exists (
        select 1 from alerts x
         where x.child_id = l.child_id
           and x.type = case when l.status = 'a_orienter' then 'growth_orient' else 'growth_surveiller' end
           and x.status in ('open','acknowledged'))
      and not exists (
        select 1 from alerts x
         where x.child_id = l.child_id and x.type = 'growth_stagnation'
           and x.status in ('open','acknowledged'))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'alertes statut croissance'; n := v_n; return next;

  -- R8 : pesée due (mensuelle avant 2 ans, trimestrielle ensuite)
  with ins as (
    insert into messages (child_id, guardian_id, template_code, channel, language,
                          scheduled_for, sent_at, status, is_simulated)
    select c.id, g.id, 'PESEE', 'whatsapp', g.language,
           p_as_of::timestamptz + interval '9 hours',
           case when p_simulated then now() end,
           case when p_simulated then 'sent' else 'scheduled' end,
           p_simulated
    from children c
    join guardians g on g.child_id = c.id and g.is_primary
    left join lateral (
      select max(w.measured_at) as dernier from weigh_ins w where w.child_id = c.id
    ) lw on true
    where (p_child_id is null or c.id = p_child_id)
      and (
        lw.dernier is null
        or (c.birth_date > p_as_of - interval '24 months'
            and lw.dernier <= p_as_of - interval '1 month')
        or (c.birth_date <= p_as_of - interval '24 months'
            and lw.dernier <= p_as_of - interval '3 months')
      )
      and not exists (
        select 1 from messages m
         where m.child_id = c.id and m.template_code = 'PESEE'
           and m.scheduled_for >= date_trunc('month', p_as_of::timestamptz))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'messages pesée'; n := v_n; return next;

  -- R9 : message croissance (statut à surveiller/orienter ou stagnation)
  with ins as (
    insert into messages (child_id, guardian_id, template_code, channel, language,
                          scheduled_for, sent_at, status, is_simulated)
    select c.id, g.id, 'CROISSANCE', 'whatsapp', g.language,
           p_as_of::timestamptz + interval '9 hours',
           case when p_simulated then now() end,
           case when p_simulated then 'sent' else 'scheduled' end,
           p_simulated
    from v_last_weigh_in l
    join children c on c.id = l.child_id
    join guardians g on g.child_id = c.id and g.is_primary
    where (l.status in ('a_surveiller','a_orienter') or l.trend <> 'ok')
      and l.measured_at >= p_as_of - 45
      and (p_child_id is null or c.id = p_child_id)
      and not exists (
        select 1 from messages m
         where m.child_id = c.id and m.template_code = 'CROISSANCE'
           and m.scheduled_for >= date_trunc('month', p_as_of::timestamptz))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'messages croissance'; n := v_n; return next;

  -- R10 : vitamine A aux âges du calendrier (6, 12, … 54 mois)
  with ins as (
    insert into messages (child_id, guardian_id, template_code, channel, language,
                          scheduled_for, sent_at, status, is_simulated)
    select c.id, g.id, 'VITAMINE_A', 'whatsapp', g.language,
           p_as_of::timestamptz + interval '9 hours',
           case when p_simulated then now() end,
           case when p_simulated then 'sent' else 'scheduled' end,
           p_simulated
    from children c
    join guardians g on g.child_id = c.id and g.is_primary
    join vitamin_a_schedule v
      on v.produit = 'vitamine_a'
     and v.age_mois = (
       extract(year from age(p_as_of, c.birth_date)) * 12
       + extract(month from age(p_as_of, c.birth_date))
     )::int
    where (p_child_id is null or c.id = p_child_id)
      and not exists (
        select 1 from messages m
         where m.child_id = c.id and m.template_code = 'VITAMINE_A'
           and m.scheduled_for >= date_trunc('month', p_as_of::timestamptz))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'messages vitamine A'; n := v_n; return next;

  -- R11 : déparasitage aux âges du calendrier (12, 18, … 54 mois)
  with ins as (
    insert into messages (child_id, guardian_id, template_code, channel, language,
                          scheduled_for, sent_at, status, is_simulated)
    select c.id, g.id, 'DEPARASITAGE', 'whatsapp', g.language,
           p_as_of::timestamptz + interval '9 hours',
           case when p_simulated then now() end,
           case when p_simulated then 'sent' else 'scheduled' end,
           p_simulated
    from children c
    join guardians g on g.child_id = c.id and g.is_primary
    join vitamin_a_schedule v
      on v.produit = 'deparasitage'
     and v.age_mois = (
       extract(year from age(p_as_of, c.birth_date)) * 12
       + extract(month from age(p_as_of, c.birth_date))
     )::int
    where (p_child_id is null or c.id = p_child_id)
      and not exists (
        select 1 from messages m
         where m.child_id = c.id and m.template_code = 'DEPARASITAGE'
           and m.scheduled_for >= date_trunc('month', p_as_of::timestamptz))
    returning 1)
  select count(*) into v_n from ins;
  rule := 'messages déparasitage'; n := v_n; return next;

  -- R12 : dépistage « à orienter » sans passage chez le spécialiste noté après le délai
  -- (30 jours par défaut, parametres.specialiste_delai_jours) -> alerte « referral » à l'agent
  -- du centre de l'enfant, ou du centre partenaire de sa garderie (sql/21_specialiste.sql).
  if to_regclass('public.screenings') is not null
     and exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'screenings' and column_name = 'specialiste_vu_le') then
    execute $r12$
      with ins as (
        insert into alerts (child_id, type, target_role, center_id)
        select distinct on (s.child_id) s.child_id, 'referral', 'agent', coalesce(c.center_id, d.center_id)
          from screenings s
          join children c on c.id = s.child_id
          left join daycares d on d.id = c.daycare_id
         where s.result = 'a_orienter' and s.specialiste_vu_le is null
           and s.screened_at <= $1 - coalesce((select valeur::int from parametres where cle = 'specialiste_delai_jours'), 30)
           and ($2::uuid is null or s.child_id = $2)
           and not exists (select 1 from alerts x where x.child_id = s.child_id
                            and x.type = 'referral' and x.status in ('open', 'acknowledged'))
         order by s.child_id, s.screened_at
        returning 1)
      select count(*) from ins $r12$
      into v_n using p_as_of, p_child_id;
  else
    v_n := 0;
  end if;
  rule := 'alertes spécialiste à vérifier'; n := v_n; return next;

  -- R13 : conseil nutrition de la semaine, selon l'âge (0-5, 6-8, 9-11, 12-23, 24-59 mois),
  -- un par enfant tous les 7 jours (parametres.conseil_nutrition_actif et _tranches).
  if coalesce((select valeur = 'true' from parametres where cle = 'conseil_nutrition_actif'), false) then
    with ins as (
      insert into messages (child_id, guardian_id, template_code, channel, language,
                            scheduled_for, sent_at, status, is_simulated)
      select e.id, g.id, 'NUTRITION_' || e.tranche, 'whatsapp', g.language,
             p_as_of::timestamptz + interval '9 hours',
             case when p_simulated then now() end,
             case when p_simulated then 'sent' else 'scheduled' end,
             p_simulated
        from (select c.id,
                     case when c.mois < 6 then '0_5' when c.mois < 9 then '6_8' when c.mois < 12 then '9_11'
                          when c.mois < 24 then '12_23' else '24_59' end as tranche
                from (select c.id, (extract(year from age(p_as_of, c.birth_date)) * 12
                                    + extract(month from age(p_as_of, c.birth_date)))::int as mois
                        from children c
                       where (p_child_id is null or c.id = p_child_id)) c
               where c.mois between 0 and 59) e
        join guardians g on g.child_id = e.id and g.is_primary
       where e.tranche = any(string_to_array(coalesce(
               (select valeur from parametres where cle = 'conseil_nutrition_tranches'), ''), ','))
         and not exists (
           select 1 from messages x
            where x.child_id = e.id and x.template_code like 'NUTRITION%' and x.template_code <> 'NUTRITION_SUIVI'
              and x.scheduled_for > p_as_of::timestamptz - interval '6 days')
      returning 1)
    select count(*) into v_n from ins;
  else
    v_n := 0;
  end if;
  rule := 'conseils nutrition de la semaine'; n := v_n; return next;

  -- R14 : trois jours après le conseil, « Avez-vous pu le faire ? » (boutons 1 oui, 2 non).
  -- La réponse est notée sur ce message (webhook) ; un « 2 » n'alerte personne.
  if coalesce((select valeur = 'true' from parametres where cle = 'conseil_nutrition_actif'), false) then
    with ins as (
      insert into messages (child_id, guardian_id, template_code, channel, language,
                            scheduled_for, sent_at, status, is_simulated)
      select distinct on (m.child_id) m.child_id, m.guardian_id, 'NUTRITION_SUIVI', 'whatsapp', m.language,
             p_as_of::timestamptz + interval '18 hours',
             case when p_simulated then now() end,
             case when p_simulated then 'sent' else 'scheduled' end,
             p_simulated
        from messages m
       where m.template_code like 'NUTRITION%' and m.template_code <> 'NUTRITION_SUIVI'
         and m.status in ('sent', 'delivered', 'listened')
         and m.scheduled_for::date + 3 <= p_as_of and m.scheduled_for::date + 7 > p_as_of
         and (p_child_id is null or m.child_id = p_child_id)
         and not exists (select 1 from messages x where x.child_id = m.child_id
                          and x.template_code = 'NUTRITION_SUIVI' and x.scheduled_for > m.scheduled_for)
       order by m.child_id, m.scheduled_for desc
      returning 1)
    select count(*) into v_n from ins;
  else
    v_n := 0;
  end if;
  rule := 'questions « Avez-vous pu le faire ? »'; n := v_n; return next;

  -- R15 : activité d'éveil de la semaine, selon l'âge, un par enfant tous les 7 jours
  -- (parametres.activite_eveil_actif). Avant 1 an, un vocal (EVEIL_0_5, EVEIL_6_11) ; ensuite,
  -- une courte vidéo (EVEIL_12_23, EVEIL_24_35, EVEIL_36_71) : le format vient du fichier du
  -- catalogue (.ogg ou .mp4), que le backend envoie tel quel.
  if coalesce((select valeur = 'true' from parametres where cle = 'activite_eveil_actif'), false) then
    with ins as (
      insert into messages (child_id, guardian_id, template_code, channel, language,
                            scheduled_for, sent_at, status, is_simulated)
      select e.id, g.id, 'EVEIL_' || e.tranche, 'whatsapp', g.language,
             p_as_of::timestamptz + interval '17 hours',
             case when p_simulated then now() end,
             case when p_simulated then 'sent' else 'scheduled' end,
             p_simulated
        from (select c.id,
                     case when c.mois < 6 then '0_5' when c.mois < 12 then '6_11' when c.mois < 24 then '12_23'
                          when c.mois < 36 then '24_35' else '36_71' end as tranche
                from (select c.id, (extract(year from age(p_as_of, c.birth_date)) * 12
                                    + extract(month from age(p_as_of, c.birth_date)))::int as mois
                        from children c
                       where (p_child_id is null or c.id = p_child_id)) c
               where c.mois between 0 and 71) e
        join guardians g on g.child_id = e.id and g.is_primary
       where not exists (
         select 1 from messages x
          where x.child_id = e.id and x.template_code like 'EVEIL%'
            and x.scheduled_for > p_as_of::timestamptz - interval '6 days')
      returning 1)
    select count(*) into v_n from ins;
  else
    v_n := 0;
  end if;
  rule := 'activités d''éveil de la semaine'; n := v_n; return next;
end $$;

-- ---------- 3. Pesée : z-score et tendance calculés à l'insertion ------
-- Utilise who_weight_for_age si la table est chargée (méthode LMS), sinon laisse z_score vide.
create or replace function trg_weigh_in_compute() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  c record; r record; prev record; v_age numeric;
begin
  select birth_date, sex into c from children where id = new.child_id;
  v_age := coalesce(new.age_months, (new.measured_at - c.birth_date) / 30.4375);
  new.age_months := round(v_age, 1);
  select * into r from who_weight_for_age
   where sex = c.sex and age_months = round(v_age)::int;
  if found and new.z_score is null then
    new.z_score := round(lms_z(new.weight_kg, r.l, r.m, r.s), 2);
  end if;

  -- Taille et IMC (si la taille est saisie) : bande 0-2 avant 24 mois, 2-5 après.
  if new.height_cm is not null and new.height_cm > 0 then
    select * into r from who_height_for_age
     where sex = c.sex
       and band = case when v_age < 24 then '0-2' else '2-5' end
       and age_months = round(v_age)::int;
    if found and new.height_z is null then
      new.height_z := round(lms_z(new.height_cm, r.l, r.m, r.s), 2);
    end if;

    new.bmi := round(new.weight_kg / power(new.height_cm / 100.0, 2), 1);
    select * into r from who_bmi_for_age
     where sex = c.sex
       and band = case when v_age < 24 then '0-2' else '2-5' end
       and age_months = round(v_age)::int;
    if found and new.bmi_z is null then
      new.bmi_z := round(lms_z(new.bmi, r.l, r.m, r.s), 2);
    end if;
  end if;

  -- Statut : le plus grave des trois indicateurs ; IMC > +2 = surpoids à surveiller.
  new.status := 'normal';
  new.status_indicator := null;
  if new.z_score is not null then
    if new.z_score < -3 then
      new.status := 'a_orienter'; new.status_indicator := 'poids';
    elsif new.z_score < -2 then
      new.status := 'a_surveiller'; new.status_indicator := 'poids';
    end if;
  end if;
  if new.height_z is not null then
    if new.height_z < -3 then
      if new.status <> 'a_orienter' then
        new.status := 'a_orienter';
      end if;
      new.status_indicator := coalesce(new.status_indicator, 'taille');
    elsif new.height_z < -2 and new.status <> 'a_orienter' then
      new.status := 'a_surveiller';
      new.status_indicator := coalesce(new.status_indicator, 'taille');
    end if;
  end if;
  if new.bmi_z is not null then
    if new.bmi_z < -3 then
      if new.status <> 'a_orienter' then
        new.status := 'a_orienter';
      end if;
      new.status_indicator := coalesce(new.status_indicator, 'imc');
    elsif (new.bmi_z < -2 or new.bmi_z > 2) and new.status <> 'a_orienter' then
      new.status := 'a_surveiller';
      new.status_indicator := coalesce(new.status_indicator, 'imc');
    end if;
  end if;

  -- Stagnation (règle de Gerson) : dernière mesure à au moins un mois,
  -- poids identique ou en baisse, ou chute d'au moins une ligne de z-score.
  select weight_kg, z_score into prev from weigh_ins
   where child_id = new.child_id
     and measured_at <= new.measured_at - interval '1 month'
   order by measured_at desc limit 1;
  if new.trend is null then
    new.trend := case
      when prev.weight_kg is null then 'ok'
      when new.weight_kg < prev.weight_kg then 'chute'
      when new.weight_kg = prev.weight_kg then 'stagnation'
      when prev.z_score is not null and new.z_score is not null
        and prev.z_score - new.z_score >= 1 then 'stagnation'
      else 'ok' end;
  end if;

  -- Une stagnation ou une chute est aussi « à surveiller » (règle de Gerson).
  if new.trend in ('stagnation', 'chute')
     and coalesce(new.status, 'normal') = 'normal' then
    new.status := 'a_surveiller';
    new.status_indicator := coalesce(new.status_indicator, 'poids');
  end if;
  return new;
end $$;

drop trigger if exists weigh_ins_compute on weigh_ins;
create trigger weigh_ins_compute before insert on weigh_ins
  for each row execute function trg_weigh_in_compute();

-- ---------- 4. Boutons d'avance rapide (démo) --------------------------
-- demo_fast_forward(child, 'J-2' | 'J-1' | 'J0' | 'MISSED_3' | 'MISSED_7')
-- Cible le prochain rendez-vous de l'enfant (planifié ou manqué) et simule la date voulue.
create or replace function demo_fast_forward(p_child_id uuid, p_event text)
returns table(simulated_date date, rule text, n int)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_due date; v_as_of date;
begin
  if not demo_active() then
    perform refuser('Fonctions de démonstration désactivées');
  end if;
  if not peut_agir_sur_enfant(p_child_id, array['agent']) then
    perform refuser('Avance rapide : enfant hors de votre centre');
  end if;
  -- rendez-vous cible : le plus proche, planifié OU déjà manqué (pour enchaîner J-2 -> +3 j -> +7 j)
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
  return query select v_as_of, r.rule, r.n from run_rules(v_as_of, p_child_id, true) r;
end $$;

-- Annuler la simulation d'un enfant (remettre la démo à zéro entre deux répétitions).
-- Réservé à l'agent du centre de l'enfant (ou au serveur), et seulement quand la démo est active :
-- avant le 3 décembre, n'importe quel compte connecté pouvait effacer les messages et les
-- alertes de n'importe quel enfant.
-- (Elle passe de « language sql » à plpgsql : même nom, mêmes paramètres, même résultat.)
create or replace function demo_reset_child(p_child_id uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not demo_active() then
    perform refuser('Fonctions de démonstration désactivées');
  end if;
  if not peut_agir_sur_enfant(p_child_id, array['agent']) then
    perform refuser('Remise à zéro : enfant hors de votre centre');
  end if;
  delete from messages where child_id = p_child_id;
  delete from alerts   where child_id = p_child_id;
  update appointments set status = 'planned', done_at = null
   where child_id = p_child_id and status = 'missed';
end $$;

-- ---------- 5. Actions du tableau de bord ----------------------------
-- Prendre en charge / résoudre une alerte. Seulement une alerte destinée à son rôle,
-- dans son centre (agent) ou sa garderie (éducatrice).
create or replace function ack_alert(p_id uuid)
returns setof alerts
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not peut_traiter_alerte(p_id) then
    perform refuser('Alerte hors de votre centre');
  end if;
  return query
    update alerts set status = 'acknowledged'
     where id = p_id and status = 'open'
    returning *;
end $$;

create or replace function resolve_alert(p_id uuid)
returns setof alerts
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not peut_traiter_alerte(p_id) then
    perform refuser('Alerte hors de votre centre');
  end if;
  return query
    update alerts set status = 'resolved', resolved_at = now()
     where id = p_id and status in ('open','acknowledged')
    returning *;
end $$;

-- ---------- Réponse « 2 » de la mère : alerte pour l'agent ---------------
-- La mère répond « 2 » (empêchement) à la relance MISSED_3 : le backend enregistre
-- messages.response_key = 2 et lui renvoie reponse_empechement. Ce déclencheur crée
-- en plus une alerte pour l'agent de son centre, qui pourra la rappeler.
-- Une seule alerte ouverte par enfant et par rendez-vous.
create or replace function trg_reponse_empechement() returns trigger
language plpgsql as $$
begin
  -- Seulement la relance du vaccin manqué : un « 2 » à une autre question (conseil de
  -- nutrition, activité d'éveil : « Avez-vous pu le faire ? ») n'est pas un empêchement.
  if new.template_code = 'MISSED_3' and new.response_key = 2 and old.response_key is distinct from 2 then
    insert into alerts (child_id, appointment_id, type, target_role, center_id)
    select new.child_id, new.appointment_id, 'reply_unavailable', 'agent', c.center_id
    from children c
    where c.id = new.child_id
      and not exists (
        select 1 from alerts a
         where a.child_id = new.child_id and a.type = 'reply_unavailable'
           and a.appointment_id is not distinct from new.appointment_id
           and a.status in ('open', 'acknowledged'));
  end if;
  return new;
end $$;

drop trigger if exists messages_reponse_empechement on messages;
create trigger messages_reponse_empechement
  after update of response_key on messages
  for each row execute function trg_reponse_empechement();

-- Droits. Postgres (et Supabase, par ses droits par défaut) ouvre toute nouvelle fonction
-- à tout le monde : on retire donc explicitement le droit d'exécuter aux visiteurs non
-- connectés (anon) et à public. Les utilisateurs connectés gardent le droit d'appeler ;
-- chaque fonction vérifie ensuite leur rôle et leur centre. Rejouer ce script après
-- 06_securite_roles.sql ne rouvre donc plus rien.
do $$
declare
  f text;
begin
  foreach f in array array[
    'run_rules(date, uuid, boolean, integer)', 'demo_fast_forward(uuid, text)', 'demo_reset_child(uuid)',
    'ack_alert(uuid)', 'resolve_alert(uuid)',
    'appel_serveur()', 'demo_active()', 'peut_agir_sur_enfant(uuid, text[])', 'peut_traiter_alerte(uuid)',
    'refuser(text)'
  ] loop
    execute format('revoke execute on function public.%s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function public.%s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('grant execute on function public.%s to authenticated', f);
    end if;
  end loop;
  -- Paramètres : jamais lus ni écrits depuis l'application.
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.parametres from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.parametres from authenticated;
  end if;
end $$;
