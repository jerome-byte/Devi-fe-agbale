-- =====================================================================
-- 15_securite_connexion.sql : audit de sécurité du 3 décembre
-- À exécuter après 14. Rejouable. Sans danger pour la version en ligne : peut être
-- exécuté avant le déploiement.
--
-- 1. Blocage de la connexion après plusieurs essais ratés : la connexion passe par le
--    serveur de l'application (apps/frontend, /api/connexion), qui note chaque essai ici
--    par le backend. 5 échecs pour un e-mail en 15 minutes, ou 20 depuis une même adresse
--    IP : connexion refusée pendant 15 minutes. Règle dans apps/backend/app/connexion.py.
-- 2. Les vues agrégées du pilotage ne sont plus lisibles sans être connecté (clé publique) :
--    seuls les référentiels (calendrier, tables OMS) le restent.
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Essais de connexion ------------------------------------
create table if not exists public.connexions_essais (
  id      bigserial primary key,
  email   text not null,
  ip      text,
  reussi  boolean not null,
  at      timestamptz not null default now()
);
create index if not exists idx_connexions_email on public.connexions_essais (lower(email), at desc);
create index if not exists idx_connexions_ip on public.connexions_essais (ip, at desc) where not reussi;

-- Personne ne la lit depuis l'application : seulement le backend (connexion serveur).
alter table public.connexions_essais enable row level security;
revoke all on public.connexions_essais from anon, authenticated;
revoke all on sequence public.connexions_essais_id_seq from anon, authenticated;

-- ---------- 2. Vues agrégées : utilisateurs connectés seulement --------
do $$
declare v text;
begin
  foreach v in array array[
    'v_kpis', 'v_zone_summary', 'v_coverage_by_zone', 'v_penta_dropout', 'v_birth_cert',
    'v_message_engagement', 'v_alerts_summary', 'v_growth_by_zone', 'v_coverage_trend',
    'v_demo_banner', 'v_risk_by_zone', 'v_zones', 'v_health_centers', 'v_daycares'
  ] loop
    if to_regclass('public.' || v) is not null then
      execute format('revoke select on public.%I from anon', v);
      execute format('grant select on public.%I to authenticated', v);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ---------- 3. Vérification -------------------------------------------
-- select email, count(*) filter (where not reussi) as echecs, max(at)
--   from public.connexions_essais group by 1 order by 3 desc limit 20;
-- Débloquer un compte tout de suite :
--   insert into public.connexions_essais (email, reussi) values ('agent@example.com', true);
