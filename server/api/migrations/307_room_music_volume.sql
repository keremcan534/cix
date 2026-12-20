-- Odadaki müziğin sesi (owners, 20 Dec 2026: whoever runs the music turns it down for the whole room to talk over it;
-- music.mjs, action volume): percent, 100 as before. Each phone multiplies its own volume by it.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS music_volume smallint NOT NULL DEFAULT 100 CHECK (music_volume BETWEEN 0 AND 100);
