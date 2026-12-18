-- Undo of 298_dm_voice_scan.sql: messages waiting for a later scan are no longer scanned.
DROP INDEX IF EXISTS messages_voice_scan_due;
ALTER TABLE messages DROP COLUMN IF EXISTS voice_scan_tries;
ALTER TABLE messages DROP COLUMN IF EXISTS voice_scan_due;
