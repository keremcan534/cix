-- Tanıtım jetonu (jeton.mjs POST /api/admin/jeton/promo; owners, 24 Dec 2026: coins for showing the app, "maliyetsiz",
-- never through the Coins Bank): management's own free coins straight to a person. Their lots are on their own channel
-- ('tanitim'); no bank's stock or sales move.
--   promo          management → the person (from_user null; value_tl 0)
--   promo_reverse  the part still unspent taken back (from_user the person, to_user the person too: nobody gets it)
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin', 'davet', 'oyun', 'tanitim'));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_kind_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_kind_check
  CHECK (kind IN ('wholesale', 'bank_sale', 'diamond_sale', 'admin_load', 'admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse', 'promo', 'promo_reverse'));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_reverses_kind;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_reverses_kind
  CHECK ((kind IN ('admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse', 'promo_reverse')) = (reverses IS NOT NULL));

-- The 1.000 coins the owners gave a staff account for this on 24 Dec 2026 through the Coins Bank (sale 86): nobody paid,
-- so what was booked for it goes back, as migration 300 did for the 3.000 of 11 Dec. Only that sale, once.
INSERT INTO finance_outbox (key, event)
SELECT o.key || '-ikram', json_build_object('type', 'refund', 'idempotency_key', o.key || '-ikram',
         'occurred_at', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
         'original_key', o.key, 'amount', o.event->>'amount', 'coins_recovered', 0,
         'reason', 'Tanıtım jetonu: bedeli alınmadı')
  FROM coin_transfers t
  JOIN users u ON u.id = t.to_user AND u.role = 'admin'
  JOIN finance_outbox o ON o.key = 'jeton-satis-' || t.id
 WHERE t.id = 86 AND t.kind = 'bank_sale' AND t.coins = 1000
   AND t.created_at >= '2026-12-24T17:28:00Z' AND t.created_at < '2026-12-24T17:29:00Z'
ON CONFLICT (key) DO NOTHING;
