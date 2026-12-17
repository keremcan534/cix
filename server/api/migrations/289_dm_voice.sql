-- Sesli mesaj in direct messages (owners, 17 Dec 2026: "Mesajlaşma bölümünde sesli mesaj gönderilebilsin"). The
-- phone's AAC recording (media.mjs kind 'dmvoice', dmvoice/<sender>/…) and its length in ms, read from the file itself
-- (voice-intro.mjs voiceCheck). A reported voice message's copy keeps them too, so staff can listen to it (admin.mjs).
ALTER TABLE messages ADD COLUMN IF NOT EXISTS voice_url text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS voice_ms integer;
ALTER TABLE report_messages ADD COLUMN IF NOT EXISTS voice_url text;
ALTER TABLE report_messages ADD COLUMN IF NOT EXISTS voice_ms integer;
-- The file route asks whether a voice file was taken back (messages.mjs mediaTakenBack).
CREATE INDEX IF NOT EXISTS messages_voice_url ON messages (voice_url) WHERE voice_url IS NOT NULL;
