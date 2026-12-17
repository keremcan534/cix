-- Undo of 264_assistant_outside.sql: open assignments named from outside the agency are ended first (as removed by
-- the centre), since without the column they would look like people who left the agency.
UPDATE agency_assistants SET ended_at = now(), end_reason = 'center' WHERE outside AND ended_at IS NULL;
ALTER TABLE agency_assistants DROP COLUMN IF EXISTS outside;
