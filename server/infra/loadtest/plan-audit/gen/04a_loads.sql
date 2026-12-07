SET synchronous_commit = off; SET work_mem = '512MB';
-- Ledger stage: every money row of every source, inserted in time order at the end (ids follow time).
DROP TABLE IF EXISTS gen.ls;
CREATE UNLOGGED TABLE gen.ls (user_id uuid, currency text, amount bigint, reason text, ref text, counterparty uuid, created_at timestamptz, channel text, actor uuid, detail jsonb, seq smallint);

-- Store purchases: big fans 600 each, ~2.000 by streamers, ~118.000 by paying users (active accounts far more often).
CREATE UNLOGGED TABLE gen.pur AS
WITH raw AS (
  SELECT u.n, u.id, u.created_at FROM gen.u u CROSS JOIN generate_series(1, 600) k WHERE u.kind = 'bigfan'
  UNION ALL
  SELECT u.n, u.id, u.created_at FROM generate_series(1, 2000) k JOIN gen.u u ON u.n = 101 + gen.h(k * 3) % 500
  UNION ALL
  SELECT u.n, u.id, u.created_at FROM generate_series(1, 118000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 7) % 1000000) / 1000000.0, 2.5)
), t AS (
  SELECT r.*, r.created_at + (now() - r.created_at) * sqrt(random()) AS at, random() AS r1, random() AS r2, random() AS r3 FROM raw r
)
SELECT row_number() OVER (ORDER BY at) AS id, n, id AS user_id, at,
       CASE WHEN r1 < 0.85 THEN 'android' ELSE 'ios' END AS platform,
       (ARRAY[1000,2500,5000,7500,10000,15000,20000,30000,50000])[CASE WHEN n BETWEEN 601 AND 650 THEN 6 + floor(r2 * 4)::int ELSE 1 + floor(power(r2, 1.8) * 9)::int END] AS coins,
       r3 AS r3
  FROM t;
ALTER TABLE gen.pur ADD COLUMN bonus bigint, ADD COLUMN kampanya bigint, ADD COLUMN ref text, ADD COLUMN refunded boolean;
UPDATE gen.pur p SET bonus = CASE WHEN f.first AND p.coins IN (1000, 5000) THEN CASE p.coins WHEN 1000 THEN 1000 ELSE 2500 END ELSE 0 END,
                     kampanya = CASE WHEN p.r3 < 0.05 THEN p.coins / 10 ELSE 0 END,
                     ref = gen.ref('pur' || p.id), refunded = p.r3 > 0.995
  FROM (SELECT id, row_number() OVER (PARTITION BY user_id, coins ORDER BY at) = 1 AS first FROM gen.pur) f WHERE f.id = p.id;
CREATE INDEX ON gen.pur (id);

INSERT INTO purchases (id, user_id, platform, product_id, transaction_id, coins, bonus, status, created_at, sandbox, campaign_bonus, campaign_ref, extra, price_tl,
                       refunded_at, refund_synced_at, refund_coins, refund_kind, store_price, store_currency)
SELECT p.id, p.user_id, p.platform, 'coins_' || p.coins,
       CASE WHEN p.platform = 'android' THEN 'GPA.' || lpad((3300 + p.id % 9000)::text, 4, '0') || '-' || lpad((p.id * 7919 % 100000000)::text, 8, '0') || '-' || lpad((p.id % 99991)::text, 5, '0')
            ELSE (200000000000000 + p.id * 13)::text END,
       p.coins, p.bonus, CASE WHEN p.refunded THEN 'refunded' ELSE 'credited' END, p.at, false, p.kampanya,
       CASE WHEN p.kampanya > 0 THEN 'kampanya_' || to_char(p.at AT TIME ZONE 'Europe/Istanbul', 'YYYYMMDD') || '_1' END, 0,
       round(p.coins * 0.0275, 2),
       CASE WHEN p.refunded THEN p.at + interval '3 days' END, CASE WHEN p.refunded THEN p.at + interval '3 days 1 hour' END,
       CASE WHEN p.refunded THEN p.coins / 2 END, CASE WHEN p.refunded THEN 'refund' END,
       round(p.coins * 0.0275, 2), 'TRY'
  FROM gen.pur p ORDER BY p.id;
SELECT setval('purchases_id_seq', (SELECT max(id) FROM purchases));

-- Coin transfers: wholesale loads to the banks, bank sales (the main way coins reach people), hosts' diamond sales, a few management loads.
CREATE UNLOGGED TABLE gen.ct AS
WITH raw AS (
  -- wholesale: management (admin 4..8) loads each bank's stock
  SELECT 'wholesale'::text AS kind, NULL::int AS from_n, b AS to_n, 4 + k % 5 AS actor_n, k, (ARRAY[300,120,30])[b] AS dummy FROM generate_series(1, 3) b CROSS JOIN generate_series(1, (ARRAY[320,130,30])[b]) k
  UNION ALL
  -- bank sales: bank 1 480k, bank 2 170k, bank 3 30k; big fans buy 1.500 times each
  SELECT 'bank_sale', b, CASE WHEN gen.h(b * 1000000 + k) % 100 < 11 THEN 601 + gen.h(k * 3 + b) % 50 ELSE gen.pick((gen.h(b * 7000000 + k) % 1000000) / 1000000.0, 2.2) END, b, k, 0
    FROM generate_series(1, 3) b CROSS JOIN generate_series(1, (ARRAY[480000,170000,30000])[b]) k
  UNION ALL
  -- diamond sales: hot hosts 1.000 each, other streamers 6.000
  SELECT 'diamond_sale', h, 1 + k % 3, h, k, 0 FROM generate_series(101, 110) h CROSS JOIN generate_series(1, 1000) k
  UNION ALL
  SELECT 'diamond_sale', 131 + gen.h(k) % 470, 1 + k % 3, 131 + gen.h(k) % 470, 2000 + k, 0 FROM generate_series(1, 6000) k
  UNION ALL
  -- management loads through a bank
  SELECT 'admin_load', 1 + k % 3, gen.pick((gen.h(k * 31) % 1000000) / 1000000.0, 2), 4 + k % 5, k, 0 FROM generate_series(1, 1200) k
)
SELECT r.kind, r.from_n, r.to_n, r.actor_n, r.k,
       greatest(coalesce(uf.created_at, now() - interval '400 days'), ut.created_at) + (now() - greatest(coalesce(uf.created_at, now() - interval '400 days'), ut.created_at)) * sqrt(random()) AS at,
       random() AS r1
  FROM raw r JOIN gen.u ut ON ut.n = r.to_n LEFT JOIN gen.u uf ON uf.n = r.from_n;
ALTER TABLE gen.ct ADD COLUMN id bigint;
UPDATE gen.ct c SET id = s.rn FROM (SELECT ctid AS t, row_number() OVER (ORDER BY at) AS rn FROM gen.ct) s WHERE s.t = c.ctid;
CREATE INDEX ON gen.ct (id);

INSERT INTO coin_transfers (id, kind, from_user, to_user, coins, diamonds, value_tl, payment_ref, note, actor, ip, ref, created_at)
SELECT c.id, c.kind, uf.id, ut.id,
       CASE c.kind WHEN 'wholesale' THEN (500000 + floor(c.r1 * 4500000))::bigint
                   WHEN 'bank_sale' THEN CASE WHEN c.to_n BETWEEN 601 AND 650 THEN (50000 + floor(c.r1 * 450000))::bigint ELSE (ARRAY[1000,2000,5000,10000,20000,50000])[1 + floor(power(c.r1, 2) * 6)::int] END
                   WHEN 'diamond_sale' THEN 0
                   ELSE (1000 + floor(c.r1 * 99000))::bigint END,
       CASE WHEN c.kind = 'diamond_sale' THEN (20000 + floor(c.r1 * 480000))::bigint END,
       CASE WHEN c.kind IN ('wholesale','admin_load') THEN round((100000 + c.r1 * 2000000)::numeric * 0.025, 2) WHEN c.kind = 'diamond_sale' THEN round((20000 + c.r1 * 480000)::numeric * 0.02, 2) END,
       CASE WHEN c.kind = 'wholesale' THEN 'DEKONT-' || c.id WHEN c.kind = 'bank_sale' AND c.r1 < 0.6 THEN 'EFT-' || (c.id * 7919 % 100000000) ELSE '' END,
       CASE WHEN c.kind = 'admin_load' THEN 'Destek yüklemesi' ELSE '' END,
       ua.id, '88.' || (c.id % 250) || '.' || (c.id % 199) || '.' || (c.id % 251), gen.ref('ct' || c.id), c.at
  FROM gen.ct c JOIN gen.u ut ON ut.n = c.to_n JOIN gen.u ua ON ua.n = c.actor_n LEFT JOIN gen.u uf ON uf.n = c.from_n
 ORDER BY c.id;
SELECT setval('coin_transfers_id_seq', (SELECT max(id) FROM coin_transfers));
