-- Undo of 324_wind.sql: the wheel's book goes. First every turn must be settled (no row of wind_spins with settled = false).
-- What people won stays in their Çantam: its rows are named as an event's prize and as a rocket's gift. The provider and its
-- game are closed, not deleted: game_wallet_tx and game_sessions point at them.
DROP TABLE IF EXISTS wind_prizes;
DROP TABLE IF EXISTS wind_spins;
DROP TABLE IF EXISTS wind_funds;
UPDATE backpack_moves SET source = 'rocket' WHERE source = 'wind';
ALTER TABLE backpack_moves DROP CONSTRAINT IF EXISTS backpack_moves_source_check;
ALTER TABLE backpack_moves ADD CONSTRAINT backpack_moves_source_check CHECK (source IN ('call_task', 'send', 'rocket'));
ALTER TABLE entitlements DISABLE TRIGGER entitlements_guard;
UPDATE entitlements SET source = 'event' WHERE source = 'wind';
UPDATE entitlements SET revoked_why = 'destek' WHERE revoked_why = 'hediye edildi';
ALTER TABLE entitlements ENABLE TRIGGER entitlements_guard;
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('buy', 'bridge', 'migrate', 'admin', 'event', 'task', 'level', 'rocket', 'role', 'gift'));
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_revoked_why_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_revoked_why_check CHECK (revoked_why IN ('iade', 'hesap silindi', 'destek', 'kaldırıldı', 'rol bitti'));
UPDATE provider_games SET status = 'off' WHERE id = 'ruzgar';
UPDATE game_providers SET status = 'off' WHERE id = 'ruzgar';
