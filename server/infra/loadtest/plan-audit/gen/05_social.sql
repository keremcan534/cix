SET synchronous_commit = off; SET work_mem = '1GB';
-- Follows: 20 hot followees (hot hosts 101..110 and 121..130) with 33k..165k followers each, then ~500k ordinary follows.
CREATE TABLE gen.hf AS
SELECT j, CASE WHEN j <= 10 THEN 100 + j ELSE 110 + j END AS n, f AS want
  FROM unnest(ARRAY[165,154,143,132,121,110,104,99,93,88,82,77,71,66,60,55,49,44,38,33]) WITH ORDINALITY x(f, j);
INSERT INTO follows (follower, followee, created_at)
SELECT a.id, b.id, greatest(a.created_at, b.created_at) + (now() - greatest(a.created_at, b.created_at)) * sqrt((gen.h(a.n * 977 + h.j) % 10000) / 10000.0)
  FROM gen.hf h JOIN gen.u b ON b.n = h.n
  JOIN gen.u a ON a.n > 100 AND NOT a.deleted AND a.n <> h.n AND gen.h(a.n * 131 + h.j * 7) % 200000 < h.want * 1000;
-- Big fans follow every hot host and many streamers.
INSERT INTO follows (follower, followee, created_at)
SELECT a.id, b.id, greatest(a.created_at, b.created_at) + interval '1 day'
  FROM gen.u a JOIN gen.u b ON b.n BETWEEN 101 AND 600 AND (b.n <= 130 OR gen.h(a.n * 7 + b.n) % 3 = 0)
 WHERE a.kind = 'bigfan'
ON CONFLICT DO NOTHING;
-- Ordinary follows.
INSERT INTO follows (follower, followee, created_at)
SELECT a.id, b.id, greatest(a.created_at, b.created_at) + (now() - greatest(a.created_at, b.created_at)) * sqrt(random())
  FROM generate_series(1, 560000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 2) AS fn,
                             CASE WHEN gen.h(k * 5) % 100 < 50 THEN 131 + floor(470 * power((gen.h(k * 7) % 10000) / 10000.0, 2))::int
                                  WHEN gen.h(k * 5) % 100 < 62 THEN 111 + gen.h(k * 7) % 10
                                  ELSE gen.pick((gen.h(k * 11) % 1000000) / 1000000.0, 2) END AS tn) p
  JOIN gen.u a ON a.n = p.fn JOIN gen.u b ON b.n = p.tn
 WHERE a.n <> b.n AND NOT b.deleted
ON CONFLICT DO NOTHING;

-- Blocks (~100k): hot chatters and streamers are blocked far more often; one account blocks thousands.
INSERT INTO blocks (blocker, blocked, created_at)
SELECT a.id, b.id, greatest(a.created_at, b.created_at) + (now() - greatest(a.created_at, b.created_at)) * random()
  FROM generate_series(1, 100000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(k * 13) % 1000000) / 1000000.0, 1.6) AS fn,
                             CASE WHEN gen.h(k * 17) % 100 < 30 THEN 111 + gen.h(k * 19) % 10
                                  WHEN gen.h(k * 17) % 100 < 50 THEN 131 + gen.h(k * 19) % 470
                                  ELSE gen.pick((gen.h(k * 23) % 1000000) / 1000000.0, 2) END AS tn) p
  JOIN gen.u a ON a.n = p.fn JOIN gen.u b ON b.n = p.tn
 WHERE a.n <> b.n
ON CONFLICT DO NOTHING;
INSERT INTO blocks (blocker, blocked, created_at)
SELECT a.id, b.id, now() - (k % 200) * interval '1 day'
  FROM generate_series(1, 3000) k JOIN gen.u a ON a.n = 1001 JOIN gen.u b ON b.n = 2000 + k * 37
 WHERE NOT b.deleted
ON CONFLICT DO NOTHING;

-- Profile visits (~300k): hot accounts are looked at by tens of thousands.
INSERT INTO profile_visits (owner_id, visitor_id, visits, last_at, notified_at)
SELECT b.id, a.id, 1 + gen.h(k) % 12, greatest(a.created_at, b.created_at) + (now() - greatest(a.created_at, b.created_at)) * sqrt(random()), NULL
  FROM generate_series(1, 330000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(k * 29) % 1000000) / 1000000.0, 1.5) AS vn,
                             CASE WHEN gen.h(k * 31) % 100 < 45 THEN 101 + floor(30 * power((gen.h(k * 37) % 10000) / 10000.0, 1.5))::int
                                  WHEN gen.h(k * 31) % 100 < 70 THEN 131 + gen.h(k * 37) % 470
                                  ELSE gen.pick((gen.h(k * 41) % 1000000) / 1000000.0, 2) END AS on_) p
  JOIN gen.u a ON a.n = p.vn JOIN gen.u b ON b.n = p.on_
 WHERE a.n <> b.n AND NOT a.deleted AND NOT b.deleted
ON CONFLICT DO NOTHING;
UPDATE profile_visits SET notified_at = last_at WHERE gen.h(hashtext(visitor_id::text)) % 3 = 0;

-- Messages (~2M): hot chatters send 90k each and receive 45k each; gift lines from chat gifts; big fans and hot hosts; the rest spread.
CREATE TABLE gen.body AS SELECT ord::int AS i, x AS body FROM unnest(ARRAY['Merhaba 😊','Nasılsın?','Selam, odana geldim','Çok güzelsin','Ne yapıyorsun?','Akşam odada olacak mısın?','Teşekkür ederim 🌹','Hediye için çok teşekkürler','Görüşürüz','Bugün çok yoğundum','Haha 😂','Seni dinlemek çok keyifli','Sesin çok güzel','Hangi şehirdesin?','İyi geceler 🌙','Günaydın ☀️','Neden cevap vermiyorsun?','Tamam','Olur','Bekliyorum']) WITH ORDINALITY t(x, ord);
DROP TABLE IF EXISTS gen.ms;
CREATE UNLOGGED TABLE gen.ms (sender_n int, recipient_n int, at timestamptz, source text, template_no smallint, body text, ref text, kind char);
-- M1: hot chatters' messages (automatic openers to many men, and their own).
INSERT INTO gen.ms
SELECT s, r.rn, NULL, CASE WHEN x < 55 THEN 'auto_streamer' WHEN x < 90 THEN 'manual' ELSE 'quick_reply' END,
       CASE WHEN x < 55 THEN 1 + x % 10 END, NULL, NULL, '1'
  FROM generate_series(111, 120) s CROSS JOIN generate_series(1, 90000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(s * 1000003 + k) % 1000000) / 1000000.0, 1.3) AS rn, gen.h(s * 7 + k * 3) % 100 AS x) r;
-- M2: messages to hot chatters.
INSERT INTO gen.ms
SELECT r.sn, s, NULL, CASE WHEN gen.h(k * 5 + s) % 100 < 85 THEN 'manual' ELSE 'auto_opener' END, NULL, NULL, NULL, '2'
  FROM generate_series(111, 120) s CROSS JOIN generate_series(1, 45000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(s * 2000003 + k) % 1000000) / 1000000.0, 2) AS sn) r;
-- M3: big fans and hot hosts talk (60k, both ways).
INSERT INTO gen.ms
SELECT CASE WHEN k % 2 = 0 THEN f ELSE h END, CASE WHEN k % 2 = 0 THEN h ELSE f END, NULL, 'manual', NULL, NULL, NULL, '3'
  FROM generate_series(1, 60000) k CROSS JOIN LATERAL (SELECT 601 + gen.h(k * 3) % 50 AS f, 101 + gen.h(k * 7) % 10 AS h) p;
-- M4: everyone else (~330k).
INSERT INTO gen.ms
SELECT p.sn, p.rn, NULL, 'manual', NULL, NULL, NULL, '4'
  FROM generate_series(1, 330000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(k * 43) % 1000000) / 1000000.0, 2.5) AS sn,
                             CASE WHEN gen.h(k * 47) % 100 < 40 THEN 131 + gen.h(k * 53) % 470 ELSE gen.pick((gen.h(k * 59) % 1000000) / 1000000.0, 2.5) END AS rn) p;
DELETE FROM gen.ms WHERE sender_n = recipient_n;
-- Deleted accounts' messages are erased with them.
DELETE FROM gen.ms m USING gen.u u WHERE (u.n = m.sender_n OR u.n = m.recipient_n) AND u.deleted;
UPDATE gen.ms m SET at = t.tmin + (now() - t.tmin) * sqrt(random()) + (0 * m.sender_n) * interval '1 s'
  FROM (SELECT ms.ctid AS c, greatest(a.created_at, b.created_at, now() - interval '400 days') AS tmin FROM gen.ms ms JOIN gen.u a ON a.n = ms.sender_n JOIN gen.u b ON b.n = ms.recipient_n) t
 WHERE t.c = m.ctid;
-- M5: gift lines in chats (one per gift sent from a chat), at the gift's moment.
INSERT INTO gen.ms
SELECT g.sender_n, g.recipient_n, g.at, 'manual', NULL, 'Hediye gönderdi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, 'gift:' || g.ref, '5'
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id JOIN gen.u a ON a.n = g.sender_n JOIN gen.u b ON b.n = g.recipient_n
 WHERE g.place = 'chat' AND NOT a.deleted AND NOT b.deleted
UNION ALL
SELECT g.sender_n, g.recipient_n, g.at, 'manual', NULL, 'Hediye gönderdi: Günün Gülü', 'gift:' || g.ref, '5'
  FROM gen.g3 g JOIN gen.u a ON a.n = g.sender_n JOIN gen.u b ON b.n = g.recipient_n
 WHERE g.place = 'chat' AND g.gift_id = 'a1' AND NOT a.deleted AND NOT b.deleted;
CREATE UNLOGGED TABLE gen.m2 AS SELECT row_number() OVER (ORDER BY at) AS id, * FROM gen.ms;
CREATE INDEX ON gen.m2 (id);
ANALYZE gen.m2;
SELECT setval('messages_id_seq', 1, false);
INSERT INTO messages (id, sender, recipient, body, ref, created_at, read_at, image_url, source, template_no, retracted_at, paid_price, paid_until)
SELECT m.id, a.id, b.id,
       coalesce(m.body, CASE WHEN m.source = 'auto_streamer' THEN 'Merhaba, odama beklerim 💕 (' || m.template_no || ')' ELSE (SELECT body FROM gen.body WHERE i = 1 + gen.h(m.id) % 20) END),
       coalesce(m.ref, gen.ref('m' || m.id)), m.at,
       CASE WHEN m.at > now() - interval '3 days' THEN (CASE WHEN gen.h(m.id * 3) % 2 = 0 THEN m.at + interval '5 minutes' END)
            WHEN m.source = 'auto_streamer' THEN (CASE WHEN gen.h(m.id * 3) % 10 < 6 THEN m.at + interval '2 hours' END)
            WHEN gen.h(m.id * 3) % 100 < 96 THEN m.at + (gen.h(m.id * 5) % 7200) * interval '1 second' END,
       CASE WHEN m.kind IN ('1','3','4') AND gen.h(m.id * 7) % 25 = 0 THEN '/media/chat/' || m.id || '.jpg' END,
       m.source, m.template_no,
       CASE WHEN gen.h(m.id * 11) % 300 = 0 THEN m.at + interval '1 minute' END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN 500 END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN m.at + interval '7 days' END
  FROM gen.m2 m JOIN gen.u a ON a.n = m.sender_n JOIN gen.u b ON b.n = m.recipient_n
 WHERE m.id > 0 AND m.id <= 600000 ORDER BY m.id;
INSERT INTO messages (id, sender, recipient, body, ref, created_at, read_at, image_url, source, template_no, retracted_at, paid_price, paid_until)
SELECT m.id, a.id, b.id,
       coalesce(m.body, CASE WHEN m.source = 'auto_streamer' THEN 'Merhaba, odama beklerim 💕 (' || m.template_no || ')' ELSE (SELECT body FROM gen.body WHERE i = 1 + gen.h(m.id) % 20) END),
       coalesce(m.ref, gen.ref('m' || m.id)), m.at,
       CASE WHEN m.at > now() - interval '3 days' THEN (CASE WHEN gen.h(m.id * 3) % 2 = 0 THEN m.at + interval '5 minutes' END)
            WHEN m.source = 'auto_streamer' THEN (CASE WHEN gen.h(m.id * 3) % 10 < 6 THEN m.at + interval '2 hours' END)
            WHEN gen.h(m.id * 3) % 100 < 96 THEN m.at + (gen.h(m.id * 5) % 7200) * interval '1 second' END,
       CASE WHEN m.kind IN ('1','3','4') AND gen.h(m.id * 7) % 25 = 0 THEN '/media/chat/' || m.id || '.jpg' END,
       m.source, m.template_no,
       CASE WHEN gen.h(m.id * 11) % 300 = 0 THEN m.at + interval '1 minute' END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN 500 END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN m.at + interval '7 days' END
  FROM gen.m2 m JOIN gen.u a ON a.n = m.sender_n JOIN gen.u b ON b.n = m.recipient_n
 WHERE m.id > 600000 AND m.id <= 1200000 ORDER BY m.id;
INSERT INTO messages (id, sender, recipient, body, ref, created_at, read_at, image_url, source, template_no, retracted_at, paid_price, paid_until)
SELECT m.id, a.id, b.id,
       coalesce(m.body, CASE WHEN m.source = 'auto_streamer' THEN 'Merhaba, odama beklerim 💕 (' || m.template_no || ')' ELSE (SELECT body FROM gen.body WHERE i = 1 + gen.h(m.id) % 20) END),
       coalesce(m.ref, gen.ref('m' || m.id)), m.at,
       CASE WHEN m.at > now() - interval '3 days' THEN (CASE WHEN gen.h(m.id * 3) % 2 = 0 THEN m.at + interval '5 minutes' END)
            WHEN m.source = 'auto_streamer' THEN (CASE WHEN gen.h(m.id * 3) % 10 < 6 THEN m.at + interval '2 hours' END)
            WHEN gen.h(m.id * 3) % 100 < 96 THEN m.at + (gen.h(m.id * 5) % 7200) * interval '1 second' END,
       CASE WHEN m.kind IN ('1','3','4') AND gen.h(m.id * 7) % 25 = 0 THEN '/media/chat/' || m.id || '.jpg' END,
       m.source, m.template_no,
       CASE WHEN gen.h(m.id * 11) % 300 = 0 THEN m.at + interval '1 minute' END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN 500 END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN m.at + interval '7 days' END
  FROM gen.m2 m JOIN gen.u a ON a.n = m.sender_n JOIN gen.u b ON b.n = m.recipient_n
 WHERE m.id > 1200000 AND m.id <= 1800000 ORDER BY m.id;
INSERT INTO messages (id, sender, recipient, body, ref, created_at, read_at, image_url, source, template_no, retracted_at, paid_price, paid_until)
SELECT m.id, a.id, b.id,
       coalesce(m.body, CASE WHEN m.source = 'auto_streamer' THEN 'Merhaba, odama beklerim 💕 (' || m.template_no || ')' ELSE (SELECT body FROM gen.body WHERE i = 1 + gen.h(m.id) % 20) END),
       coalesce(m.ref, gen.ref('m' || m.id)), m.at,
       CASE WHEN m.at > now() - interval '3 days' THEN (CASE WHEN gen.h(m.id * 3) % 2 = 0 THEN m.at + interval '5 minutes' END)
            WHEN m.source = 'auto_streamer' THEN (CASE WHEN gen.h(m.id * 3) % 10 < 6 THEN m.at + interval '2 hours' END)
            WHEN gen.h(m.id * 3) % 100 < 96 THEN m.at + (gen.h(m.id * 5) % 7200) * interval '1 second' END,
       CASE WHEN m.kind IN ('1','3','4') AND gen.h(m.id * 7) % 25 = 0 THEN '/media/chat/' || m.id || '.jpg' END,
       m.source, m.template_no,
       CASE WHEN gen.h(m.id * 11) % 300 = 0 THEN m.at + interval '1 minute' END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN 500 END,
       CASE WHEN m.kind = '1' AND m.source = 'manual' AND gen.h(m.id * 7) % 25 = 0 AND gen.h(m.id * 13) % 5 = 0 THEN m.at + interval '7 days' END
  FROM gen.m2 m JOIN gen.u a ON a.n = m.sender_n JOIN gen.u b ON b.n = m.recipient_n
 WHERE m.id > 1800000 AND m.id <= 2400000 ORDER BY m.id;
SELECT setval('messages_id_seq', (SELECT max(id) FROM messages));

-- Moments (~200k): hot accounts post a lot; likes (~2M) and comments (~500k) pile on top authors.
CREATE UNLOGGED TABLE gen.mo AS
SELECT row_number() OVER (ORDER BY t.at) AS id, x.author_n, t.at, x.base
  FROM (SELECT CASE WHEN k <= 60000 THEN 101 + k % 30 WHEN k <= 154000 THEN 131 + k % 470 ELSE gen.pick((gen.h(k * 61) % 1000000) / 1000000.0, 2) END AS author_n,
               CASE WHEN k <= 60000 THEN 25 WHEN k <= 154000 THEN 4 ELSE 2.5 END AS base, k
          FROM generate_series(1, 200000) k) x
  JOIN gen.u u ON u.n = x.author_n
  CROSS JOIN LATERAL (SELECT u.created_at + (now() - u.created_at) * sqrt((gen.h(x.k * 67) % 10000) / 10000.0) AS at) t
 WHERE NOT u.deleted;
INSERT INTO moments (id, author, body, image_url, topic, ref, created_at, deleted_at, removed_by)
SELECT m.id, u.id, (SELECT body FROM gen.body WHERE i = 1 + gen.h(m.id * 3) % 20),
       CASE WHEN gen.h(m.id * 5) % 10 < 7 THEN '/media/moments/' || m.id || '.jpg' END,
       CASE WHEN gen.h(m.id * 7) % 4 = 0 THEN (ARRAY['muzik','gunaydin','oda','ask','dertlesme'])[1 + gen.h(m.id * 11) % 5] END,
       gen.ref('mo' || m.id), m.at,
       CASE WHEN gen.h(m.id * 13) % 33 = 0 THEN m.at + interval '1 day' END,
       CASE WHEN gen.h(m.id * 13) % 330 = 0 THEN (SELECT id FROM gen.u WHERE n = 9) END
  FROM gen.mo m JOIN gen.u u ON u.n = m.author_n ORDER BY m.id;
SELECT setval('moments_id_seq', (SELECT max(id) FROM moments));
-- Likes per moment: the author's base times a heavy tail (a few go viral), capped at 6.000.
CREATE UNLOGGED TABLE gen.ml AS
SELECT m.id, m.author_n, m.at, least(6000, floor(m.base * 0.5 * power(greatest((gen.h(m.id * 17) % 100000) / 100000.0, 0.00001), -0.5)))::int AS likes FROM gen.mo m;
INSERT INTO moment_likes (moment, user_id, created_at)
SELECT l.id, u.id, l.at + (now() - l.at) * power((gen.h(l.id * 1000 + k) % 10000) / 10000.0, 4)
  FROM gen.ml l CROSS JOIN LATERAL generate_series(1, l.likes) k
  JOIN gen.u u ON u.n = gen.pick((gen.h(l.id * 7919 + k * 31) % 1000000) / 1000000.0, 1.7)
 WHERE l.at < now()
ON CONFLICT DO NOTHING;
INSERT INTO moment_comments (moment, author, body, ref, created_at, deleted_at)
SELECT l.id, u.id, (SELECT body FROM gen.body WHERE i = 1 + gen.h(l.id * 3 + k) % 20), gen.ref('mc' || l.id || '-' || k),
       l.at + (now() - l.at) * power((gen.h(l.id * 999 + k) % 10000) / 10000.0, 4),
       CASE WHEN gen.h(l.id * 77 + k) % 50 = 0 THEN now() - interval '1 day' END
  FROM gen.ml l CROSS JOIN LATERAL generate_series(1, l.likes / 4 + CASE WHEN gen.h(l.id) % 3 = 0 THEN 1 ELSE 0 END) k
  JOIN gen.u u ON u.n = gen.pick((gen.h(l.id * 7907 + k * 37) % 1000000) / 1000000.0, 1.7)
ORDER BY 5;
INSERT INTO moment_comment_likes (comment, user_id, created_at)
SELECT c.id, u.id, c.created_at + interval '1 hour'
  FROM moment_comments c CROSS JOIN LATERAL generate_series(1, gen.h(c.id) % 3) k
  JOIN gen.u u ON u.n = gen.pick((gen.h(c.id * 31 + k) % 1000000) / 1000000.0, 2)
ON CONFLICT DO NOTHING;
