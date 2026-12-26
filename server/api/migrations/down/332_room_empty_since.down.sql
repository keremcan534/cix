-- Undo of 332_room_empty_since.sql: an empty room closes only by its staff's rule again. The API of before 332 must already run.
ALTER TABLE rooms DROP COLUMN IF EXISTS empty_since;
