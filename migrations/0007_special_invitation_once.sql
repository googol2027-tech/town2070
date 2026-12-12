-- Persist the first special-citizen invitation independently of deletable inbox messages.
INSERT INTO citizen_rights_audit(id,account_id,actor,action,previous_type,next_type,created_at)
SELECT lower(hex(randomblob(16))), recipient_account_id, 'system', 'special_invitation_sent', 'general', 'general', MIN(created_at)
FROM citizen_messages
WHERE message_kind='special_invitation'
GROUP BY recipient_account_id
ON CONFLICT DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS idx_citizen_special_invitation_once
ON citizen_rights_audit(account_id)
WHERE action='special_invitation_sent';
