-- Undo of 334_passing_songs.sql. The passing copies leave the rooms' lists and the table first (their files under
-- music/<owner>/ stay in the storage: delete them there). The API of before 334 must already run.
UPDATE rooms SET music_current = NULL, music_started_at = NULL, music_paused_at = NULL
 WHERE music_current IN (SELECT q.id FROM room_music_queue q JOIN music_tracks t ON t.id = q.track_id WHERE t.passing_at IS NOT NULL);
DELETE FROM room_music_queue WHERE track_id IN (SELECT id FROM music_tracks WHERE passing_at IS NOT NULL);
DELETE FROM music_tracks WHERE passing_at IS NOT NULL;
DROP INDEX IF EXISTS music_tracks_passing;
ALTER TABLE music_tracks DROP COLUMN IF EXISTS arrived;
ALTER TABLE music_tracks DROP COLUMN IF EXISTS passing_at;
