-- Coins Bank satış değeri (owners, 17 Dec 2026: "Coins Bank satışının TL değeri = satılan jeton × 0,95 × 0,22; geçmiş
-- satışlar da bu oranla"). Every coin a Jeton Noktası sells is money once, when it is sold (jeton.mjs queueSale): the
-- Coins Bank sale value (Canlı ayarlar › jeton_wholesale_tl, TL a 1.000 coins) less the fire (jeton_fire_pct). Stock
-- made for a bank (üretim) is never a sale. The books before this are brought to that here, each at its own time:
--   1. each sale to a person (bank_sale) to its value at the rate and fire in effect now (220 TL and 5 % when none is
--      set): the purchase `jeton-satis-<id>` where migration 284 queued none (coins of a priced üretim, or from
--      elsewhere), the rest as `jeton-satis-<id>-ek` where it queued less, a refund `jeton-satis-<id>-fark` where more;
--   2. a management load not taken back (admin_load) to all of what the person paid (`jeton-yukleme-<id>`, or the rest
--      as `jeton-yukleme-<id>-ek`; 284 queued only the share of unpaid stock);
--   3. a priced üretim (booked as a sale of the bank when it was made): what is still booked of its price goes back as
--      a refund `jeton-uretim-stok-<id>` (the panel refunds what is left of it; no coins come back: they were sold or
--      taken back already), since its coins are money as they are sold (1).
-- finance-sync.mjs sends the outbox. A key already queued is left as it is.
WITH
setting AS (
  SELECT coalesce((SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN round(value::text::numeric * 100) END
                     FROM live_settings WHERE key = 'jeton_wholesale_tl' ORDER BY created_at DESC, id DESC LIMIT 1), 22000) AS per1000,
         coalesce((SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN value::text::numeric END
                     FROM live_settings WHERE key = 'jeton_fire_pct' ORDER BY created_at DESC, id DESC LIMIT 1), 5) AS fire
),
booked AS (
  SELECT t.id, t.kind, t.from_user, t.created_at,
         CASE WHEN t.kind = 'bank_sale' THEN 'jeton-satis-' ELSE 'jeton-yukleme-' END || t.id AS k,
         CASE WHEN t.kind = 'bank_sale'
              THEN round(round(t.coins * s.per1000 / 1000.0) * (100 - s.fire) / 100.0)
              ELSE round(coalesce(t.value_tl, 0) * 100) END AS value,
         (SELECT round((o.event->>'amount')::numeric * 100) FROM finance_outbox o
           WHERE o.key = CASE WHEN t.kind = 'bank_sale' THEN 'jeton-satis-' ELSE 'jeton-yukleme-' END || t.id) AS was
    FROM coin_transfers t CROSS JOIN setting s
   WHERE t.kind = 'bank_sale'
      OR (t.kind = 'admin_load' AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id))
),
sales AS (
  SELECT k AS key, created_at, json_build_object('type', 'purchase', 'idempotency_key', k,
           'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'user_ref', from_user, 'channel', 'jeton_noktasi', 'amount', to_char(value / 100.0, 'FM999999999990.00'),
           'currency', 'TRY', 'product_ref', 'stok_satisi') AS event
    FROM booked WHERE was IS NULL AND value > 0
  UNION ALL
  SELECT k || '-ek', created_at, json_build_object('type', 'purchase', 'idempotency_key', k || '-ek',
           'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'user_ref', from_user, 'channel', 'jeton_noktasi', 'amount', to_char((value - was) / 100.0, 'FM999999999990.00'),
           'currency', 'TRY', 'product_ref', 'stok_satisi')
    FROM booked WHERE was IS NOT NULL AND value > was
  UNION ALL
  SELECT k || '-fark', created_at, json_build_object('type', 'refund', 'idempotency_key', k || '-fark',
           'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'original_key', k, 'amount', to_char((was - value) / 100.0, 'FM999999999990.00'), 'coins_recovered', 0,
           'reason', 'Coins Bank satış değeri yeniden hesaplandı')
    FROM booked WHERE kind = 'bank_sale' AND was IS NOT NULL AND value < was
),
-- A priced üretim's own ledger row (its detail.priceTl went to finance as a purchase `ledger-<id>`), and whether a
-- take-back refunded all of its price already (wholesale_reverse: its detail.priceTl, of detail.wholesaleLedger).
priced AS (
  SELECT w.id, w.created_at, l.id AS ledger, round((l.detail->>'priceTl')::numeric * 100) AS price,
         coalesce((SELECT sum(round((g.detail->>'priceTl')::numeric * 100)) FROM ledger g
                    WHERE g.currency = 'coin' AND g.amount < 0 AND g.detail->>'wholesaleLedger' = l.id::text
                      AND (g.detail->>'priceTl')::numeric > 0 AND (g.detail->>'wholesalePriceTl')::numeric > 0), 0) AS back
    FROM coin_transfers w
    JOIN ledger l ON l.user_id = w.to_user AND l.currency = 'coin' AND l.amount > 0 AND l.channel = 'toptan'
                 AND l.detail->>'transfer' = w.id::text AND l.detail ? 'priceTl'
   WHERE w.kind = 'wholesale' AND (l.detail->>'priceTl')::numeric > 0
),
stock AS (
  SELECT 'jeton-uretim-stok-' || id AS key, created_at,
         json_build_object('type', 'refund', 'idempotency_key', 'jeton-uretim-stok-' || id,
           'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'original_key', 'ledger-' || ledger, 'coins_recovered', 0,
           'reason', 'Üretim stoktur: jetonları satıldıkça gelir yazılır') AS event
    FROM priced WHERE price > back
)
INSERT INTO finance_outbox (key, event)
SELECT key, event FROM (SELECT * FROM sales UNION ALL SELECT * FROM stock) x
 ORDER BY created_at, key
ON CONFLICT (key) DO NOTHING;
