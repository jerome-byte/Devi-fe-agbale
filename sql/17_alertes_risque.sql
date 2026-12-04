-- =====================================================================
-- 17_alertes_risque.sql : alertes lues dans la base, liste de l'agent classée par risque
-- À exécuter après 16. Rejouable. Sans danger pour la version en ligne : peut être
-- exécuté avant le déploiement.
--
-- 1. Chaque rôle ne lit que les alertes qui lui sont destinées : l'agent les alertes
--    « agent » de son centre, l'éducatrice les alertes « éducatrice » de sa garderie.
--    (Avant, l'agent lisait toutes les alertes de ses enfants, quel que soit leur destinataire.)
-- 2. Une alerte se ferme toute seule quand sa cause disparaît : vaccin fait, acte de naissance
--    obtenu, nouvelle mesure normale. L'application n'a plus à recalculer les alertes.
-- 3. v_risque_enfants : le score de risque d'abandon (v_child_risk) des enfants du centre de
--    l'agent, pour classer sa liste. Le pilotage ne lit toujours que v_risk_by_zone, sans nom.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Lecture des alertes par rôle et par centre -------------
-- (Même règle dans 06_securite_roles.sql et 10_garderie.sql, pour ne rien rouvrir en les rejouant.)
drop policy if exists lecture_par_role on public.alerts;
create policy lecture_par_role on public.alerts for select to authenticated
  using (
    public.mon_role() = 'admin'
    or exists (
      select 1 from public.children c
       where c.id = alerts.child_id
         and ((public.mon_role() = 'agent' and alerts.target_role = 'agent'
               and coalesce(alerts.center_id, c.center_id) = public.mon_centre())
           or (public.mon_role() = 'educatrice' and alerts.target_role = 'educatrice'
               and c.daycare_id = public.ma_garderie())))
  );

-- ---------- 2. Alertes fermées quand leur cause disparaît ---------------
-- Vaccin fait : les alertes « vaccin manqué », « empêchement » et « visite de la mère relais »
-- du même contact vaccinal (même visite) sont résolues.
create or replace function public.trg_rdv_fait_resout() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    update alerts a set status = 'resolved', resolved_at = now()
      from appointments x
      join vaccine_schedule sx on sx.id = x.schedule_id
     where a.appointment_id = x.id
       and x.child_id = new.child_id
       and sx.contact_no = (select s.contact_no from vaccine_schedule s where s.id = new.schedule_id)
       and a.type in ('missed_7d', 'reply_unavailable', 'relais_visite')
       and a.status in ('open', 'acknowledged');
  end if;
  return new;
end $$;
drop trigger if exists appointments_fait_resout on public.appointments;
create trigger appointments_fait_resout after update of status on public.appointments
  for each row execute function public.trg_rdv_fait_resout();

-- Acte de naissance obtenu.
create or replace function public.trg_acte_resout() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.has_birth_certificate and not coalesce(old.has_birth_certificate, false) then
    update alerts set status = 'resolved', resolved_at = now()
     where child_id = new.id and type = 'birth_cert_missing' and status in ('open', 'acknowledged');
  end if;
  return new;
end $$;
drop trigger if exists children_acte_resout on public.children;
create trigger children_acte_resout after update of has_birth_certificate on public.children
  for each row execute function public.trg_acte_resout();

-- Nouvelle mesure (la plus récente de l'enfant) : les alertes de croissance qui ne tiennent
-- plus sont résolues. Les nouvelles alertes viennent de run_rules (R6, R7), que le backend
-- lance pour l'enfant juste après la pesée.
create or replace function public.trg_mesure_resout() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (select 1 from weigh_ins w where w.child_id = new.child_id and w.measured_at > new.measured_at) then
    return new;
  end if;
  update alerts set status = 'resolved', resolved_at = now()
   where child_id = new.child_id and status in ('open', 'acknowledged')
     and ((type = 'growth_stagnation' and coalesce(new.trend, 'ok') = 'ok')
       or (type = 'growth_orient' and coalesce(new.status, 'normal') <> 'a_orienter')
       or (type = 'growth_surveiller' and coalesce(new.status, 'normal') <> 'a_surveiller'));
  return new;
end $$;
drop trigger if exists weigh_ins_mesure_resout on public.weigh_ins;
create trigger weigh_ins_mesure_resout after insert on public.weigh_ins
  for each row execute function public.trg_mesure_resout();

-- ---------- 3. Score de risque des enfants de l'agent ------------------
create or replace view public.v_risque_enfants with (security_barrier = true) as
select r.child_id, r.risk_score, r.missed_vaccines, r.no_birth_cert, r.growth_flag,
       r.unlistened_msgs, r.distance_km
  from public.v_child_risk r
 where public.mon_role() = 'admin'
    or (public.mon_role() = 'agent' and r.center_id = public.mon_centre());
revoke all on public.v_risque_enfants from anon;
grant select on public.v_risque_enfants to authenticated;

notify pgrst, 'reload schema';

-- ---------- 4. Vérification -------------------------------------------
-- En tant qu'agent : select type, target_role, count(*) from alerts group by 1, 2;
-- select * from v_risque_enfants order by risk_score desc limit 10;
