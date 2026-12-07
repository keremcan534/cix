SET synchronous_commit = off; SET work_mem = '1GB';
-- Each account's coin lots (for the lots a spend used).
DROP TABLE IF EXISTS gen.ul;
CREATE UNLOGGED TABLE gen.ul AS SELECT user_id, array_agg(id ORDER BY id) AS lots FROM (SELECT user_id, id, row_number() OVER (PARTITION BY user_id ORDER BY id DESC) AS k FROM coin_lots WHERE channel NOT IN ('odul')) x WHERE k <= 40 GROUP BY user_id;
CREATE INDEX ON gen.ul (user_id);
ANALYZE gen.ul;
-- Parts of each paid gift: one lot, or two for a mixed spend.
DROP TABLE IF EXISTS gen.gp;
CREATE UNLOGGED TABLE gen.gp AS
SELECT g.id, g.sender, g.recipient, g.at, g.ref, g.total, g.cnt, g.gift_id, p.part,
       CASE WHEN g.channel = 'mixed' THEN (CASE p.part WHEN 1 THEN 'jeton_noktasi' ELSE 'google' END) ELSE g.channel END AS channel,
       CASE WHEN g.channel = 'mixed' THEN (CASE p.part WHEN 1 THEN g.total - g.total / 3 ELSE g.total / 3 END) ELSE g.total END AS amount,
       CASE WHEN ul.lots IS NULL THEN NULL ELSE ul.lots[1 + (gen.h(g.id * 3 + p.part) % cardinality(ul.lots))] END AS lot
  FROM gen.g3 g
  CROSS JOIN LATERAL generate_series(1, CASE WHEN g.channel = 'mixed' AND g.total >= 3 THEN 2 ELSE 1 END) p(part)
  LEFT JOIN gen.ul ul ON ul.user_id = g.sender
 WHERE g.total > 0;
DELETE FROM gen.gp WHERE amount <= 0;
CREATE INDEX ON gen.gp (id);
ANALYZE gen.gp;
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT p.recipient, p.sender, p.amount, CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
       p.at + make_interval(hours => CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END),
       p.id, p.lot, CASE WHEN gen.h(p.id * 11) % 500 = 0 THEN 'reversed' ELSE 'active' END, p.ref, p.at
  FROM gen.gp p WHERE p.id > 0 AND p.id <= 600000 ORDER BY p.id, p.part;
INSERT INTO gen.ls
SELECT g.sender, 'coin', -g.total, 'Hediye gönderildi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref, g.recipient, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL,
       jsonb_build_object('gift', g.id, 'lots', (SELECT jsonb_agg(jsonb_build_object('lot', p.lot, 'amount', p.amount, 'channel', CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
                                                                   'lockHours', CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END) ORDER BY p.part)
                                                 FROM gen.gp p WHERE p.id = g.id)), 0
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 0 AND g.id <= 600000;
INSERT INTO gen.ls
SELECT g.recipient, 'diamond', g.total, 'Hediye alındı: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref || '-in', g.sender, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL, jsonb_build_object('gift', g.id), 1
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 0 AND g.id <= 600000;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT g.recipient, 'gift', 'gift:' || g.id, g.total, g.at,
       CASE WHEN EXISTS (SELECT 1 FROM gen.am m WHERE m.streamer_n = g.recipient_n AND m.joined_at <= g.at AND (m.ended_at IS NULL OR m.ended_at > g.at)) THEN 'done' ELSE 'no_agency' END,
       g.at
  FROM gen.g3 g WHERE g.total > 0 AND g.id > 0 AND g.id <= 600000 ORDER BY g.id;
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT p.recipient, p.sender, p.amount, CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
       p.at + make_interval(hours => CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END),
       p.id, p.lot, CASE WHEN gen.h(p.id * 11) % 500 = 0 THEN 'reversed' ELSE 'active' END, p.ref, p.at
  FROM gen.gp p WHERE p.id > 600000 AND p.id <= 1200000 ORDER BY p.id, p.part;
INSERT INTO gen.ls
SELECT g.sender, 'coin', -g.total, 'Hediye gönderildi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref, g.recipient, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL,
       jsonb_build_object('gift', g.id, 'lots', (SELECT jsonb_agg(jsonb_build_object('lot', p.lot, 'amount', p.amount, 'channel', CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
                                                                   'lockHours', CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END) ORDER BY p.part)
                                                 FROM gen.gp p WHERE p.id = g.id)), 0
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 600000 AND g.id <= 1200000;
INSERT INTO gen.ls
SELECT g.recipient, 'diamond', g.total, 'Hediye alındı: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref || '-in', g.sender, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL, jsonb_build_object('gift', g.id), 1
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 600000 AND g.id <= 1200000;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT g.recipient, 'gift', 'gift:' || g.id, g.total, g.at,
       CASE WHEN EXISTS (SELECT 1 FROM gen.am m WHERE m.streamer_n = g.recipient_n AND m.joined_at <= g.at AND (m.ended_at IS NULL OR m.ended_at > g.at)) THEN 'done' ELSE 'no_agency' END,
       g.at
  FROM gen.g3 g WHERE g.total > 0 AND g.id > 600000 AND g.id <= 1200000 ORDER BY g.id;
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT p.recipient, p.sender, p.amount, CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
       p.at + make_interval(hours => CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END),
       p.id, p.lot, CASE WHEN gen.h(p.id * 11) % 500 = 0 THEN 'reversed' ELSE 'active' END, p.ref, p.at
  FROM gen.gp p WHERE p.id > 1200000 AND p.id <= 1800000 ORDER BY p.id, p.part;
INSERT INTO gen.ls
SELECT g.sender, 'coin', -g.total, 'Hediye gönderildi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref, g.recipient, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL,
       jsonb_build_object('gift', g.id, 'lots', (SELECT jsonb_agg(jsonb_build_object('lot', p.lot, 'amount', p.amount, 'channel', CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
                                                                   'lockHours', CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END) ORDER BY p.part)
                                                 FROM gen.gp p WHERE p.id = g.id)), 0
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 1200000 AND g.id <= 1800000;
INSERT INTO gen.ls
SELECT g.recipient, 'diamond', g.total, 'Hediye alındı: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref || '-in', g.sender, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL, jsonb_build_object('gift', g.id), 1
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 1200000 AND g.id <= 1800000;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT g.recipient, 'gift', 'gift:' || g.id, g.total, g.at,
       CASE WHEN EXISTS (SELECT 1 FROM gen.am m WHERE m.streamer_n = g.recipient_n AND m.joined_at <= g.at AND (m.ended_at IS NULL OR m.ended_at > g.at)) THEN 'done' ELSE 'no_agency' END,
       g.at
  FROM gen.g3 g WHERE g.total > 0 AND g.id > 1200000 AND g.id <= 1800000 ORDER BY g.id;
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT p.recipient, p.sender, p.amount, CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
       p.at + make_interval(hours => CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END),
       p.id, p.lot, CASE WHEN gen.h(p.id * 11) % 500 = 0 THEN 'reversed' ELSE 'active' END, p.ref, p.at
  FROM gen.gp p WHERE p.id > 1800000 AND p.id <= 2400000 ORDER BY p.id, p.part;
INSERT INTO gen.ls
SELECT g.sender, 'coin', -g.total, 'Hediye gönderildi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref, g.recipient, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL,
       jsonb_build_object('gift', g.id, 'lots', (SELECT jsonb_agg(jsonb_build_object('lot', p.lot, 'amount', p.amount, 'channel', CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
                                                                   'lockHours', CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END) ORDER BY p.part)
                                                 FROM gen.gp p WHERE p.id = g.id)), 0
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 1800000 AND g.id <= 2400000;
INSERT INTO gen.ls
SELECT g.recipient, 'diamond', g.total, 'Hediye alındı: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref || '-in', g.sender, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL, jsonb_build_object('gift', g.id), 1
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 1800000 AND g.id <= 2400000;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT g.recipient, 'gift', 'gift:' || g.id, g.total, g.at,
       CASE WHEN EXISTS (SELECT 1 FROM gen.am m WHERE m.streamer_n = g.recipient_n AND m.joined_at <= g.at AND (m.ended_at IS NULL OR m.ended_at > g.at)) THEN 'done' ELSE 'no_agency' END,
       g.at
  FROM gen.g3 g WHERE g.total > 0 AND g.id > 1800000 AND g.id <= 2400000 ORDER BY g.id;
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT p.recipient, p.sender, p.amount, CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
       p.at + make_interval(hours => CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END),
       p.id, p.lot, CASE WHEN gen.h(p.id * 11) % 500 = 0 THEN 'reversed' ELSE 'active' END, p.ref, p.at
  FROM gen.gp p WHERE p.id > 2400000 AND p.id <= 3000000 ORDER BY p.id, p.part;
INSERT INTO gen.ls
SELECT g.sender, 'coin', -g.total, 'Hediye gönderildi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref, g.recipient, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL,
       jsonb_build_object('gift', g.id, 'lots', (SELECT jsonb_agg(jsonb_build_object('lot', p.lot, 'amount', p.amount, 'channel', CASE WHEN p.lot IS NULL THEN 'legacy' ELSE p.channel END,
                                                                   'lockHours', CASE WHEN p.channel IN ('jeton_noktasi','toptan','bozdurma','cevir') THEN 24 ELSE 168 END) ORDER BY p.part)
                                                 FROM gen.gp p WHERE p.id = g.id)), 0
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 2400000 AND g.id <= 3000000;
INSERT INTO gen.ls
SELECT g.recipient, 'diamond', g.total, 'Hediye alındı: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, g.ref || '-in', g.sender, g.at,
       CASE WHEN g.channel = 'mixed' THEN 'mixed' ELSE g.channel END, NULL, jsonb_build_object('gift', g.id), 1
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id WHERE g.total > 0 AND g.id > 2400000 AND g.id <= 3000000;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT g.recipient, 'gift', 'gift:' || g.id, g.total, g.at,
       CASE WHEN EXISTS (SELECT 1 FROM gen.am m WHERE m.streamer_n = g.recipient_n AND m.joined_at <= g.at AND (m.ended_at IS NULL OR m.ended_at > g.at)) THEN 'done' ELSE 'no_agency' END,
       g.at
  FROM gen.g3 g WHERE g.total > 0 AND g.id > 2400000 AND g.id <= 3000000 ORDER BY g.id;
