-- Coins Bank satışı gelir (owners, 16 Dec 2026: "130k jeton satmış, bu 28k"; "%5 fire yaz, yüklemede yukarı
-- yuvarlıyoruz"). Stock made for a Jeton Noktası at 0 TL is management's own: nothing was booked when it was made, so a
-- sale of it is management's money when the bank makes it (jeton.mjs queueStockSale): the toptan price less the fire
-- (Canlı ayarlar › jeton_wholesale_tl, jeton_fire_pct). The sales made before are queued here the same way, at their
-- own time: the toptan price in effect now (220 TL a 1.000 coins when none is set) less the owners' 5 %; a management
-- load, what the person paid for its share of such coins (one already taken back is left out: its coins went back to
-- the bank's stock). A coin's stock is where its lot's trail starts (coin_lots.source_lot): a wholesale with no price.
-- finance-sync.mjs sends the outbox; the panel books each as a Jeton Noktası purchase with no coins (the coins went as
-- the transfer). A key already queued is left as it is.
WITH RECURSIVE
rate AS (
  SELECT coalesce((SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN round(value::text::numeric * 100) END
                     FROM live_settings WHERE key = 'jeton_wholesale_tl' ORDER BY created_at DESC, id DESC LIMIT 1), 22000) AS per1000
),
-- The lots each sale or management load made in the buyer's account (one per portion of the bank's stock).
bought AS (
  SELECT t.id AS transfer, l.id AS lot, l.amount
    FROM coin_transfers t JOIN coin_lots l ON l.transfer_id = t.id AND l.user_id = t.to_user
   WHERE t.kind = 'bank_sale'
      OR (t.kind = 'admin_load' AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id))
),
up AS (
  SELECT b.lot AS start, l.id, l.channel, l.transfer_id, l.source_lot FROM bought b JOIN coin_lots l ON l.id = b.lot
  UNION ALL SELECT up.start, p.id, p.channel, p.transfer_id, p.source_lot FROM up JOIN coin_lots p ON p.id = up.source_lot
),
unpaid AS (
  SELECT up.start AS lot FROM up JOIN coin_transfers w ON w.id = up.transfer_id AND w.kind = 'wholesale'
   WHERE up.source_lot IS NULL AND up.channel = 'toptan' AND coalesce(w.value_tl, 0) = 0
),
per AS (
  SELECT b.transfer, sum(b.amount) AS coins, coalesce(sum(b.amount) FILTER (WHERE b.lot IN (SELECT lot FROM unpaid)), 0) AS unpaid
    FROM bought b GROUP BY b.transfer
),
sales AS (
  SELECT t.id, t.kind, t.from_user, t.created_at,
         CASE WHEN t.kind = 'bank_sale'
              THEN round(round(p.unpaid * (SELECT per1000 FROM rate) / 1000.0) * 95 / 100.0)
              ELSE round(round(coalesce(t.value_tl, 0) * 100) * p.unpaid / p.coins) END AS kurus
    FROM coin_transfers t JOIN per p ON p.transfer = t.id
   WHERE p.unpaid > 0
)
INSERT INTO finance_outbox (key, event)
SELECT k, json_build_object('type', 'purchase', 'idempotency_key', k,
                            'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                            'user_ref', from_user, 'channel', 'jeton_noktasi', 'amount', to_char(kurus / 100.0, 'FM999999999990.00'),
                            'currency', 'TRY', 'product_ref', 'stok_satisi')
  FROM (SELECT *, CASE WHEN kind = 'bank_sale' THEN 'jeton-satis-' ELSE 'jeton-yukleme-' END || id AS k FROM sales WHERE kurus > 0) s
 ORDER BY id
ON CONFLICT (key) DO NOTHING;
