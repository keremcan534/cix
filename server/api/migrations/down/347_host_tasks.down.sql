-- Undo of 347_host_tasks.sql: the counted minutes and the notes of the rewards go (their diamonds stay in the ledger).
DROP TABLE IF EXISTS host_task_runs;
DROP TABLE IF EXISTS host_task_claims;
DROP TABLE IF EXISTS host_task_minutes;
DELETE FROM schema_migrations WHERE name = '347_host_tasks.sql';
