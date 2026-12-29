-- Undo of 342_moment_event.sql: shared events leave Anlar (without their event they would be empty posts); their likes
-- and comments go with them. The API of before 342 must already run.
DELETE FROM moments WHERE event_id IS NOT NULL;
DROP INDEX IF EXISTS moments_one_event;
ALTER TABLE moments DROP COLUMN IF EXISTS event_id;
DELETE FROM schema_migrations WHERE name = '342_moment_event.sql';
