-- Undo of 246_game_cents.sql: what waits below one coin is dropped with the columns.
ALTER TABLE game_wallet_tx DROP COLUMN IF EXISTS cent_leg;
ALTER TABLE game_wallet_tx DROP COLUMN IF EXISTS cents;
ALTER TABLE users DROP COLUMN IF EXISTS game_cents_base;
ALTER TABLE users DROP COLUMN IF EXISTS game_cents;
