-- =====================================================================
-- 11_acte_naissance.sql : l'acte de naissance caché à l'éducatrice, dans la base
-- À exécuter APRÈS le déploiement de la version de l'application du 2 décembre
-- (elle lit l'acte par la vue v_actes_naissance). Une version plus ancienne lit
-- la colonne directement : elle ne chargerait plus les enfants. Rejouable.
-- =====================================================================

set search_path = public, extensions;

-- Une règle de ligne (RLS) ne peut pas cacher une seule colonne. On retire donc la colonne
-- aux utilisateurs connectés, et l'agent la lit par une vue filtrée sur son centre.
revoke select on public.children from authenticated;
grant select (id, qr_token, first_name, birth_date, sex, center_id, daycare_id, zone_id,
              distance_km, is_demo, created_by, created_at)
  on public.children to authenticated;

create or replace view public.v_actes_naissance with (security_barrier = true) as
select c.id as child_id, c.has_birth_certificate, c.birth_cert_resolved_at
  from public.children c
 where public.mon_role() = 'admin'
    or (public.mon_role() = 'agent' and c.center_id = public.mon_centre());
revoke all on public.v_actes_naissance from anon;
grant select on public.v_actes_naissance to authenticated;

-- Supabase : l'API relit le schéma pour voir la nouvelle vue tout de suite.
notify pgrst, 'reload schema';

-- Vérification (en tant qu'éducatrice, doit être refusé) :
-- select has_birth_certificate from public.children limit 1;
