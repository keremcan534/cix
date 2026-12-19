-- Coins Bank'ın eski satışları (owners, 19 Dec 2026: "fire payını %2'ye düşürelim"; the bank account matched the sales
-- at 220 TL a 1.000 coins to 0,1 %, so the 5 % fire booked them too low). jeton_fire_pct became 2 on 19 Dec 2026
-- 00:00:16 UTC and counts for the sales after it (jeton.mjs queueSale); this brings the ones before it to the same:
--   1. coins given to the staff as a treat (a sale to an admin or moderator whose note says "ikram": nobody paid): all
--      that was booked goes back as a refund `jeton-satis-<id>-ikram`;
--   2. every other sale booked lower than at 2 %: the rest as a purchase `jeton-satis-<id>-fire`.
-- Each at the sale's own time. finance-sync.mjs sends the outbox. Run twice, it writes nothing new.
WITH booked AS (
  SELECT t.id, t.from_user, t.created_at, 'jeton-satis-' || t.id AS k,
         round(round(t.coins * 22000 / 1000.0) * 98 / 100.0) AS value,
         (u.role IN ('admin', 'moderator') AND coalesce(t.note, '') ~ '[İIiı]kram') AS treat,
         round((o.event->>'amount')::numeric * 100) AS first,
         (SELECT sum(CASE WHEN x.event->>'type' = 'refund' THEN -1 ELSE 1 END * round((x.event->>'amount')::numeric * 100))
            FROM finance_outbox x WHERE x.key IN (o.key, o.key || '-ek', o.key || '-fark')) AS was
    FROM coin_transfers t
    JOIN users u ON u.id = t.to_user
    JOIN finance_outbox o ON o.key = 'jeton-satis-' || t.id
   WHERE t.kind = 'bank_sale' AND t.created_at < '2026-12-19T00:00:16Z'
),
fixes AS (
  SELECT k || '-ikram' AS key, created_at, json_build_object('type', 'refund', 'idempotency_key', k || '-ikram',
           'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'original_key', k, 'amount', to_char(was / 100.0, 'FM999999999990.00'), 'coins_recovered', 0,
           'reason', 'İkram jetonu: bedeli alınmadı') AS event
    FROM booked WHERE treat AND was > 0 AND was <= first
  UNION ALL
  SELECT k || '-fire', created_at, json_build_object('type', 'purchase', 'idempotency_key', k || '-fire',
           'occurred_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'user_ref', from_user, 'channel', 'jeton_noktasi', 'amount', to_char((value - was) / 100.0, 'FM999999999990.00'),
           'currency', 'TRY', 'product_ref', 'stok_satisi')
    FROM booked WHERE NOT treat AND value > was
)
INSERT INTO finance_outbox (key, event)
SELECT key, event FROM fixes ORDER BY created_at, key
ON CONFLICT (key) DO NOTHING;
