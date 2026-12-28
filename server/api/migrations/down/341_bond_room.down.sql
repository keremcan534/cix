-- Undo of 341_bond_room.sql: a waiting request forgets its room, so its gift counts in none. The API of before 341 must already run.
ALTER TABLE bonds DROP COLUMN IF EXISTS room;
DELETE FROM schema_migrations WHERE name = '341_bond_room.sql';
