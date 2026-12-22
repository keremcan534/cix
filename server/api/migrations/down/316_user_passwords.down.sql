-- Undo of 316_user_passwords.sql: every account password is dropped; people sign in with SMS, e-mail, Google or Apple.
DROP TABLE IF EXISTS user_passwords;
ALTER TABLE sessions DROP COLUMN IF EXISTS by_password;
DELETE FROM device_env_refusals WHERE route = 'password';
ALTER TABLE device_env_refusals DROP CONSTRAINT device_env_refusals_route_check;
ALTER TABLE device_env_refusals ADD CONSTRAINT device_env_refusals_route_check CHECK (route IN ('dev', 'phone', 'email', 'google', 'apple', 'register'));
