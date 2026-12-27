-- Undo of 334_agency_mentions.sql: whom older lines named is lost, the lines stay. The API of before 334 must already run.
ALTER TABLE agency_messages DROP COLUMN IF EXISTS mentions;
DELETE FROM schema_migrations WHERE name = '334_agency_mentions.sql';
