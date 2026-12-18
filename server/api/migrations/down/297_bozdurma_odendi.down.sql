-- Undo of 297_bozdurma_odendi.sql: the paid marks go with the table (the sales themselves stay in coin_transfers).
-- Only when no agency transfer to a bank was rejected (the old check fails otherwise).
DROP TABLE IF EXISTS diamond_sale_paid;
ALTER TABLE agency_payouts DROP CONSTRAINT agency_payouts_bank_paid;
ALTER TABLE agency_payouts ADD CONSTRAINT agency_payouts_bank_paid CHECK (bank_id IS NULL OR (status = 'paid' AND transfer_id IS NOT NULL));
