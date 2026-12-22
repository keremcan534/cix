-- Fiske at the room's game table (tables/fiske.mjs, owners 22 Dec 2026): one more free game. Nothing else changes.
ALTER TABLE game_tables DROP CONSTRAINT IF EXISTS game_tables_game_check;
ALTER TABLE game_tables ADD CONSTRAINT game_tables_game_check CHECK (game IN ('okey', 'pisti', 'batak', 'ludo', 'fiske'));
