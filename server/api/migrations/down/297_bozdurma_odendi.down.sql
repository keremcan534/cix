-- Undo of 297_bozdurma_odendi.sql: the paid marks go with the table (the sales themselves stay in coin_transfers).
DROP TABLE IF EXISTS diamond_sale_paid;
