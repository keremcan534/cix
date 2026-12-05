SET synchronous_commit = off; SET work_mem = '1GB';
-- M5: gift lines in chats (one per gift sent from a chat), at the gift's moment.
INSERT INTO gen.ms
SELECT g.sender_n, g.recipient_n, g.at, 'manual', NULL::smallint, 'Hediye gönderdi: ' || gf.name || CASE WHEN g.cnt > 1 THEN ' ×' || g.cnt ELSE '' END, 'gift:' || g.ref, '5'
  FROM gen.g3 g JOIN gen.gift gf ON gf.id = g.gift_id JOIN gen.u a ON a.n = g.sender_n JOIN gen.u b ON b.n = g.recipient_n
 WHERE g.place = 'chat' AND NOT a.deleted AND NOT b.deleted
UNION ALL
SELECT g.sender_n, g.recipient_n, g.at, 'manual', NULL::smallint, 'Hediye gönderdi: Günün Gülü', 'gift:' || g.ref, '5'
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
