-- =====================================================================
-- 28_retours_familles.sql : retours des familles par boutons
-- À exécuter après 27_fenetre_whatsapp.sql. Rejouable.
--
-- Après chaque vocal d'information, la famille peut toucher « J'ai compris »,
-- « J'ai une question » ou « J'ai besoin d'aide ». Une question ou une demande
-- d'aide crée une demande pour l'agent du centre de l'enfant.
-- =====================================================================

set search_path = public, extensions;

-- Le vocal garde son identifiant dans wa_message_id (accusés « lu » / « écouté »).
-- Le message à boutons qui le suit a le sien : c'est lui que cite la réponse.
alter table messages add column if not exists buttons_wa_id text;
alter table messages add column if not exists feedback text
  check (feedback in ('compris', 'question', 'aide'));
alter table messages add column if not exists feedback_at timestamptz;

create index if not exists idx_messages_boutons on messages (buttons_wa_id)
  where buttons_wa_id is not null;

-- Demandes des familles, à traiter par l'agent du centre de l'enfant (children.center_id).
create table if not exists family_requests (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references children(id) on delete cascade,
  guardian_id uuid references guardians(id) on delete set null,
  message_id  uuid references messages(id) on delete cascade,
  kind        text not null check (kind in ('question', 'aide')),
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  handled_by  text,
  unique (message_id, kind)
);

create index if not exists idx_family_requests_ouvertes on family_requests (child_id)
  where handled_at is null;

-- Supprimer les messages d'un enfant (demo_reset_envoi, 06b) supprime aussi ses demandes.
alter table family_requests drop constraint if exists family_requests_message_id_fkey;
alter table family_requests add constraint family_requests_message_id_fkey
  foreign key (message_id) references messages(id) on delete cascade;

-- Lecture : l'agent du centre de l'enfant seulement. Ni l'éducatrice ni le pilotage.
-- Écriture : le backend (webhook, route /app/demandes/{id}/traitee).
alter table family_requests enable row level security;
revoke all on family_requests from anon, authenticated;
grant select on family_requests to authenticated;

drop policy if exists lecture_par_role on family_requests;
create policy lecture_par_role on family_requests for select to authenticated
  using (
    public.mon_role() = 'agent'
    and exists (select 1 from public.children c
                 where c.id = family_requests.child_id and c.center_id = public.mon_centre())
  );

-- Journal des actions (16_journal_actions.sql) : « demande » quand l'agent la traite.
alter table journal_actions drop constraint if exists journal_actions_action_check;
alter table journal_actions add constraint journal_actions_action_check check (action in (
  'inscription', 'consultation', 'vaccination', 'pesee', 'acte_naissance',
  'presence', 'depistage', 'orientation', 'specialiste', 'signalement',
  'signalement_suite', 'protection', 'fusion', 'demo', 'annonce', 'alerte', 'demande'));
