-- Rüzgâr Gülü'nün günlük ücretsiz turu (wind.mjs spinFree, docs/RUZGAR.md; owners, 30 Dec 2026): one turn of the first
-- wheel a day without coins. free_day: the Turkish day whose right the turn used; null: a turn paid for. A free turn takes
-- nothing (stake 0), and a person has one a day whatever they press at once. Older code writes paid turns only.
ALTER TABLE wind_spins ADD COLUMN IF NOT EXISTS free_day date;
ALTER TABLE wind_spins DROP CONSTRAINT IF EXISTS wind_spins_stake_check;
ALTER TABLE wind_spins ADD CONSTRAINT wind_spins_stake_check CHECK (stake > 0 AND free_day IS NULL OR stake = 0 AND free_day IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS wind_spins_free ON wind_spins (user_id, free_day) WHERE free_day IS NOT NULL;
