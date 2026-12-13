-- Undo of 252_session_replaced.sql: the old phone's next call gets the plain 401 again.
ALTER TABLE sessions DROP COLUMN IF EXISTS replaced_at;
