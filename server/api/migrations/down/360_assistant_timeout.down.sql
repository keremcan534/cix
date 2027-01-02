-- Undo of 360_assistant_timeout.sql: those ended by time count as ended by the centre.
UPDATE agency_assistants SET end_reason = 'center' WHERE end_reason = 'timeout';
ALTER TABLE agency_assistants DROP CONSTRAINT agency_assistants_end_reason_check;
ALTER TABLE agency_assistants ADD CONSTRAINT agency_assistants_end_reason_check
  CHECK (end_reason IN ('owner', 'left', 'deleted', 'center', 'withdrawn', 'declined'));
ALTER TABLE agency_assistant_removals DROP COLUMN reminded_at;
ALTER TABLE agency_assistants DROP COLUMN reminded_at;
