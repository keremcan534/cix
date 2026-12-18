-- Şikâyet kanıtları (owners, 17 Dec 2026; social.mjs POST /api/report, admin.mjs GET /api/admin/reports): a report
-- made from a person card carried only its reason and "Oda: <title>", so staff had nothing to judge it by. A report
-- now keeps the reporter's screenshots, the reported person's last room chat lines as the reporter's phone showed
-- them, and a copy of the last direct messages between the two. Kept and swept like report_messages: while the report
-- is open or a sanction came from it, otherwise REPORT_EVIDENCE_DAYS after it was closed (admin.mjs sweepReportEvidence).

-- The room the report was made in (a person card or a chat line in a room); null elsewhere and from older apps,
-- whose note says "Oda: <title>" instead.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES rooms(id) ON DELETE SET NULL;

-- Up to 3 screenshots the reporter attached (media.mjs kind report: report/<reporter>/…). A repeat of the open report
-- that brings photos replaces them.
CREATE TABLE IF NOT EXISTS report_photos (
  report_id bigint NOT NULL REFERENCES reports(id),
  n         smallint NOT NULL CHECK (n BETWEEN 1 AND 3),
  url       text NOT NULL CHECK (char_length(url) <= 500),
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id, n)
);

-- The reported person's last room chat lines (up to 10, oldest first) as the reporter's phone had them: room chat is
-- never stored on the server, so this is the reporter's word (the one line Mesajı şikâyet et names stays in
-- report_lines). A repeat of the open report that brings lines replaces them.
CREATE TABLE IF NOT EXISTS report_room_lines (
  report_id bigint NOT NULL REFERENCES reports(id),
  n         smallint NOT NULL CHECK (n BETWEEN 1 AND 10),
  sender    uuid NOT NULL REFERENCES users(id),
  room_id   uuid REFERENCES rooms(id) ON DELETE SET NULL,
  body      text NOT NULL,
  said_at   timestamptz,
  PRIMARY KEY (report_id, n)
);
CREATE INDEX IF NOT EXISTS report_room_lines_sender ON report_room_lines (sender);

-- The last direct messages between the reporter and the reported person (up to 20 each time it is reported; the
-- reporter's own chat, both directions), copied from the server's rows so a later deletion (an account erased)
-- doesn't take the evidence. A message its writer took back (Geri al) is kept for moderation and copied too, marked
-- by retracted_at. Its photos and voice recordings stay in the storage as long (media.mjs).
CREATE TABLE IF NOT EXISTS report_chats (
  report_id  bigint NOT NULL REFERENCES reports(id),
  message_id bigint NOT NULL,
  sender     uuid NOT NULL REFERENCES users(id),
  recipient  uuid NOT NULL REFERENCES users(id),
  body       text NOT NULL,
  image_url  text,
  voice_url  text,
  voice_ms   int,
  sent_at    timestamptz NOT NULL,
  retracted_at timestamptz,
  copied_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id, message_id)
);
CREATE INDEX IF NOT EXISTS report_chats_sender ON report_chats (sender);
CREATE INDEX IF NOT EXISTS report_chats_recipient ON report_chats (recipient);
