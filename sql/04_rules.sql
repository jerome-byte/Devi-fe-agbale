-- =====================================================================
-- 04_rules.sql : moteur de règles + avance rapide pour la démo
-- Exécuter après 01_schema.sql. Idempotent : peut tourner autant de fois que voulu.
-- Production : select * from run_rules();   (pg_cron toutes les heures, ou appel serveur)
-- =====================================================================

set search_path = public, extensions;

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

-- Annuler la simulation d'un enfant (remettre la démo à zéro entre deux répétitions)
create or replace function demo_reset_child(p_child_id uuid) returns void
language sql security definer set search_path = public, extensions as $$
  delete from messages where child_id = p_child_id;
  delete from alerts   where child_id = p_child_id;
  update appointments set status = 'planned', done_at = null
   where child_id = p_child_id and status = 'missed';
$$;

-- ---------- 5. Actions du tableau de bord ----------------------------
-- Prendre en charge / résoudre une alerte (écran /alertes).
create or replace function ack_alert(p_id uuid)
returns setof alerts
language sql security definer set search_path = public, extensions as $$
  update alerts set status = 'acknowledged'
   where id = p_id and status = 'open'
  returning *;
$$;

create or replace function resolve_alert(p_id uuid)
returns setof alerts
language sql security definer set search_path = public, extensions as $$
  update alerts set status = 'resolved', resolved_at = now()
   where id = p_id and status in ('open','acknowledged')
  returning *;
$$;

-- ---------- Réponse « 2 » de la mère : alerte pour l'agent ---------------
-- La mère répond « 2 » (empêchement) à la relance MISSED_3 : le backend enregistre
-- messages.response_key = 2 et lui renvoie reponse_empechement. Ce déclencheur crée
-- en plus une alerte pour l'agent de son centre, qui pourra la rappeler.
-- Une seule alerte ouverte par enfant et par rendez-vous.
create or replace function trg_reponse_empechement() returns trigger
language plpgsql as $$
begin
  if new.response_key = 2 and old.response_key is distinct from 2 then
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

-- Droits : commandes de démonstration appelées par le tableau de bord.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function run_rules(date, uuid, boolean, integer) to anon;
    grant execute on function demo_fast_forward(uuid, text) to anon;
    grant execute on function demo_reset_child(uuid) to anon;
    grant execute on function ack_alert(uuid) to anon;
    grant execute on function resolve_alert(uuid) to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function run_rules(date, uuid, boolean, integer) to authenticated;
    grant execute on function demo_fast_forward(uuid, text) to authenticated;
    grant execute on function demo_reset_child(uuid) to authenticated;
    grant execute on function ack_alert(uuid) to authenticated;
    grant execute on function resolve_alert(uuid) to authenticated;
  end if;
end $$;
