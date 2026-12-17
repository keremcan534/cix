-- 289_dm_voice: the voice messages' files stay in the storage; their rows read as the text they carry ("🎤 Sesli mesaj").
DROP INDEX IF EXISTS messages_voice_url;
ALTER TABLE report_messages DROP COLUMN IF EXISTS voice_ms;
ALTER TABLE report_messages DROP COLUMN IF EXISTS voice_url;
ALTER TABLE messages DROP COLUMN IF EXISTS voice_ms;
ALTER TABLE messages DROP COLUMN IF EXISTS voice_url;
