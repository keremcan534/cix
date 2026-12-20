-- Without the column these would be everyone's: taken off first.
UPDATE team_notices SET removed_at = now() WHERE audience IS NOT NULL AND removed_at IS NULL;
ALTER TABLE team_notices DROP CONSTRAINT IF EXISTS team_notices_audience_check;
ALTER TABLE team_notices DROP COLUMN IF EXISTS audience;
