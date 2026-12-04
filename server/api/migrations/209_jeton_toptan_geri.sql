-- A wrong wholesale (the panel's "Jeton üret") taken back (jeton.mjs POST /api/admin/jeton/wholesale/reverse):
--   wholesale_reverse  the part of one wholesale the bank still holds, leaving it; reverses = that wholesale;
--                      from_user = to_user = the bank (the coins go to nobody; to_user can't be empty);
--                      value_tl = its share of the wholesale's price.
-- coin_transfers stays append-only: a take-back is a row of its own, at most one per wholesale (coin_transfers_reverses).
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_kind_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_kind_check
  CHECK (kind IN ('wholesale', 'bank_sale', 'diamond_sale', 'admin_load', 'admin_reverse', 'wholesale_reverse'));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_reverses_kind;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_reverses_kind CHECK ((kind IN ('admin_reverse', 'wholesale_reverse')) = (reverses IS NOT NULL));
