-- Cevapsız kalan asistanlık soruları (owners, 2 Jan 2027; agency-assistants-admin.mjs assistantJobs): a removal request
-- nobody answered in assistant_policy.answer_days ends the assistantship and an offer nobody answered closes, both with
-- end_reason 'timeout'. Each gets one reminder a day before; nothing is closed without it.
ALTER TABLE agency_assistants ADD COLUMN reminded_at timestamptz;
ALTER TABLE agency_assistant_removals ADD COLUMN reminded_at timestamptz;
ALTER TABLE agency_assistants DROP CONSTRAINT IF EXISTS agency_assistants_end_reason_check;
ALTER TABLE agency_assistants ADD CONSTRAINT agency_assistants_end_reason_check
  CHECK (end_reason IN ('owner', 'left', 'deleted', 'center', 'withdrawn', 'declined', 'timeout'));
