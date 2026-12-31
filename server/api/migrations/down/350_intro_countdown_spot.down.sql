-- Undo of 350_intro_countdown_spot.sql: every countdown is in the middle and big again.
ALTER TABLE intro_screens DROP CONSTRAINT IF EXISTS intro_countdown_spot;
ALTER TABLE intro_screens DROP COLUMN IF EXISTS countdown_x;
ALTER TABLE intro_screens DROP COLUMN IF EXISTS countdown_y;
ALTER TABLE intro_screens DROP COLUMN IF EXISTS countdown_size;
DELETE FROM schema_migrations WHERE name = '350_intro_countdown_spot.sql';
