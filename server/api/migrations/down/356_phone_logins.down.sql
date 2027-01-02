-- Undo of 356_phone_logins.sql: accounts opened with Google, Apple or e-mail no longer sign in by SMS. A proved number stays
-- on its account (users.phone), as a verified number only.
DROP TABLE IF EXISTS phone_logins;
DELETE FROM schema_migrations WHERE name = '356_phone_logins.sql';
