-- =====================================================================
-- 31_acces_hors_centre.sql : enfant reçu dans un autre centre de santé
-- À exécuter après 30. Rejouable. Si l'on rejoue 06 plus tard, rejouer ce script ensuite :
-- il redéfinit la règle de lecture des enfants.
--
-- Une mère se présente dans un centre qui ne suit pas son enfant (déménagement, visite chez
-- la famille, centre plus proche ce jour-là) :
-- - l'agent scanne la carte ; le backend lui ouvre le carnet pour la journée
--   (parametres.acces_hors_centre_h), et l'écrit au journal du centre d'origine ;
-- - pendant ce temps, l'agent lit le carnet et peut vacciner, peser, noter un acte ;
-- - si la famille s'installe, l'agent transfère le suivi dans son centre : le centre d'origine
--   ne voit plus l'enfant, et les deux centres gardent la trace du transfert dans leur journal.
-- Les tables liées à l'enfant (tuteurs, vaccins, pesées, messages, dépistages) suivent : leurs
-- règles de lecture passent par celle des enfants.
-- =====================================================================

set search_path = public, extensions;

create table if not exists public.acces_hors_centre (
  id         uuid primary key default gen_random_uuid(),
  child_id   uuid not null references public.children(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  center_id  int references public.health_centers(id),   -- centre de l'agent qui reçoit l'enfant
  motif      text not null default 'consultation'
             check (motif in ('vaccination', 'pesee', 'consultation', 'autre')),
  ouvert_le  timestamptz not null default now(),
  expire_le  timestamptz not null
);
create index if not exists idx_acces_hors_centre on public.acces_hors_centre (profile_id, child_id, expire_le);

insert into public.parametres (cle, valeur) values ('acces_hors_centre_h', '12')
on conflict (cle) do nothing;

-- Chacun ne lit que ses propres accès ; seul le backend écrit.
alter table public.acces_hors_centre enable row level security;
revoke all on public.acces_hors_centre from anon, authenticated;
grant select on public.acces_hors_centre to authenticated;
drop policy if exists lecture_les_miens on public.acces_hors_centre;
create policy lecture_les_miens on public.acces_hors_centre for select to authenticated
  using (profile_id = auth.uid() and public.mon_role() = 'agent');

-- Enfants : règle de 06, plus l'accès ouvert à un agent d'un autre centre.
drop policy if exists lecture_par_role on public.children;
create policy lecture_par_role on public.children for select to authenticated
  using (
    (public.mon_role() = 'agent' and center_id = public.mon_centre())
    or (public.mon_role() = 'educatrice' and daycare_id = public.ma_garderie())
    or (public.mon_role() = 'agent' and exists (
          select 1 from public.acces_hors_centre a
           where a.child_id = children.id and a.profile_id = auth.uid() and a.expire_le > now()))
  );

notify pgrst, 'reload schema';

-- Vérification :
-- select a.ouvert_le, a.expire_le, a.motif, p.full_name, c.first_name
--   from acces_hors_centre a join profiles p on p.id = a.profile_id join children c on c.id = a.child_id
--  order by a.ouvert_le desc limit 20;
