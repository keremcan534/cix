-- Undo of 236_evasion_alerts.sql. Never applied by the API; run by hand with the API stopped. Only warnings are lost.
BEGIN;
DROP TABLE evasion_alerts;
DELETE FROM schema_migrations WHERE name = '236_evasion_alerts.sql';
COMMIT;
