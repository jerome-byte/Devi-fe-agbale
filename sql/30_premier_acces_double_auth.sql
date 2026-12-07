-- =====================================================================
-- 30_premier_acces_double_auth.sql : premier accès et double authentification
-- À exécuter après 29 (et après 06, 07, 16, 26). Rejouable.
-- Si l'on rejoue 06 ou 07 plus tard, rejouer ce script ensuite : il redéfinit
-- mon_role(), mon_centre() et ma_garderie().
-- Si l'option « code par e-mail » est utilisée, rejouer 35 après ce script : il redéfinit
-- session_autorisee() pour accepter une session vérifiée par e-mail.
--
-- Premier accès :
-- - le pilotage crée le compte avec un mot de passe provisoire, valable 72 h, envoyé par
--   e-mail (apps/backend/app/courriel.py) ;
-- - tant que la personne n'a pas choisi son propre mot de passe, la base ne lui montre rien
--   (sauf son profil) et le relais de l'application refuse ses actions.
--
-- Double authentification (TOTP de Supabase Auth, application d'authentification) :
-- - obligatoire pour les trois rôles : pilotage, agent de santé et éducatrice ;
-- - la base vérifie que la session l'a passée (jeton de niveau aal2) avant de montrer quoi
--   que ce soit ;
-- - les comptes de démonstration suivent le même processus : ils ne sont plus exemptés
--   (profiles.sans_double_auth reste false ; la colonne existe pour un dépannage explicite).
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Profil ----------------------------------------------------
alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.profiles add column if not exists temp_password_expires_at timestamptz;
alter table public.profiles add column if not exists password_changed_at timestamptz;
alter table public.profiles add column if not exists invitation_sent_at timestamptz;
alter table public.profiles add column if not exists sans_double_auth boolean not null default false;

-- Plus aucune exemption : même les comptes de démonstration passent par le QR code.
update public.profiles set sans_double_auth = false where sans_double_auth;

insert into public.parametres (cle, valeur) values ('double_auth_roles', 'pilotage,agent,educatrice')
on conflict (cle) do update set valeur = excluded.valeur;

-- ---------- 2. État de la session ----------------------------------------
create or replace function public.double_auth_requise() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select not p.sans_double_auth
           and p.role in (select trim(r) from unnest(string_to_array(
                 coalesce((select valeur from parametres where cle = 'double_auth_roles'), ''), ',')) r)
      from profiles p where p.id = auth.uid()
  ), false)
$$;

-- Mot de passe définitif choisi, et double authentification passée si elle est exigée.
create or replace function public.session_autorisee() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not must_change_password from profiles where id = auth.uid()), false)
     and (not public.double_auth_requise() or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2')
$$;

-- Ce que l'application et son relais lisent à la connexion et à chaque action.
create or replace function public.etat_session() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'role', p.role,
    'actif', coalesce(p.active, true),
    'doit_changer_mot_de_passe', p.must_change_password,
    'double_auth_requise', public.double_auth_requise(),
    'niveau', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'autorisee', coalesce(p.active, true) and public.session_autorisee())
  from profiles p where p.id = auth.uid()
$$;

-- ---------- 3. Rien n'est lisible avant ces deux étapes --------------------
-- Toutes les règles de lecture passent par ces trois fonctions (06, 07, 10, 17, 19, 28...).
create or replace function public.mon_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active and public.session_autorisee()
$$;

create or replace function public.mon_centre() returns int
language sql stable security definer set search_path = public as $$
  select center_id from profiles where id = auth.uid() and active and public.session_autorisee()
$$;

create or replace function public.ma_garderie() returns int
language sql stable security definer set search_path = public as $$
  select daycare_id from profiles where id = auth.uid() and active and public.session_autorisee()
$$;

revoke execute on function public.double_auth_requise(), public.session_autorisee(), public.etat_session() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.double_auth_requise(), public.session_autorisee(), public.etat_session() from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.double_auth_requise(), public.session_autorisee(), public.etat_session(),
                              public.mon_role(), public.mon_centre(), public.ma_garderie() to authenticated;
  end if;
end $$;

-- ---------- 4. Journal des actions : nouvelles actions ---------------------
alter table public.journal_actions drop constraint if exists journal_actions_action_check;
alter table public.journal_actions add constraint journal_actions_action_check check (action in (
  'inscription', 'consultation', 'vaccination', 'pesee', 'acte_naissance',
  'presence', 'depistage', 'orientation', 'specialiste', 'signalement',
  'signalement_suite', 'protection', 'fusion', 'demo', 'annonce', 'alerte', 'demande',
  'mot_de_passe', 'acces_hors_centre', 'transfert', 'reimpression', 'lien_famille', 'recapitulatif'));

notify pgrst, 'reload schema';

-- ---------- 5. Réglages ----------------------------------------------------
-- Par défaut, les trois rôles sont soumis à la double authentification
-- (parametres.double_auth_roles = 'pilotage,agent,educatrice').
-- Dépannage exceptionnel : retirer un rôle de la liste, ou dispenser un compte :
--   update parametres set valeur = 'pilotage,agent,educatrice' where cle = 'double_auth_roles';
--   update profiles set sans_double_auth = true where lower(email) = '...';
