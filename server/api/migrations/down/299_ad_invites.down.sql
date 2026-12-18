-- Undo of 299_ad_invites.sql: warnings made without a report go.
DROP INDEX IF EXISTS ad_alerts_invite_day;
DELETE FROM ad_alerts WHERE hit_source = 'invite';
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_from_report;
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_hit_source_check;
ALTER TABLE ad_alerts ADD CONSTRAINT ad_alerts_hit_source_check CHECK (hit_source IN ('list', 'filter'));
ALTER TABLE ad_alerts DROP COLUMN IF EXISTS body;
ALTER TABLE ad_alerts ALTER COLUMN reporter SET NOT NULL;
ALTER TABLE ad_alerts ALTER COLUMN report_id SET NOT NULL;
