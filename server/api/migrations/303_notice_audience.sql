-- Duyurular › Ajans sahipleri (owners, 20 Dec 2026): a notice that only the owners of approved agencies read (team.mjs).
-- NULL: as before, everyone's or, with a target, one person's. It is never an Odalar banner: everyone sees those.
ALTER TABLE team_notices ADD COLUMN IF NOT EXISTS audience text;
ALTER TABLE team_notices DROP CONSTRAINT IF EXISTS team_notices_audience_check;
ALTER TABLE team_notices ADD CONSTRAINT team_notices_audience_check CHECK (audience IS NULL OR (audience IN ('agency_owners') AND target IS NULL AND NOT banner));
