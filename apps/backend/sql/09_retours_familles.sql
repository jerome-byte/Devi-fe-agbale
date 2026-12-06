-- =====================================================================
-- 09_retours_familles.sql : retours des familles par boutons
-- À exécuter après 08_fenetre_whatsapp.sql. Idempotent.
--
-- Après chaque vocal d'information, la famille peut toucher « J'ai compris »,
-- « J'ai une question » ou « J'ai besoin d'aide ». Une question ou une demande
-- d'aide crée une demande pour l'agent du centre de l'enfant.
-- =====================================================================

-- Le vocal garde son identifiant dans wa_message_id (accusés « lu » / « écouté »).
-- Le message à boutons qui le suit a le sien : c'est lui que cite la réponse.
alter table messages add column if not exists buttons_wa_id text;
alter table messages add column if not exists feedback text
  check (feedback in ('compris', 'question', 'aide'));
alter table messages add column if not exists feedback_at timestamptz;

create index if not exists idx_messages_boutons on messages (buttons_wa_id)
  where buttons_wa_id is not null;

-- Demandes des familles, à traiter par l'agent du centre de l'enfant (children.center_id).
-- Jamais lues par le pilotage : la règle d'accès par rôle est à poser avec les comptes (RLS).
create table if not exists family_requests (
  id          uuid primary key default gen_random_uuid(),
  child_id    uuid not null references children(id) on delete cascade,
  guardian_id uuid references guardians(id) on delete set null,
  message_id  uuid references messages(id) on delete set null,
  kind        text not null check (kind in ('question', 'aide')),
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  handled_by  text,
  unique (message_id, kind)
);

create index if not exists idx_family_requests_ouvertes on family_requests (child_id)
  where handled_at is null;

-- Remise à zéro de la démo (06_demo_envoi.sql) : les demandes partent avec les messages.
create or replace function demo_reset_envoi(p_child_id uuid) returns void
language sql as $$
  delete from family_requests where child_id = p_child_id;
  delete from messages where child_id = p_child_id;
  delete from alerts   where child_id = p_child_id;
  update appointments set status = 'planned', done_at = null where child_id = p_child_id;
$$;
