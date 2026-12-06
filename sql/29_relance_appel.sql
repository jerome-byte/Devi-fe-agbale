-- =====================================================================
-- 29_relance_appel.sql : relance par appel WhatsApp d'un vocal non écouté
-- À exécuter après 28_retours_familles.sql. Rejouable.
--
-- WhatsApp n'autorise un appel du projet que si la famille l'a accepté
-- (demande envoyée dans la fenêtre de 24 h, valable 7 jours ou sans limite).
-- =====================================================================

set search_path = public, extensions;

alter table whatsapp_contacts add column if not exists call_permission text
  check (call_permission in ('temporary', 'permanent', 'rejected'));
alter table whatsapp_contacts add column if not exists call_permission_expires_at timestamptz;
alter table whatsapp_contacts add column if not exists call_permission_requested_at timestamptz;
alter table whatsapp_contacts add column if not exists last_call_at timestamptz;

-- Un vocal n'est relancé qu'une fois : called_at est rempli même si l'appel échoue.
alter table messages add column if not exists call_id text;
alter table messages add column if not exists called_at timestamptz;
alter table messages add column if not exists call_status text
  check (call_status in ('initiated', 'ringing', 'accepted', 'rejected', 'unanswered', 'completed', 'failed'));
alter table messages add column if not exists call_duration_s int;
alter table messages add column if not exists call_error text;

create index if not exists idx_messages_appel on messages (call_id) where call_id is not null;
create index if not exists idx_messages_a_relancer on messages (sent_at)
  where status in ('sent', 'delivered') and called_at is null;
