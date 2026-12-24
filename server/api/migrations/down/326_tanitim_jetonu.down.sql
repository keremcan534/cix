-- 326_tanitim_jetonu: only when no promo row or 'tanitim' lot exists (the checks fail otherwise).
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_reverses_kind;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_reverses_kind
  CHECK ((kind IN ('admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse')) = (reverses IS NOT NULL));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_kind_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_kind_check
  CHECK (kind IN ('wholesale', 'bank_sale', 'diamond_sale', 'admin_load', 'admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse'));
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin', 'davet', 'oyun'));
