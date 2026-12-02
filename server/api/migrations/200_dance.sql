-- Dans Pisti (dance.mjs, docs/DANS_PISTI.md).
--
-- 1. Ready-made music: rows of music_tracks with no owner. Nobody's library holds them; a room plays one when its
--    owner, an admin or a DJ opens the floor with it. `ready` names the ones the server brings itself (dance.mjs READY;
--    null: one the team added), `bpm` its tempo, `beat_ms` where its first beat is, `enabled` whether it can be picked.
--    A track with no owner always has a tempo: the dancers follow it.
ALTER TABLE music_tracks ALTER COLUMN owner DROP NOT NULL;
ALTER TABLE music_tracks ADD COLUMN ready text UNIQUE CHECK (char_length(ready) <= 40);
ALTER TABLE music_tracks ADD COLUMN bpm numeric(5, 2) CHECK (bpm BETWEEN 90 AND 180);
ALTER TABLE music_tracks ADD COLUMN beat_ms int NOT NULL DEFAULT 0 CHECK (beat_ms BETWEEN 0 AND 60000);
ALTER TABLE music_tracks ADD COLUMN enabled boolean NOT NULL DEFAULT true;
ALTER TABLE music_tracks ADD CONSTRAINT music_tracks_ready_bpm CHECK (owner IS NOT NULL OR bpm IS NOT NULL);
CREATE INDEX music_tracks_no_owner ON music_tracks (id) WHERE owner IS NULL;

-- 2. A room's floor: the gift coins that came while ready-made music played, and when the last one did (the level
--    falls as time passes with no gift: dance-rules.mjs settleDance works it out from these two).
CREATE TABLE room_dance (
  room_id uuid PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
  coins   bigint NOT NULL DEFAULT 0 CHECK (coins >= 0),
  last_at timestamptz NOT NULL DEFAULT now()
);
