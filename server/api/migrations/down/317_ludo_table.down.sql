-- Undo of 317_ludo_table.sql. The Ludo tables open now go (a free game: nothing else hangs on them).
DELETE FROM game_tables WHERE game = 'ludo';
ALTER TABLE game_tables DROP CONSTRAINT IF EXISTS game_tables_game_check;
ALTER TABLE game_tables ADD CONSTRAINT game_tables_game_check CHECK (game IN ('okey', 'pisti', 'batak'));
