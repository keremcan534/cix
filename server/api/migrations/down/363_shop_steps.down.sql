-- Undo of 363_shop_steps.sql: the new accounts' steps in Jeton Yükle are forgotten. The API of before 363 must already run.
DROP TABLE IF EXISTS shop_steps;
DROP TABLE IF EXISTS first_topup_claims;
DELETE FROM schema_migrations WHERE name = '363_shop_steps.sql';
