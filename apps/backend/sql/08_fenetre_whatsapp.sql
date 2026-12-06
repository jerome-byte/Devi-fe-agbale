-- =====================================================================
-- 08_fenetre_whatsapp.sql : fenêtre de 24 h de WhatsApp
-- À exécuter après 05_whatsapp.sql. Idempotent.
--
-- WhatsApp n'accepte un vocal que si la famille a écrit au numéro du projet
-- dans les 24 h. Sinon le backend envoie d'abord le modèle texte approuvé
-- (WHATSAPP_MODELE_INVITATION) ; le vocal part dès que la famille répond.
-- =====================================================================

-- État de la conversation par numéro (chiffres seuls, comme dans DESTINATAIRES_AUTORISES).
create table if not exists whatsapp_contacts (
  phone                 text primary key,
  last_inbound_at       timestamptz,  -- dernier message reçu de ce numéro : ouvre la fenêtre
  last_invitation_at    timestamptz,  -- dernier modèle d'invitation envoyé
  last_invitation_wa_id text
);

-- Message en attente de la fenêtre : il reste « scheduled » jusqu'à la réponse de la famille.
alter table messages add column if not exists invited_at timestamptz;
alter table messages add column if not exists invitation_wa_id text;

create index if not exists idx_messages_invitation on messages (invitation_wa_id)
  where invitation_wa_id is not null;
