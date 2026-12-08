-- Ajans hak edişi Jeton Noktası'na (owners, 6 Dec 2026): an agency's owner sends the agency's payable diamonds to a
-- Jeton Noktası, which pays the agency in TL outside the app (as it does a host who sells, jeton.mjs sell-diamonds).
-- The sale is an agency payout paid at once (bank_id set) and a coin_transfers 'diamond_sale' row that names the agency.
ALTER TABLE agency_payouts ADD COLUMN bank_id uuid REFERENCES users(id);
ALTER TABLE agency_payouts ADD COLUMN transfer_id bigint REFERENCES coin_transfers(id);
ALTER TABLE agency_payouts ADD CONSTRAINT agency_payouts_bank_paid CHECK (bank_id IS NULL OR (status = 'paid' AND transfer_id IS NOT NULL));
ALTER TABLE coin_transfers ADD COLUMN agency_id uuid REFERENCES agencies(id);
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_agency_sale CHECK (agency_id IS NULL OR kind = 'diamond_sale');
