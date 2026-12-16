-- Reklam şikâyeti (owners, 16 Dec 2026; ad-reports.mjs): a chat line someone reports is kept with the report, and a
-- line that is another app's ad (the panel's list or the contact filter) gives staff a warning and may mute the sender.
--
-- report_lines: a room chat line as the reporter's phone showed it (room chat is never stored on the server, so this
-- is the reporter's word; a direct message's copy is report_messages, taken from the server's own row). One per
-- report; a repeat of an open report replaces it. Swept with report_messages (admin.mjs sweepReportEvidence).
CREATE TABLE IF NOT EXISTS report_lines (
  report_id  bigint PRIMARY KEY REFERENCES reports(id),
  sender     uuid NOT NULL REFERENCES users(id),
  room_id    uuid REFERENCES rooms(id) ON DELETE SET NULL,
  body       text NOT NULL,
  said_at    timestamptz,
  copied_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_lines_sender ON report_lines (sender, copied_at);

-- ad_alerts: a reported line found to be an ad; what the panel's red Reklam notice lists. `hit` is the list's word
-- or the filter's category; `sanction_id` the mute it brought (none while a room line waits for a second reporter,
-- or when the sender already couldn't write). The text stays in report_lines / report_messages.
CREATE TABLE IF NOT EXISTS ad_alerts (
  id          bigserial PRIMARY KEY,
  report_id   bigint NOT NULL UNIQUE REFERENCES reports(id),
  sender      uuid NOT NULL REFERENCES users(id),
  reporter    uuid NOT NULL REFERENCES users(id),
  place       text NOT NULL CHECK (place IN ('dm', 'room')),
  room_id     uuid REFERENCES rooms(id) ON DELETE SET NULL,
  hit_source  text NOT NULL CHECK (hit_source IN ('list', 'filter')),
  hit         text NOT NULL,
  sanction_id bigint REFERENCES user_sanctions(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_alerts_sender ON ad_alerts (sender, created_at);
CREATE INDEX IF NOT EXISTS ad_alerts_new ON ad_alerts (created_at DESC);
