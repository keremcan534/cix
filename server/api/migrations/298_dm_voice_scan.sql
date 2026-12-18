-- Sesli mesaj taraması (owners, 18 Dec 2026; dm-voice-scan.mjs): a direct message's voice recording is turned into
-- text (OpenAI speech-to-text) and read by the contact filter as a typed message is. When the service could not be
-- reached as it was sent, the message went through and waits here for a later scan: voice_scan_due is when the next
-- try is, voice_scan_tries how many failed. A scan that finds contact details takes the message back for both sides.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS voice_scan_due timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS voice_scan_tries smallint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS messages_voice_scan_due ON messages (voice_scan_due) WHERE voice_scan_due IS NOT NULL;
