-- 290_bozdurma_iade: only when no diamond_sale_reverse row exists (the checks fail otherwise).
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_coins_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_coins_check CHECK (coins > 0 OR (kind = 'diamond_sale' AND coins = 0));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_reverses_kind;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_reverses_kind CHECK ((kind IN ('admin_reverse', 'wholesale_reverse')) = (reverses IS NOT NULL));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_kind_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_kind_check
  CHECK (kind IN ('wholesale', 'bank_sale', 'diamond_sale', 'admin_load', 'admin_reverse', 'wholesale_reverse'));
