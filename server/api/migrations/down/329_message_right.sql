-- Undo of 329_message_right.sql: the accounts that had the right pay and are filtered like anyone again.
ALTER TABLE users DROP COLUMN IF EXISTS message_right_at;
