-- VIP seti otomatik takma (vip-lapse.mjs syncVipSet, owners 16 Dec 2026): the VIP level at which this person's VIP set
-- items were last put on. A level above it puts the new level's set items on (an empty slot, or a lower set item);
-- below it only moves it down, so an item taken off by hand isn't put back at every read. NULL (accounts before this):
-- set to the level now at the first read, nothing put on.
ALTER TABLE users ADD COLUMN IF NOT EXISTS vip_set_level smallint;
ALTER TABLE users ALTER COLUMN vip_set_level SET DEFAULT 0;
