-- Dinamik oda kapağı (Rütbe: RANK_DYNAMIC_ROOM_COVER; room-decor.mjs, rank-media.mjs, docs/RUTBE_MOTORU.md). The owner's
-- short animated WebP on the room's card, made by the server from their video or GIF. Its first frame (a JPEG) goes
-- into cover_url as an ordinary cover, so older apps and everyone while the right is off see a still cover.
-- cover_anim_until: shown while ahead; the server keeps it at the end of the owner's Rütbe while the right applies
-- (within its quota of rooms), NULL while it doesn't. cover_anim_src: the upload it was made from (a retry of the same
-- request answers as done). cover_anim_at: when it was put up (the newest are kept first within a smaller quota).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS cover_anim_url text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS cover_anim_until timestamptz;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS cover_anim_src text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS cover_anim_at timestamptz;
-- The few rooms that have one: the sweep's list and the storage's "still in use?" look-up.
CREATE INDEX IF NOT EXISTS rooms_cover_anim ON rooms (cover_anim_url) WHERE cover_anim_url IS NOT NULL;
