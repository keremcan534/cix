-- Undo of 345_wind_free.sql: the notes of the free turns go (their coins stay in the ledger, their prizes in Çantam).
DELETE FROM wind_spins WHERE free_day IS NOT NULL;
DROP INDEX IF EXISTS wind_spins_free;
ALTER TABLE wind_spins DROP CONSTRAINT IF EXISTS wind_spins_stake_check;
ALTER TABLE wind_spins ADD CONSTRAINT wind_spins_stake_check CHECK (stake > 0);
ALTER TABLE wind_spins DROP COLUMN IF EXISTS free_day;
DELETE FROM schema_migrations WHERE name = '345_wind_free.sql';
