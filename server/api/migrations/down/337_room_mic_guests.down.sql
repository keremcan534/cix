-- Undo of 337_room_mic_guests.sql: people staff took up on a members-only mic can't speak there again. The API of before
-- 337 must already run.
DROP TABLE IF EXISTS room_mic_guests;
DELETE FROM schema_migrations WHERE name = '337_room_mic_guests.sql';
