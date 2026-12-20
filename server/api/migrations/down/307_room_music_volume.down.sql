-- 307_room_music_volume: every room's music plays at its full volume again.
ALTER TABLE rooms DROP COLUMN IF EXISTS music_volume;
