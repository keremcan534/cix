-- Undo of 338_user_nearby.sql: Yakındakiler goes by the profile cities again; every kept location is gone, and with it
-- who hides their distance. The API of before 338 must already run.
DROP TABLE IF EXISTS user_nearby;
DROP INDEX IF EXISTS users_city;
DELETE FROM schema_migrations WHERE name = '338_user_nearby.sql';
