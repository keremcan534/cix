-- Undo of 313_orbit.sql: the game's book goes. The provider and its game are closed, not deleted: game_wallet_tx and
-- game_sessions point at them.
DROP TABLE IF EXISTS orbit_fuel;
DROP TABLE IF EXISTS orbit_rounds;
UPDATE provider_games SET status = 'off' WHERE id = 'yorunge';
UPDATE game_providers SET status = 'off' WHERE id = 'yorunge';
