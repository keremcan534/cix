-- Elmas bozdurma iadesi (jeton.mjs reverseDiamondSale, Dec 2026): a Jeton Noktası (or panel staff) gives a host's
-- diamond sale back in full, when it was a mistake and the bank has not paid the host.
--   diamond_sale_reverse  the bank → the host who sold: the same diamonds back, unlocked; reverses = that diamond_sale;
--                         coins 0 (as the sale), value_tl = the sale's TL, note = the reason.
-- coin_transfers stays append-only: the return is a row of its own, at most one per sale (coin_transfers_reverses).
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_kind_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_kind_check
  CHECK (kind IN ('wholesale', 'bank_sale', 'diamond_sale', 'admin_load', 'admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse'));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_reverses_kind;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_reverses_kind
  CHECK ((kind IN ('admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse')) = (reverses IS NOT NULL));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_coins_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_coins_check
  CHECK (coins > 0 OR (kind IN ('diamond_sale', 'diamond_sale_reverse') AND coins = 0));
