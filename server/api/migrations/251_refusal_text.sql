-- Sahipler, 13 Dec 2026: "cezaya sebep olan satırları da görelim". The contact filter now keeps the refused text
-- itself (at most 500 characters, core.mjs countRefusal) and, for a room's chat, which room (its owner's ID is what
-- staff see). When refusals start the automatic mute (sanctions.mjs contactStrike) they are copied onto that mute as
-- its evidence, one line each: when, where, which kind, the text. Rows made before this keep no text.
-- Kept as long as the row (180 days, core.mjs REFUSAL_DAYS); DELETE /api/me removes them with the rest. No foreign key
-- on room_id, like user_id (017): the count is written on its own connection.
ALTER TABLE contact_refusals ADD COLUMN IF NOT EXISTS excerpt text CHECK (char_length(excerpt) BETWEEN 1 AND 500);
ALTER TABLE contact_refusals ADD COLUMN IF NOT EXISTS room_id uuid;
