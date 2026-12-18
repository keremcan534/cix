-- Elmas bozdurması ödendi (owners, 18 Dec 2026: "hangisi ödendi görelim; Elmas için ödenecek ödenenleri düşsün").
-- A Jeton Noktası pays a seller the TL of a diamond sale outside the app (a host's "Anında bozdur", or an agency's
-- earnings sent to the bank): jeton.mjs markSalePaid writes here that it did, once, with who marked it (the bank
-- itself or panel staff, app.jeton) and an optional note. A paid sale can't be given back (İade et: 409), a sale given
-- back can't be marked paid. coin_transfers stays append-only, so the mark is a row of its own; this one is too.
CREATE TABLE IF NOT EXISTS diamond_sale_paid (
  transfer bigint PRIMARY KEY REFERENCES coin_transfers (id),
  paid_by  uuid NOT NULL REFERENCES users (id),
  paid_at  timestamptz NOT NULL DEFAULT now(),
  note     text,
  ip       text NOT NULL DEFAULT ''
);
DROP TRIGGER IF EXISTS diamond_sale_paid_append_only ON diamond_sale_paid;
CREATE TRIGGER diamond_sale_paid_append_only BEFORE UPDATE OR DELETE ON diamond_sale_paid FOR EACH ROW EXECUTE FUNCTION append_only();
DROP TRIGGER IF EXISTS diamond_sale_paid_no_truncate ON diamond_sale_paid;
CREATE TRIGGER diamond_sale_paid_no_truncate BEFORE TRUNCATE ON diamond_sale_paid FOR EACH STATEMENT EXECUTE FUNCTION append_only();

-- Reddet on an agency's earnings sent to a bank (owners, 18 Dec 2026: "ajans kazancı da olsa kabul red çıksın"): its
-- payout (agency.mjs payouts/bank, bank_id set) goes from paid to rejected and the earnings are unpaid again.
ALTER TABLE agency_payouts DROP CONSTRAINT agency_payouts_bank_paid;
ALTER TABLE agency_payouts ADD CONSTRAINT agency_payouts_bank_paid CHECK (bank_id IS NULL OR (status IN ('paid', 'rejected') AND transfer_id IS NOT NULL));
