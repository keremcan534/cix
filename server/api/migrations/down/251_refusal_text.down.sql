-- Undo of 251_refusal_text.sql: the refused texts and rooms go (evidence already copied onto mutes stays).
ALTER TABLE contact_refusals DROP COLUMN IF EXISTS excerpt;
ALTER TABLE contact_refusals DROP COLUMN IF EXISTS room_id;
