SET synchronous_commit = off; SET work_mem = '512MB';
CREATE INDEX IF NOT EXISTS ct_kind_to_at ON gen.ct (kind, to_n, at);

-- Lot stage.
DROP TABLE IF EXISTS gen.lot;
CREATE UNLOGGED TABLE gen.lot (user_n int, channel text, amount bigint, lock_hours int, purchase_id bigint, transfer_id bigint, source_ct bigint, source_user_n int, ref text, at timestamptz, refunded_by bigint);
INSERT INTO gen.lot SELECT n, CASE platform WHEN 'android' THEN 'google' ELSE 'apple' END, coins, 168, id, NULL, NULL, NULL, ref, at, CASE WHEN refunded THEN id END FROM gen.pur;
INSERT INTO gen.lot SELECT n, 'bonus', bonus, 168, id, NULL, NULL, NULL, ref, at, NULL FROM gen.pur WHERE bonus > 0;
INSERT INTO gen.lot SELECT n, 'kampanya', kampanya, 168, id, NULL, NULL, NULL, ref, at, NULL FROM gen.pur WHERE kampanya > 0;
INSERT INTO gen.lot SELECT c.to_n, 'toptan', t.coins, 24, NULL, c.id, NULL, NULL, t.ref, c.at, NULL FROM gen.ct c JOIN coin_transfers t ON t.id = c.id WHERE c.kind = 'wholesale';
-- A bank sale's lot comes from the bank's latest wholesale lot before it.
INSERT INTO gen.lot
SELECT c.to_n, 'jeton_noktasi', t.coins, 24, NULL, c.id, w.id, c.from_n, t.ref || '-in', c.at, NULL
  FROM gen.ct c JOIN coin_transfers t ON t.id = c.id
  LEFT JOIN LATERAL (SELECT x.id FROM gen.ct x WHERE x.kind = 'wholesale' AND x.to_n = c.from_n AND x.at <= c.at ORDER BY x.at DESC LIMIT 1) w ON true
 WHERE c.kind = 'bank_sale';
INSERT INTO gen.lot
SELECT c.to_n, 'toptan', t.coins, 24, NULL, c.id, w.id, c.from_n, t.ref || '-in', c.at, NULL
  FROM gen.ct c JOIN coin_transfers t ON t.id = c.id
  LEFT JOIN LATERAL (SELECT x.id FROM gen.ct x WHERE x.kind = 'wholesale' AND x.to_n = c.from_n AND x.at <= c.at ORDER BY x.at DESC LIMIT 1) w ON true
 WHERE c.kind = 'admin_load';
-- Çevir (diamonds to coins): hot hosts 1.000 each, streamers 2.000, banks 3.000.
CREATE UNLOGGED TABLE gen.cv AS
SELECT k, CASE WHEN k <= 10000 THEN 101 + k % 10 WHEN k <= 12000 THEN 131 + gen.h(k) % 470 ELSE 1 + k % 3 END AS user_n,
       (5000 + gen.h(k * 3) % 200000)::bigint AS diamonds, NULL::timestamptz AS at, gen.ref('cv' || k) AS ref
  FROM generate_series(1, 15000) k;
UPDATE gen.cv v SET at = u.created_at + (now() - u.created_at) * sqrt(random()) FROM gen.u u WHERE u.n = v.user_n;
INSERT INTO gen.lot SELECT user_n, 'cevir', diamonds * 9 / 10, 24, NULL, NULL, NULL, NULL, ref, at, NULL FROM gen.cv;
-- Reward coins (tasks, levels, events) and Oda roketi prizes.
INSERT INTO gen.lot
SELECT u.n, 'odul', (100 + gen.h(k) % 1900)::bigint, 168, NULL, NULL, NULL, NULL, 'odul:' || gen.ref('od' || k), u.created_at + (now() - u.created_at) * sqrt(random()), NULL
  FROM generate_series(1, 60000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 41) % 1000000) / 1000000.0, 1.8);
INSERT INTO gen.lot
SELECT u.n, 'ugurlu', (500 + gen.h(k) % 19500)::bigint, 168, NULL, NULL, NULL, NULL, 'roket:' || gen.ref('rk' || k), u.created_at + (now() - u.created_at) * sqrt(random()), NULL
  FROM generate_series(1, 20000) k JOIN gen.u u ON u.n = CASE WHEN k % 5 = 0 THEN 601 + k % 50 ELSE gen.pick((gen.h(k * 43) % 1000000) / 1000000.0, 2.5) END;

ALTER TABLE gen.lot ADD COLUMN id bigint;
UPDATE gen.lot l SET id = s.rn FROM (SELECT ctid AS t, row_number() OVER (ORDER BY at, channel) AS rn FROM gen.lot) s WHERE s.t = l.ctid;
CREATE INDEX ON gen.lot (transfer_id) WHERE channel = 'toptan';
CREATE INDEX ON gen.lot (id);

INSERT INTO coin_lots (id, user_id, channel, amount, remaining, lock_hours, purchase_id, transfer_id, source_lot, source_user, ref, created_at, refunded_by)
SELECT l.id, u.id, l.channel, l.amount,
       CASE WHEN l.at > now() - interval '10 days' THEN floor(l.amount * power(random(), 0.7))::bigint
            WHEN l.channel = 'toptan' AND l.at > now() - interval '30 days' THEN floor(l.amount * random() * 0.3)::bigint
            WHEN gen.h(l.id) % 100 = 0 THEN floor(l.amount * random() * 0.2)::bigint ELSE 0 END,
       l.lock_hours, l.purchase_id, l.transfer_id,
       (SELECT s.id FROM gen.lot s WHERE s.channel = 'toptan' AND s.transfer_id = l.source_ct),
       su.id, l.ref, l.at, l.refunded_by
  FROM gen.lot l JOIN gen.u u ON u.n = l.user_n LEFT JOIN gen.u su ON su.n = l.source_user_n
 ORDER BY l.id;
SELECT setval('coin_lots_id_seq', (SELECT max(id) FROM coin_lots));

-- Ledger rows of the loads.
INSERT INTO gen.ls
SELECT p.user_id, 'coin', p.coins + p.bonus + p.kampanya,
       CASE WHEN p.bonus > 0 OR p.kampanya > 0 THEN 'Jeton satın alma (' || concat_ws(', ', CASE WHEN p.bonus > 0 THEN '+' || p.bonus || ' ilk alım hediyesi' END, CASE WHEN p.kampanya > 0 THEN '+' || p.kampanya || ' kampanya' END) || ')' ELSE 'Jeton satın alma' END,
       p.ref, NULL, p.at, CASE WHEN p.bonus > 0 OR p.kampanya > 0 THEN 'mixed' WHEN p.platform = 'android' THEN 'google' ELSE 'apple' END, NULL, jsonb_build_object('purchase', p.id, 'platform', p.platform), 0
  FROM gen.pur p;
INSERT INTO gen.ls
SELECT p.user_id, 'coin', -(p.coins / 2), 'İade: satın alınan jeton geri alındı', 'refund:' || p.id || ':c' || p.id, NULL, p.at + interval '3 days', CASE WHEN p.platform = 'android' THEN 'google' ELSE 'apple' END, (SELECT id FROM gen.u WHERE n = 4), jsonb_build_object('purchase', p.id), 1
  FROM gen.pur p WHERE p.refunded;
INSERT INTO gen.ls
SELECT t.to_user, 'coin', t.coins, 'Toptan jeton alımı', t.ref, NULL, t.created_at, 'toptan', t.actor, jsonb_build_object('transfer', t.id, 'paymentRef', t.payment_ref), 0
  FROM coin_transfers t WHERE t.kind = 'wholesale';
INSERT INTO gen.ls
SELECT t.from_user, 'coin', -t.coins, 'Jeton Noktası satışı', t.ref, t.to_user, t.created_at, 'toptan', t.from_user, jsonb_build_object('transfer', t.id), 0
  FROM coin_transfers t WHERE t.kind = 'bank_sale';
INSERT INTO gen.ls
SELECT t.to_user, 'coin', t.coins, 'Jeton Noktası yüklemesi', t.ref || '-in', t.from_user, t.created_at, 'jeton_noktasi', t.from_user, jsonb_build_object('transfer', t.id), 1
  FROM coin_transfers t WHERE t.kind = 'bank_sale';
INSERT INTO gen.ls
SELECT t.from_user, 'diamond', -t.diamonds, 'Jeton Noktası''na bozduruldu', t.ref, t.to_user, t.created_at, 'bozdurma', NULL, jsonb_build_object('transfer', t.id, 'valueTl', t.value_tl), 0
  FROM coin_transfers t WHERE t.kind = 'diamond_sale';
INSERT INTO gen.ls
SELECT t.to_user, 'diamond', t.diamonds, 'Elmas bozdurma: alınan elmas', t.ref || '-in', NULL, t.created_at, 'bozdurma', t.from_user, jsonb_build_object('transfer', t.id, 'from', t.from_user), 1
  FROM coin_transfers t WHERE t.kind = 'diamond_sale';
INSERT INTO gen.ls
SELECT t.from_user, 'coin', -t.coins, 'Yönetim jeton yüklemesi', t.ref, t.to_user, t.created_at, 'toptan', t.actor, jsonb_build_object('transfer', t.id), 0
  FROM coin_transfers t WHERE t.kind = 'admin_load';
INSERT INTO gen.ls
SELECT t.to_user, 'coin', t.coins, 'Jeton yüklemesi (yönetim)', t.ref || '-in', t.from_user, t.created_at, 'toptan', t.actor, jsonb_build_object('transfer', t.id), 1
  FROM coin_transfers t WHERE t.kind = 'admin_load';
INSERT INTO gen.ls
SELECT u.id, 'diamond', -v.diamonds, 'Jetona çevrildi', v.ref, NULL, v.at, 'cevir', NULL, jsonb_build_object('coins', v.diamonds * 9 / 10), 0 FROM gen.cv v JOIN gen.u u ON u.n = v.user_n;
INSERT INTO gen.ls
SELECT u.id, 'coin', v.diamonds * 9 / 10, 'Elmastan çevrildi', v.ref, NULL, v.at, 'cevir', NULL, jsonb_build_object('diamonds', v.diamonds), 1 FROM gen.cv v JOIN gen.u u ON u.n = v.user_n;
INSERT INTO gen.ls
SELECT l.user_id, 'coin', l.amount, CASE WHEN l.channel = 'odul' THEN 'Görev ödülü' ELSE 'Oda roketi ödülü' END, l.ref, NULL, l.created_at, l.channel, NULL, '{}'::jsonb, 0
  FROM coin_lots l WHERE l.channel IN ('odul', 'ugurlu');

-- VIP points: every coin loaded (store, Jeton Noktası, management).
INSERT INTO vip_points (user_id, amount, source, ref, at)
SELECT user_id, amount, source, ref, at FROM (
  SELECT p.user_id, p.coins AS amount, 'store' AS source, p.ref, p.at FROM gen.pur p
  UNION ALL SELECT t.to_user, t.coins, 'jeton_noktasi', t.ref, t.created_at FROM coin_transfers t WHERE t.kind = 'bank_sale'
  UNION ALL SELECT t.to_user, t.coins, 'admin_load', t.ref, t.created_at FROM coin_transfers t WHERE t.kind = 'admin_load'
  UNION ALL SELECT p.user_id, -p.coins, 'store_refund', 'refund:' || p.id, p.at + interval '3 days' FROM gen.pur p WHERE p.refunded
) x ORDER BY at;
