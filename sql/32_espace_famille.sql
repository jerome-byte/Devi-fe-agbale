-- =====================================================================
-- 32_espace_famille.sql : espace famille ouvert par un lien WhatsApp
-- À exécuter après 31. Rejouable.
--
-- La famille reçoit sur WhatsApp un lien personnel vers le carnet de son enfant : prénom,
-- vaccins faits et à venir, courbes de croissance. Rien d'autre (ni numéro, ni alertes, ni
-- dépistages, ni messages).
-- - le lien est secret (192 bits aléatoires) ; la base n'en garde que l'empreinte SHA-256 ;
-- - il expire (LIEN_FAMILLE_JOURS du backend, 30 jours) ; un nouveau lien remplace l'ancien ;
-- - il part quand l'agent le demande dans le carnet, ou quand la famille écrit « carnet » au
--   numéro WhatsApp du projet ;
-- - seule la route du backend le lit : aucune lecture par l'application.
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.liens_famille (
  empreinte   text primary key,          -- sha256 hexadécimal du jeton ; le jeton n'est jamais stocké
  child_id    uuid not null references public.children(id) on delete cascade,
  guardian_id uuid references public.guardians(id) on delete set null,
  cree_par    uuid references public.profiles(id) on delete set null,  -- null : demandé par la famille
  cree_le     timestamptz not null default now(),
  expire_le   timestamptz not null,
  revoque_le  timestamptz,
  ouvert_le   timestamptz,               -- dernière ouverture
  ouvertures  int not null default 0
);
create index if not exists idx_liens_famille_enfant on public.liens_famille (child_id) where revoque_le is null;

alter table public.liens_famille enable row level security;
revoke all on public.liens_famille from anon, authenticated;

notify pgrst, 'reload schema';

-- Vérification :
-- select child_id, cree_le, expire_le, revoque_le, ouvertures from liens_famille order by cree_le desc limit 20;
