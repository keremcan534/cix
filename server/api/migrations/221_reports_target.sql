-- The reports on one target: the report queue (admin.mjs GET /api/admin/reports) counts them for each of its rows, and
-- each new report of a person counts that person's reports of the last day (sanctions.mjs autoFromReports). Without
-- this index every count read the whole reports table (perf audit, Dec 2026).
CREATE INDEX IF NOT EXISTS reports_target ON reports (target_type, target_id);
