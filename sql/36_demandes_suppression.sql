-- =====================================================================
-- 36_demandes_suppression.sql : demandes de suppression des données
-- Indépendant des autres scripts. Rejouable.
--
-- La page publique /suppression-donnees (exigée par Meta pour l'app WhatsApp)
-- enregistre ici les demandes. Le visiteur n'est pas connecté : il passe par
-- demander_suppression(), seule porte ouverte au rôle anon. Il ne peut ni lire
-- ni modifier la table.
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.demandes_suppression (
  id          uuid primary key default gen_random_uuid(),
  telephone   text,
  email       text,
  message     text,
  created_at  timestamptz not null default now(),
  traitee_at  timestamptz,
  constraint demandes_suppression_contact check (telephone is not null or email is not null)
);

alter table public.demandes_suppression enable row level security;
revoke all on public.demandes_suppression from anon, authenticated, public;

create or replace function public.demander_suppression(p_telephone text, p_email text, p_message text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_telephone text := nullif(btrim(p_telephone), '');
  v_email     text := nullif(lower(btrim(p_email)), '');
begin
  if v_telephone is null and v_email is null then
    raise exception 'Indiquez un numéro de téléphone ou une adresse e-mail.';
  end if;
  if length(coalesce(v_telephone, '')) > 30 or length(coalesce(v_email, '')) > 200 or length(coalesce(p_message, '')) > 2000 then
    raise exception 'Demande trop longue.';
  end if;
  -- Formulaire public : on limite le volume pour éviter qu'un robot remplisse la table.
  if (select count(*) from demandes_suppression where created_at > now() - interval '1 hour') >= 50 then
    raise exception 'Trop de demandes en ce moment, réessayez plus tard.';
  end if;
  insert into demandes_suppression (telephone, email, message)
  values (v_telephone, v_email, nullif(btrim(p_message), ''));
end;
$$;

revoke execute on function public.demander_suppression(text, text, text) from public;
grant execute on function public.demander_suppression(text, text, text) to anon, authenticated;
