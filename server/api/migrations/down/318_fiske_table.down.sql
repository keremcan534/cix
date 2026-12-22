-- Undo of 318_fiske_table.sql. The Fiske tables open now go (a free game: nothing else hangs on them).
DELETE FROM game_tables WHERE game = 'fiske';
ALTER TABLE game_tables DROP CONSTRAINT IF EXISTS game_tables_game_check;
ALTER TABLE game_tables ADD CONSTRAINT game_tables_game_check CHECK (game IN ('okey', 'pisti', 'batak', 'ludo'));
