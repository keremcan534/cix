-- Account deletion (audit, Dec 2026; social.mjs eraseAccount, test/account-erase.test.mjs).

-- A family chat line someone answered no longer stops its author's deletion (the foreign key had no action, so the
-- delete failed): the answer stays and shows no quote (family-chat.mjs reads a null reply_to as none).
ALTER TABLE family_messages DROP CONSTRAINT IF EXISTS family_messages_reply_to_fkey;
ALTER TABLE family_messages ADD CONSTRAINT family_messages_reply_to_fkey FOREIGN KEY (reply_to) REFERENCES family_messages(id) ON DELETE SET NULL;

-- Every deleted row checks the rows that point at it: without an index each one reads the whole table, while the
-- account's row stays locked (a person with thousands of messages held it for hours). Partial: most rows answer
-- nothing, and the check's own "reply_to = $1" proves "IS NOT NULL".
CREATE INDEX IF NOT EXISTS family_messages_reply_to ON family_messages (reply_to) WHERE reply_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_reply_to ON messages (reply_to) WHERE reply_to IS NOT NULL;
-- moment_comments_of covers only comments not taken down; the cascade from a deleted moment reaches them all.
CREATE INDEX IF NOT EXISTS moment_comments_moment ON moment_comments (moment);

-- A reported direct message, copied when its recipient reports it (social.mjs POST /api/report): staff read who sent
-- it and what it said (admin.mjs), and the copy outlives the message, which goes when either side deletes the
-- account. Kept while the report is open or a sanction came from it, otherwise REPORT_EVIDENCE_DAYS after the report
-- was closed (admin.mjs sweepReportEvidence); its photo stays in the storage as long (media.mjs deleteKeys).
CREATE TABLE IF NOT EXISTS report_messages (
  report_id  bigint PRIMARY KEY REFERENCES reports(id),
  message_id bigint NOT NULL,
  sender     uuid NOT NULL REFERENCES users(id),
  recipient  uuid NOT NULL REFERENCES users(id),
  body       text NOT NULL,
  image_url  text,
  sent_at    timestamptz NOT NULL,
  copied_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_messages_sender ON report_messages (sender, copied_at);
-- The sweep asks whether a sanction came from a report.
CREATE INDEX IF NOT EXISTS user_sanctions_report ON user_sanctions (report_id) WHERE report_id IS NOT NULL;
