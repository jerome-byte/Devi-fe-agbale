-- =====================================================================
-- 39_mot_de_passe_oublie.sql : « Mot de passe oublié ? » sur la page de connexion (9 déc.).
-- À exécuter après 30_premier_acces_double_auth.sql. Rejouable.
--
-- La personne donne son adresse e-mail ; si un compte actif existe, le backend lui envoie un
-- code à 6 chiffres (valable 15 minutes). Avec ce code, elle choisit un nouveau mot de passe.
-- Le code n'est jamais gardé en clair : seulement son empreinte (HMAC). 5 essais par code au
-- plus ; un nouveau code annule les précédents ; 1 code par minute et 5 par heure au plus pour
-- un même compte. La double authentification reste demandée à la connexion suivante.
-- Seul le backend lit et écrit cette table (apps/backend/app/connexion.py).
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.reinitialisations_mdp (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  email       text not null,
  code_hash   text not null,
  expire_le   timestamptz not null,
  essais      int not null default 0,
  envoye_le   timestamptz not null default now(),
  utilise_le  timestamptz,               -- nouveau mot de passe enregistré, ou code annulé
  ip          text
);
create index if not exists idx_reinit_email on public.reinitialisations_mdp (lower(email), envoye_le desc);
create index if not exists idx_reinit_profil on public.reinitialisations_mdp (profile_id, envoye_le desc);

alter table public.reinitialisations_mdp enable row level security;
revoke all on public.reinitialisations_mdp from anon, authenticated;

notify pgrst, 'reload schema';

-- Contrôle : doit afficher reinitialisations_mdp, pas null.
--   select to_regclass('public.reinitialisations_mdp');
-- Dernières demandes (sans les codes) :
--   select email, envoye_le, expire_le, essais, utilise_le from reinitialisations_mdp order by envoye_le desc limit 20;
