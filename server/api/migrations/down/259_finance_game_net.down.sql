-- Undo of 259_finance_game_net.sql: the panel keeps the days it got; a later round would send them again as duplicates.
ALTER TABLE finance_sync DROP COLUMN IF EXISTS game_day, DROP COLUMN IF EXISTS game_error;
