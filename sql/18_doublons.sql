-- =====================================================================
-- 18_doublons.sql : un même enfant inscrit à la garderie et au centre de santé
-- À exécuter après 17. Rejouable. Sans danger pour la version en ligne : peut être
-- exécuté avant le déploiement.
--
-- Le même enfant est reconnu à son prénom, sa date de naissance et le téléphone de sa mère :
-- - les trois concordent : le dossier existant est complété (pas de second dossier) ;
-- - deux sur trois : doute. L'agent de santé tranche (même enfant : les dossiers sont réunis ;
--   enfants différents : on n'en parle plus). L'éducatrice ne voit jamais cet écran : si elle
--   inscrit un enfant dans le doute, un second dossier est créé et le doute part chez l'agent.
-- - Si les deux numéros de téléphone diffèrent, les deux sont gardés.
-- Toutes les décisions passent par le backend (apps/backend/app/doublons.py).
-- =====================================================================

set search_path = public, extensions;

-- ---------- 1. Comparer des prénoms et des numéros -------------------
-- « Kossi », « Kosi », « KOSSI » et « Kɔsi » donnent la même clé : minuscules, sans accent,
-- lettres éwé ramenées à l'alphabet latin, lettres doublées réduites.
create or replace function public.prenom_cle(p text) returns text
language sql immutable set search_path = public, extensions as $$
  select regexp_replace(
           regexp_replace(
             translate(lower(coalesce(p, '')),
                       'àâäáãåçéèêëíìîïñóòôöõúùûüýÿɖƒɛɔŋʋɣ',
                       'aaaaaaceeeeiiiinooooouuuuyydfeonvg'),
             '[^a-z]', '', 'g'),
           '(.)\1+', '\1', 'g')
$$;

-- Les 8 derniers chiffres : « +228 90 12 34 56 », « 22890123456 » et « 90123456 » concordent.
create or replace function public.telephone_cle(p text) returns text
language sql immutable set search_path = public, extensions as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 8), '')
$$;

-- ---------- 2. Doutes à trancher par l'agent ---------------------------
create table if not exists public.doublons_possibles (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references public.children(id) on delete cascade,   -- dossier récent
  candidat_id uuid not null references public.children(id) on delete cascade,   -- dossier existant
  raison      text not null check (raison in ('prenom_date', 'date_telephone', 'prenom_telephone')),
  center_id   int references public.health_centers(id),   -- centre dont l'agent tranche
  statut      text not null default 'a_verifier' check (statut in ('a_verifier', 'fusionne', 'different')),
  created_at  timestamptz not null default now(),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz
);
create unique index if not exists uq_doublons_paire on public.doublons_possibles
  (least(child_id, candidat_id), greatest(child_id, candidat_id));
create index if not exists idx_doublons_centre on public.doublons_possibles (center_id, statut);

-- Ancien dossier réuni dans un autre : sa carte QR et son historique mènent au dossier gardé.
create table if not exists public.enfants_fusionnes (
  ancien_id  uuid primary key,
  nouveau_id uuid not null references public.children(id) on delete cascade,
  qr_token   text,
  fusionne_le timestamptz not null default now(),
  fusionne_par uuid references public.profiles(id) on delete set null
);
create index if not exists idx_fusionnes_nouveau on public.enfants_fusionnes (nouveau_id);

-- Le backend seul lit et écrit ces tables (connexion serveur) ; l'agent voit les doutes par
-- le backend, qui ne renvoie que le strict nécessaire (prénom, date, lieu, numéro masqué).
alter table public.doublons_possibles enable row level security;
alter table public.enfants_fusionnes enable row level security;
revoke all on public.doublons_possibles, public.enfants_fusionnes from anon, authenticated;
-- L'ancien identifiant (carte QR déjà imprimée) mène au dossier gardé, pour qui voit ce dossier.
grant select (ancien_id, nouveau_id) on public.enfants_fusionnes to authenticated;
drop policy if exists lecture_par_role on public.enfants_fusionnes;
create policy lecture_par_role on public.enfants_fusionnes for select to authenticated
  using (exists (select 1 from public.children c where c.id = enfants_fusionnes.nouveau_id));

-- ---------- 3. Réunir deux dossiers -------------------------------------
-- Garde p_garder, y verse tout ce que p_retirer apporte, puis supprime p_retirer.
-- Vaccins faits, mesures, présences, dépistages, signalements et messages suivent ; les
-- alertes sont recalculées par run_rules. Un numéro de téléphone nouveau est ajouté comme
-- second responsable.
create or replace function public.fusionner_enfants(p_garder uuid, p_retirer uuid, p_par uuid default null)
returns void
language plpgsql set search_path = public, extensions as $$
declare
  r children%rowtype;
begin
  if not appel_serveur() then
    raise exception 'fusionner_enfants : réservé au backend' using errcode = '42501';
  end if;
  if p_garder = p_retirer then return; end if;
  select * into r from children where id = p_retirer for update;
  if not found then raise exception 'Dossier à réunir introuvable'; end if;
  perform 1 from children where id = p_garder for update;
  if not found then raise exception 'Dossier à garder introuvable'; end if;

  -- Identité et rattachements : ce qui manque au dossier gardé.
  update children g set
    center_id   = coalesce(g.center_id, r.center_id),
    daycare_id  = coalesce(g.daycare_id, r.daycare_id),
    zone_id     = coalesce(g.zone_id, r.zone_id),
    sex         = coalesce(g.sex, r.sex),
    distance_km = coalesce(g.distance_km, r.distance_km),
    has_birth_certificate  = g.has_birth_certificate or r.has_birth_certificate,
    birth_cert_resolved_at = coalesce(g.birth_cert_resolved_at, r.birth_cert_resolved_at)
  where g.id = p_garder;

  -- Responsables : un numéro que le dossier gardé n'a pas devient un second responsable.
  update guardians gr set child_id = p_garder, is_primary = false
   where gr.child_id = p_retirer
     and telephone_cle(gr.phone) is not null
     and not exists (select 1 from guardians x where x.child_id = p_garder
                      and telephone_cle(x.phone) = telephone_cle(gr.phone));

  -- Vaccins : une dose faite dans l'un est faite dans le dossier gardé.
  update appointments ga set status = 'done', done_at = ra.done_at, recorded_by = coalesce(ga.recorded_by, ra.recorded_by)
    from appointments ra
   where ra.child_id = p_retirer and ra.status = 'done'
     and ga.child_id = p_garder and ga.schedule_id = ra.schedule_id and ga.status <> 'done';

  -- Messages : rattachés au rendez-vous équivalent du dossier gardé ; un doublon exact est laissé.
  update messages m set child_id = p_garder,
         appointment_id = (select ga.id from appointments ga join appointments ra on ra.schedule_id = ga.schedule_id
                            where ra.id = m.appointment_id and ga.child_id = p_garder)
   where m.child_id = p_retirer
     and not exists (
       select 1 from messages x
        where x.child_id = p_garder and x.template_code = m.template_code and x.channel = m.channel
          and x.appointment_id is not distinct from (
            select ga.id from appointments ga join appointments ra on ra.schedule_id = ga.schedule_id
             where ra.id = m.appointment_id and ga.child_id = p_garder));

  -- Mesures, présences, dépistages : sans écraser ce que le dossier gardé a déjà le même jour.
  update weigh_ins w set child_id = p_garder
   where w.child_id = p_retirer
     and not exists (select 1 from weigh_ins x where x.child_id = p_garder and x.measured_at = w.measured_at);
  update attendances a set child_id = p_garder
   where a.child_id = p_retirer
     and not exists (select 1 from attendances x where x.child_id = p_garder and x.day = a.day);
  update screenings s set child_id = p_garder
   where s.child_id = p_retirer
     and not exists (select 1 from screenings x where x.child_id = p_garder and x.age_months = s.age_months);
  update daycare_incidents set child_id = p_garder where child_id = p_retirer;
  update child_protection_reports set child_id = p_garder where child_id = p_retirer;

  -- Alertes : recalculées pour le dossier gardé.
  delete from alerts where child_id = p_retirer;
  update doublons_possibles set statut = 'fusionne', decided_by = p_par, decided_at = now()
   where statut = 'a_verifier'
     and ((child_id = p_retirer and candidat_id = p_garder) or (child_id = p_garder and candidat_id = p_retirer));
  update doublons_possibles set child_id = p_garder where child_id = p_retirer and candidat_id <> p_garder
    and not exists (select 1 from doublons_possibles x where least(x.child_id, x.candidat_id) = least(p_garder, doublons_possibles.candidat_id)
                    and greatest(x.child_id, x.candidat_id) = greatest(p_garder, doublons_possibles.candidat_id));
  update doublons_possibles set candidat_id = p_garder where candidat_id = p_retirer and child_id <> p_garder
    and not exists (select 1 from doublons_possibles x where least(x.child_id, x.candidat_id) = least(p_garder, doublons_possibles.child_id)
                    and greatest(x.child_id, x.candidat_id) = greatest(p_garder, doublons_possibles.child_id));

  insert into enfants_fusionnes (ancien_id, nouveau_id, qr_token, fusionne_par)
  values (p_retirer, p_garder, r.qr_token, p_par)
  on conflict (ancien_id) do update set nouveau_id = excluded.nouveau_id;
  update enfants_fusionnes set nouveau_id = p_garder where nouveau_id = p_retirer;

  delete from children where id = p_retirer;
  perform run_rules(current_date, p_garder, false, 0);
end $$;

-- Réservée au serveur.
do $$
declare f text;
begin
  foreach f in array array['fusionner_enfants(uuid, uuid, uuid)'] loop
    execute format('revoke execute on function public.%s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function public.%s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke execute on function public.%s from authenticated', f);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ---------- 4. Vérification -------------------------------------------
-- select prenom_cle('Kɔssi'), telephone_cle('+228 90 12 34 56');   -- kosi | 90123456
-- select * from doublons_possibles where statut = 'a_verifier';
