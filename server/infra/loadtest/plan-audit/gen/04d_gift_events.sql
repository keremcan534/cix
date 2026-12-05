SET synchronous_commit = off; SET work_mem = '512MB';
-- Final gift columns (count, price, room text, place), kept for the derived tables.
DROP TABLE IF EXISTS gen.g3;
CREATE UNLOGGED TABLE gen.g3 AS
SELECT g.id, us.id AS sender, ur.id AS recipient, g.sender_n, g.recipient_n, g.gift_id, c.cnt, coalesce(gc.price, 0) AS unit_price, coalesce(gc.price, 0) * c.cnt AS total,
       CASE WHEN g.room_n IS NULL THEN NULL WHEN gen.h(g.id * 5) % 10 = 0 THEN rm.id::text ELSE 'oda-' || rm.id END AS room,
       CASE WHEN g.room_n IS NOT NULL THEN NULL ELSE (ARRAY['chat','chat','chat','chat','chat','chat','chat','chat','profile','profile','profile','profile','profile','profile','profile','moment','moment','moment','family',NULL])[1 + gen.h(g.id * 3) % 20] END AS place,
       gen.ref('g' || g.id) AS ref, g.at, g.grp, g.room_n,
       CASE WHEN gc.price IS NULL THEN NULL
            WHEN g.grp = 'A' THEN (ARRAY['jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','google','google','google','apple','mixed','mixed'])[1 + gen.h(g.id * 7) % 12]
            WHEN g.sender_n BETWEEN 101 AND 600 THEN (ARRAY['cevir','cevir','jeton_noktasi','jeton_noktasi','jeton_noktasi','google'])[1 + gen.h(g.id * 7) % 6]
            ELSE (ARRAY['jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','jeton_noktasi','google','google','google','apple','bonus','mixed'])[1 + gen.h(g.id * 7) % 20] END AS channel
  FROM gen.g2 g
  JOIN gen.u us ON us.n = g.sender_n JOIN gen.u ur ON ur.n = g.recipient_n
  LEFT JOIN gen.r rm ON rm.n = g.room_n
  LEFT JOIN gen.gift gc ON gc.id = g.gift_id
  CROSS JOIN LATERAL (SELECT CASE WHEN g.free THEN 1
                                  WHEN coalesce(gc.price, 0) >= 5000 THEN CASE WHEN gen.h(g.id) % 100 < 90 THEN 1 ELSE 5 END
                                  ELSE (ARRAY[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,5,5,10,10,25,50,100,1,1,1,1,1,1,1,1,5,10,250])[1 + gen.h(g.id) % 33] END AS cnt) c;
CREATE INDEX ON gen.g3 (id);
ANALYZE gen.g3;
-- The free daily gift (Yönetim › Hediyeler, price 0), and two more admins' gifts.
INSERT INTO custom_gifts (id, name, emoji, price, cat, min_svip, sort, enabled, icon_url, builtin, created_at, updated_at)
VALUES ('a1', 'Günün Gülü', '🌹', 0, 'hot', 0, 1, true, '/media/gifts/a1.png', false, now() - interval '390 days', now() - interval '390 days'),
       ('a2', 'Mega Kalp', '💗', 3000, 'hot', 0, 2, true, '/media/gifts/a2.png', false, now() - interval '300 days', now() - interval '300 days'),
       ('a3', 'Çay Bardağı', '🍵', 150, 'hot', 0, 3, true, '/media/gifts/a3.png', false, now() - interval '200 days', now() - interval '200 days')
ON CONFLICT (id) DO NOTHING;
SELECT setval('custom_gift_ids', 3);
INSERT INTO gift_events (id, sender, recipient, gift_id, count, unit_price, total, room, ref, created_at, place)
SELECT id, sender, recipient, gift_id, cnt, unit_price, total, room, ref, at, place FROM gen.g3 WHERE id > 0 AND id <= 600000 ORDER BY id;
INSERT INTO gift_events (id, sender, recipient, gift_id, count, unit_price, total, room, ref, created_at, place)
SELECT id, sender, recipient, gift_id, cnt, unit_price, total, room, ref, at, place FROM gen.g3 WHERE id > 600000 AND id <= 1200000 ORDER BY id;
INSERT INTO gift_events (id, sender, recipient, gift_id, count, unit_price, total, room, ref, created_at, place)
SELECT id, sender, recipient, gift_id, cnt, unit_price, total, room, ref, at, place FROM gen.g3 WHERE id > 1200000 AND id <= 1800000 ORDER BY id;
INSERT INTO gift_events (id, sender, recipient, gift_id, count, unit_price, total, room, ref, created_at, place)
SELECT id, sender, recipient, gift_id, cnt, unit_price, total, room, ref, at, place FROM gen.g3 WHERE id > 1800000 AND id <= 2400000 ORDER BY id;
INSERT INTO gift_events (id, sender, recipient, gift_id, count, unit_price, total, room, ref, created_at, place)
SELECT id, sender, recipient, gift_id, cnt, unit_price, total, room, ref, at, place FROM gen.g3 WHERE id > 2400000 AND id <= 3000000 ORDER BY id;
SELECT setval('gift_events_id_seq', (SELECT max(id) FROM gift_events));
