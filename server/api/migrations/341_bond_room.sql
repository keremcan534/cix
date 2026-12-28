-- Bağ isteği odadan (owners, 29 Dec 2026): the server room a paid bond request was sent from. Accepted, its coins count
-- in that room as a gift sent there does (level, PK, rocket, boards; bonds.mjs, room-gift.mjs). NULL: sent from a profile, or before
-- this migration. Not a foreign key: the accept reads whether the room is still open.
ALTER TABLE bonds ADD COLUMN IF NOT EXISTS room uuid;
