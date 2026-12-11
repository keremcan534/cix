-- Undo of 242_no_diamond_locks.sql: the follow-up columns go. The locks it opened stay open (their diamonds may be spent
-- by now); set LOCK_DAYS_STORE / LOCK_DAYS_JETON for new coins to be locked again.
ALTER TABLE purchases DROP COLUMN refund_contact_note, DROP COLUMN refund_contacted_by, DROP COLUMN refund_contacted_at;
