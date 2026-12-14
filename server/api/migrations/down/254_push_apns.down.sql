-- Undo of 254_push_apns.sql: Apple tokens go; only Expo and Firebase tokens are kept.
DELETE FROM push_tokens WHERE kind = 'apns';
ALTER TABLE push_tokens DROP CONSTRAINT IF EXISTS push_tokens_kind_check;
ALTER TABLE push_tokens ADD CONSTRAINT push_tokens_kind_check CHECK (kind IN ('expo', 'fcm'));
