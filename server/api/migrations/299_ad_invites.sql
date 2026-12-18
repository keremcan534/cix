-- Başka uygulamaya davet (owners, 19 Dec 2026; ad-reports.mjs adInviteAlert): a direct message that invites someone to
-- another app gives staff a warning without a report, so report_id and reporter may be empty and the line is kept here.
ALTER TABLE ad_alerts ALTER COLUMN report_id DROP NOT NULL;
ALTER TABLE ad_alerts ALTER COLUMN reporter DROP NOT NULL;
ALTER TABLE ad_alerts ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_hit_source_check;
ALTER TABLE ad_alerts ADD CONSTRAINT ad_alerts_hit_source_check CHECK (hit_source IN ('list', 'filter', 'invite'));
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_from_report;
ALTER TABLE ad_alerts ADD CONSTRAINT ad_alerts_from_report CHECK (hit_source = 'invite' OR (report_id IS NOT NULL AND reporter IS NOT NULL));
-- One a day per sender, two messages at the same moment included.
CREATE UNIQUE INDEX IF NOT EXISTS ad_alerts_invite_day ON ad_alerts (sender, ((created_at AT TIME ZONE 'Europe/Istanbul')::date)) WHERE hit_source = 'invite';
