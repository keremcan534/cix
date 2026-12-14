-- Undo of 257_coins_bank_pay.sql: the sent cards stay readable as their text (the body).
ALTER TABLE messages DROP COLUMN IF EXISTS card;
DROP TABLE IF EXISTS coins_bank_pay;
