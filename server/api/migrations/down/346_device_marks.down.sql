-- Undo of 346_device_marks.sql. The API of before 346 must already run. Reset phones are no longer recognised; the bans stay.
DELETE FROM device_env_refusals WHERE reason = 'returned' OR route = 'restore';
ALTER TABLE device_env_refusals DROP CONSTRAINT device_env_refusals_route_check;
ALTER TABLE device_env_refusals ADD CONSTRAINT device_env_refusals_route_check CHECK (route IN ('dev', 'phone', 'email', 'google', 'apple', 'password', 'register'));
ALTER TABLE device_env_refusals DROP CONSTRAINT device_env_refusals_reason_check;
ALTER TABLE device_env_refusals ADD CONSTRAINT device_env_refusals_reason_check CHECK (reason IN ('emulator', 'integrity'));
DELETE FROM evasion_alerts WHERE why <> 'device';
ALTER TABLE evasion_alerts DROP COLUMN why;
DROP TABLE IF EXISTS device_mark_tokens;
ALTER TABLE device_registry DROP COLUMN same_as, DROP COLUMN mark_read_at, DROP COLUMN mark_state, DROP COLUMN drm_hash;
DELETE FROM schema_migrations WHERE name = '346_device_marks.sql';
