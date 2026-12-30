-- Undo of 344_install_source.sql: where the new accounts came from is forgotten. The API of before 344 must already run.
DROP TABLE IF EXISTS user_install_source;
DELETE FROM schema_migrations WHERE name = '344_install_source.sql';
