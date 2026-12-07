-- =====================================================================
-- 35_code_email_2fa.sql : deuxième facteur par e-mail (code à 6 chiffres)
-- À exécuter après 30 et 34 (et après 26, 27, 28, 29). Rejouable.
--
-- En plus du QR code TOTP, une personne peut recevoir un code à 6 chiffres sur
-- l'adresse e-mail de son profil. Le code est vérifié par le backend ; la base
-- retient que la SESSION Supabase (claim « session_id ») a passé ce contrôle.
--
-- Pourquoi une table de sessions : le niveau AAL2 de Supabase ne sait pas
-- représenter un code e-mail. On garde donc une ligne par session vérifiée,
-- et session_autorisee() accepte soit AAL2 (TOTP), soit cette vérification.
--
-- Le code lui-même n'est jamais stocké en clair : le backend ne garde qu'un
-- HMAC, avec une durée de 10 minutes et 5 tentatives au maximum.
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.sessions_2fa (
  session_id              text primary key,
  profile_id              uuid not null references public.profiles(id) on delete cascade,
  email_code_hash         text,
  email_code_expires_at   timestamptz,
  email_code_attempts     int not null default 0,
  email_code_sent_at      timestamptz,
  email_verified_at       timestamptz,
  email_verified_until    timestamptz,
  created_at              timestamptz not null default now()
);

create index if not exists idx_sessions_2fa_profil on public.sessions_2fa (profile_id);

-- Table technique : le backend (service role) écrit, les autres ne lisent rien.
alter table public.sessions_2fa enable row level security;
revoke all on public.sessions_2fa from anon, authenticated, public;

-- La session est autorisée si :
-- - le mot de passe provisoire a été changé ;
-- - et (2FA non exigée, OU TOTP déjà validé aal2, OU code e-mail validé pour cette session).
create or replace function public.session_autorisee() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not p.must_change_password from profiles p where p.id = auth.uid()), false)
     and (
       not public.double_auth_requise()
       or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
       or exists (
         select 1 from public.sessions_2fa s
          where s.session_id = auth.jwt() ->> 'session_id'
            and s.profile_id = auth.uid()
            and s.email_verified_until > now()
       )
     )
$$;

-- Même droits que le script 30 : la fonction est appelée par les règles RLS.
revoke execute on function public.session_autorisee() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.session_autorisee() from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.session_autorisee() to authenticated;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- La table existe et est vide :
-- select count(*) from public.sessions_2fa;
-- Le claim session_id est présent dans le jeton (à vérifier dans l'application) :
--   auth.jwt() ->> 'session_id'
