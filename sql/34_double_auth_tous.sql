-- =====================================================================
-- 34_double_auth_tous.sql : double authentification pour les trois rôles
-- À exécuter après 30 (et après 26, 27, 28, 29). Rejouable.
--
-- Jusqu'ici, seuls les comptes de pilotage étaient soumis au QR code TOTP, et les trois
-- comptes de démonstration en étaient dispensés (profiles.sans_double_auth = true).
-- Ce script applique le même processus aux agents de santé et aux éducatrices, et donc
-- aussi aux comptes de démonstration existants.
--
-- Ce que chaque personne verra à sa prochaine connexion :
--   - un compte neuf : changement du mot de passe provisoire, puis QR code ;
--   - un compte existant : QR code directement (le mot de passe actuel est conservé) ;
--   - aux connexions suivantes : code à 6 chiffres de l'application d'authentification.
-- =====================================================================

set search_path = public, extensions;

-- Au cas où 30 n'aurait pas encore tourné sur cette base.
alter table public.profiles add column if not exists sans_double_auth boolean not null default false;

-- Les trois rôles sont soumis à la double authentification.
insert into public.parametres (cle, valeur)
values ('double_auth_roles', 'pilotage,agent,educatrice')
on conflict (cle) do update set valeur = excluded.valeur;

-- Plus aucune exemption, y compris pour les comptes de démonstration existants.
update public.profiles set sans_double_auth = false where sans_double_auth;

notify pgrst, 'reload schema';

-- ---------- Vérification -----------------------------------------------
-- Doit afficher « pilotage,agent,educatrice ».
-- select valeur from parametres where cle = 'double_auth_roles';
-- Doit afficher 0 ligne.
-- select email, role from profiles where sans_double_auth;
-- Les trois comptes de démo doivent être présents et actifs.
-- select email, role, active, must_change_password, sans_double_auth
--   from profiles
--  where lower(email) in ('agent@example.com', 'educatrice@example.com', 'pilotage@example.com');
