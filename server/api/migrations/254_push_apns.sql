-- Apple push (push.mjs): an iPhone's own APNs device token, sent straight to Apple with the team's key. Until now
-- iPhones registered that token as 'fcm' and Firebase could never deliver to it.
ALTER TABLE push_tokens DROP CONSTRAINT IF EXISTS push_tokens_kind_check;
ALTER TABLE push_tokens ADD CONSTRAINT push_tokens_kind_check CHECK (kind IN ('expo', 'fcm', 'apns'));
-- The iPhone tokens stored as 'fcm' were APNs tokens (64 hex characters): sent to Apple from now on.
UPDATE push_tokens SET kind = 'apns' WHERE platform = 'ios' AND kind = 'fcm' AND token ~ '^[0-9a-fA-F]{64,200}$';
