-- Undo of 363_shop_steps.sql: the new accounts' steps in Jeton Yükle are forgotten. The API of before 363 must already run.
DROP TABLE IF EXISTS shop_steps;
DELETE FROM schema_migrations WHERE name = '363_shop_steps.sql';
