-- Undo of 247_finance_guard.sql: nothing is dropped on purpose. The API before it never reads these tables or
-- columns, so going back to it needs no change here, and the finance log, the breaker's history, the account limits,
-- the reviews and the audits are records (append-only) that must outlive a rollback. Only the guard state row, which
-- nothing before 247 reads either, may go.
DELETE FROM finance_guard_state;
