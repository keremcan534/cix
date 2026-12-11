-- Ajans hak edişi → sahibinin hesabı (owners, 11 Dec 2026; agency.mjs POST /api/agency/payouts/self): a payout the
-- owner moved into their own diamonds, paid at once with no money sent; the withdrawal later is the money.
ALTER TABLE agency_payouts ADD COLUMN self_transfer boolean NOT NULL DEFAULT false;
