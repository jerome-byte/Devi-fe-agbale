-- =====================================================================
-- 19_annonces.sql : confidentialité des annonces vocales du pilotage
-- À exécuter après 18 (et après 04, qui crée la table parametres). Rejouable. À exécuter
-- AVANT le déploiement du backend du 3 décembre (il lit ces tables).
--
-- Règles :
-- - ciblage calculé par le serveur : une annonce part à une famille par numéro de téléphone,
--   jamais à une liste choisie dans le navigateur ;
-- - au moins 20 familles par envoi (une annonce à 3 familles d'un quartier en dirait trop) ;
-- - aucune donnée d'enfant dans un message de masse : seulement les messages « Annonce » du
--   catalogue, sans prénom ni centre (vérifié par le backend) ;
-- - désabonnement : la famille répond « 0 » ; plus aucune annonce pour ce numéro ;
-- - deux annonces envoyées par semaine au plus ;
-- - journal : qui a enregistré l'annonce, qui l'a validée (une autre personne), quand, combien
--   de familles.
-- Les seuils se règlent dans la table parametres (voir plus bas).
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Journal des annonces ----------------------------------
create table if not exists public.annonces (
  id              uuid primary key default gen_random_uuid(),
  modele          text not null,              -- id du catalogue audio (annonce_vaccination...)
  zone_id         int references public.zones(id),   -- null : tout le district
  statut          text not null default 'brouillon' check (statut in ('brouillon', 'envoyee', 'annulee')),
  familles_prevues int,                       -- au moment de l'enregistrement
  familles        int,                        -- au moment de l'envoi
  cree_par        uuid references public.profiles(id) on delete set null,
  cree_par_nom    text,
  cree_le         timestamptz not null default now(),
  valide_par      uuid references public.profiles(id) on delete set null,
  valide_par_nom  text,
  valide_le       timestamptz,
  annule_par_nom  text,
  annule_le       timestamptz
);
create index if not exists idx_annonces_envoyees on public.annonces (valide_le desc) where statut = 'envoyee';

-- Chaque message d'une annonce garde son annonce (taux d'écoute par annonce).
alter table public.messages add column if not exists annonce_id uuid references public.annonces(id) on delete set null;
create index if not exists idx_messages_annonce on public.messages (annonce_id) where annonce_id is not null;

-- Désabonnement : réponse « 0 ».
alter table public.guardians add column if not exists annonces_refusees_at timestamptz;

-- ---------- 2. Seuils réglables --------------------------------------
insert into public.parametres (cle, valeur) values
  ('annonces_familles_min', '20'),
  ('annonces_par_semaine', '2'),
  -- 'false' seulement pour une démonstration avec un seul compte de pilotage.
  ('annonces_validation_par_un_autre', 'true')
on conflict (cle) do nothing;

-- ---------- 3. Familles ciblées (calcul du serveur) -------------------
-- Une ligne par famille (numéro de téléphone), jamais deux fois le même numéro, sans les
-- numéros désabonnés. Le message est rattaché au plus jeune enfant de la famille.
create or replace function public.familles_cibles(p_zone_id int)
returns table(child_id uuid, guardian_id uuid, language text)
language sql stable set search_path = public, extensions as $$
  select distinct on (telephone_cle(g.phone)) c.id, g.id, coalesce(g.language, 'ewe')
    from children c
    join guardians g on g.child_id = c.id and g.is_primary
   where (p_zone_id is null or c.zone_id = p_zone_id)
     and telephone_cle(g.phone) is not null
     and not exists (select 1 from guardians x
                      where telephone_cle(x.phone) = telephone_cle(g.phone)
                        and x.annonces_refusees_at is not null)
   order by telephone_cle(g.phone), c.birth_date desc
$$;

do $$
begin
  revoke execute on function public.familles_cibles(int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.familles_cibles(int) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.familles_cibles(int) from authenticated;
  end if;
end $$;

-- ---------- 4. Sécurité (RLS) -----------------------------------------
-- Le journal des annonces ne contient aucune donnée d'enfant : le pilotage le lit. Personne
-- n'écrit directement (backend).
alter table public.annonces enable row level security;
revoke all on public.annonces from anon, authenticated;
grant select on public.annonces to authenticated;
drop policy if exists lecture_pilotage on public.annonces;
create policy lecture_pilotage on public.annonces for select to authenticated
  using (public.mon_role() in ('pilotage', 'admin'));

notify pgrst, 'reload schema';

-- ---------- 5. Vérification -------------------------------------------
-- select count(*) from familles_cibles(null);           -- familles joignables du district
-- select modele, statut, familles, cree_par_nom, valide_par_nom, valide_le from annonces order by cree_le desc;
-- Démo avec un seul compte de pilotage :
--   update parametres set valeur = 'false' where cle = 'annonces_validation_par_un_autre';
