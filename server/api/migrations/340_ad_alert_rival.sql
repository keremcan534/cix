-- Rakip uygulama adı (owners, 28 Dec 2026: "rakip uygulamaların isimleri geçince de bilgi gelsin"; ad-reports.mjs
-- rivalAlert): a text that names another app of the sector gives staff a warning without a report. hit = the app's name;
-- refused = the text was not shown to anyone (the contact filter stopped it); place = where it was written.
ALTER TABLE ad_alerts ADD COLUMN IF NOT EXISTS refused boolean NOT NULL DEFAULT false;
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_place_check;
ALTER TABLE ad_alerts ADD CONSTRAINT ad_alerts_place_check CHECK (place IN ('dm', 'room', 'family', 'agency', 'moment', 'profile', 'other'));
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_hit_source_check;
ALTER TABLE ad_alerts ADD CONSTRAINT ad_alerts_hit_source_check CHECK (hit_source IN ('list', 'filter', 'invite', 'rival'));
ALTER TABLE ad_alerts DROP CONSTRAINT IF EXISTS ad_alerts_from_report;
ALTER TABLE ad_alerts ADD CONSTRAINT ad_alerts_from_report CHECK (hit_source IN ('invite', 'rival') OR (report_id IS NOT NULL AND reporter IS NOT NULL));
-- One a day per sender and app, two texts at the same moment included.
CREATE UNIQUE INDEX IF NOT EXISTS ad_alerts_rival_day ON ad_alerts (sender, hit, ((created_at AT TIME ZONE 'Europe/Istanbul')::date)) WHERE hit_source = 'rival';
