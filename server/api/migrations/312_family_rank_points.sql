-- Aile sıralaması (owners, 21 Dec 2026): with Aile rekabeti off the Aileler list goes by the week's points (active
-- members, gifts and family chat, each capped per member: live settings family_rank_*), not by the week's coins, so
-- one big sender can't carry a family. family-admin.mjs counts them each minute with the rest of family_stats.
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS points int NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS family_stats_points ON family_stats (points DESC);
