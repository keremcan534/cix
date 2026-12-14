-- Geri alınan fotoğraf (owners, 14 Dec 2026): a chat photo's file is sent (GET /api/media/f/dm/…) only while a message
-- that is not taken back holds it (messages.mjs photoTakenBack), so each such request looks its message up by address.
CREATE INDEX IF NOT EXISTS messages_image_url ON messages (image_url) WHERE image_url IS NOT NULL;
