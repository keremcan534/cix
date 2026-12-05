SET synchronous_commit = off; SET work_mem = '512MB';
-- Calls (~50k): men call streamers; hot hosts 101..103 and hot chatters take the most. ~27k ended with paid minutes.
CREATE UNLOGGED TABLE gen.call AS
SELECT k AS id, p.caller_n, p.callee_n,
       CASE WHEN gen.h(k * 3) % 100 < 85 THEN 'call' ELSE 'match' END AS kind,
       CASE WHEN gen.h(k * 5) % 100 < 70 THEN 'voice' ELSE 'video' END AS mode,
       CASE WHEN gen.h(k * 7) % 100 < 55 THEN 'ended' WHEN gen.h(k * 7) % 100 < 80 THEN 'missed' WHEN gen.h(k * 7) % 100 < 92 THEN 'declined' ELSE 'cancelled' END AS status,
       1 + floor(15 * power((gen.h(k * 11) % 10000) / 10000.0, 3))::int AS minutes,
       NULL::timestamptz AS at
  FROM generate_series(1, 50000) k
  CROSS JOIN LATERAL (SELECT CASE WHEN gen.h(k) % 10 = 0 THEN 601 + gen.h(k * 13) % 50 ELSE gen.pick((gen.h(k * 17) % 1000000) / 1000000.0, 2) END AS caller_n,
                             CASE WHEN gen.h(k * 19) % 100 < 30 THEN 101 + floor(10 * power((gen.h(k * 23) % 10000) / 10000.0, 2))::int
                                  WHEN gen.h(k * 19) % 100 < 50 THEN 111 + gen.h(k * 23) % 10
                                  WHEN gen.h(k * 19) % 100 < 90 THEN 131 + gen.h(k * 23) % 470
                                  ELSE gen.pick((gen.h(k * 29) % 1000000) / 1000000.0, 2) END AS callee_n) p;
DELETE FROM gen.call c USING gen.u u WHERE (u.n = c.caller_n OR u.n = c.callee_n) AND (u.deleted OR c.caller_n = c.callee_n);
UPDATE gen.call c SET at = t.tmin + (now() - interval '10 minutes' - t.tmin) * sqrt((gen.h(c.id * 31) % 10000) / 10000.0)
  FROM (SELECT c2.id, greatest(a.created_at, b.created_at, now() - interval '330 days') AS tmin FROM gen.call c2 JOIN gen.u a ON a.n = c2.caller_n JOIN gen.u b ON b.n = c2.callee_n) t
 WHERE t.id = c.id;
CREATE UNLOGGED TABLE gen.call2 AS SELECT row_number() OVER (ORDER BY at) AS nid, c.*, c.callee_n BETWEEN 101 AND 600 AS paid FROM gen.call c;
INSERT INTO calls (id, kind, mode, caller, callee, payer, earner, price, free, max_seconds, status, end_reason, ended_by, ref, created_at, started_at, ended_at, minutes, coins, caller_seen, callee_seen, notice_at)
SELECT c.nid, c.kind, c.mode, a.id, b.id, CASE WHEN c.paid THEN a.id END, CASE WHEN c.paid THEN b.id END,
       CASE WHEN NOT c.paid THEN 0 WHEN c.mode = 'voice' THEN 300 ELSE 600 END, NOT c.paid, CASE WHEN NOT c.paid AND c.kind = 'match' THEN 180 END,
       c.status, CASE c.status WHEN 'ended' THEN 'hangup' WHEN 'missed' THEN 'timeout' END,
       CASE WHEN c.status = 'ended' THEN (CASE WHEN c.nid % 2 = 0 THEN a.id ELSE b.id END) WHEN c.status = 'declined' THEN b.id WHEN c.status = 'cancelled' THEN a.id END,
       CASE WHEN c.kind = 'match' THEN 'match-' || substr(md5('m' || c.nid), 1, 16) ELSE gen.ref('call' || c.nid) END,
       c.at, CASE WHEN c.status = 'ended' THEN c.at + interval '10 seconds' END,
       c.at + CASE WHEN c.status = 'ended' THEN c.minutes * interval '1 minute' ELSE interval '40 seconds' END,
       CASE WHEN c.status = 'ended' AND c.paid THEN c.minutes ELSE 0 END,
       CASE WHEN c.status = 'ended' AND c.paid THEN c.minutes * (CASE WHEN c.mode = 'voice' THEN 300 ELSE 600 END) ELSE 0 END,
       c.at + c.minutes * interval '1 minute', c.at + c.minutes * interval '1 minute',
       CASE WHEN c.status = 'ended' THEN c.at + c.minutes * interval '1 minute' + interval '5 seconds' END
  FROM gen.call2 c JOIN gen.u a ON a.n = c.caller_n JOIN gen.u b ON b.n = c.callee_n ORDER BY c.nid;
SELECT setval('calls_id_seq', (SELECT max(id) FROM calls));
-- Missed calls leave a line in the chat.
INSERT INTO messages (sender, recipient, body, ref, created_at, source)
SELECT k.caller, k.callee, '📞 Cevapsız ' || CASE k.mode WHEN 'voice' THEN 'sesli' ELSE 'görüntülü' END || ' arama', 'call:' || k.id, k.created_at + interval '40 seconds', 'call'
  FROM calls k WHERE k.status = 'missed' ORDER BY k.id;

-- Paid minutes: payer's coins, earner's diamonds (locked), paid_events, income.
CREATE UNLOGGED TABLE gen.minute AS
SELECT k.id AS call_id, m AS n, k.payer, k.earner, k.price, k.mode, k.kind, k.started_at + (m - 1) * interval '1 minute' AS at, cn.n AS earner_n
  FROM calls k CROSS JOIN LATERAL generate_series(1, k.minutes) m JOIN gen.u cn ON cn.id = k.earner
 WHERE k.status = 'ended' AND k.earner IS NOT NULL;
INSERT INTO gen.ls
SELECT payer, 'coin', -price, CASE mode WHEN 'voice' THEN 'Sesli' ELSE 'Görüntülü' END || ' ' || CASE kind WHEN 'match' THEN 'eşleşme' ELSE 'arama' END || ' · ' || n || '. dakika',
       'call:' || call_id || ':' || n, earner, at, 'jeton_noktasi', NULL,
       jsonb_build_object('oneOnOne', CASE WHEN kind = 'match' THEN 'match_' || mode ELSE mode || '_call' END, 'call', call_id, 'lots', jsonb_build_array(jsonb_build_object('lot', NULL, 'amount', price, 'channel', 'jeton_noktasi', 'lockHours', 24))), 0
  FROM gen.minute;
INSERT INTO gen.ls
SELECT earner, 'diamond', price, CASE mode WHEN 'voice' THEN 'Sesli' ELSE 'Görüntülü' END || ' ' || CASE kind WHEN 'match' THEN 'eşleşme' ELSE 'arama' END || ' · ' || n || '. dakika',
       'call:' || call_id || ':' || n || '-in', payer, at, 'jeton_noktasi', NULL, '{}'::jsonb, 1
  FROM gen.minute;
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT earner, payer, price, 'jeton_noktasi', at + interval '24 hours', NULL, NULL, 'active', 'call:' || call_id || ':' || n, at FROM gen.minute ORDER BY at;
INSERT INTO paid_events (kind, payer, earner, coins, call_id, ref, created_at)
SELECT CASE WHEN kind = 'match' THEN 'match_' || mode ELSE mode || '_call' END, payer, earner, price, call_id, 'call:' || call_id || ':' || n, at FROM gen.minute ORDER BY at;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT m.earner, 'call', 'call:' || m.call_id || ':' || m.n, m.price, m.at,
       CASE WHEN EXISTS (SELECT 1 FROM gen.am a WHERE a.streamer_n = m.earner_n AND a.joined_at <= m.at AND (a.ended_at IS NULL OR a.ended_at > m.at)) THEN 'done' ELSE 'no_agency' END, m.at
  FROM gen.minute m ORDER BY m.at;

-- Paid messages (holds): a quarter of ordinary people's messages to streamers.
CREATE UNLOGGED TABLE gen.hold AS
SELECT m.id AS message_id, m.sender_id AS payer, m.recipient_id AS earner, m.created_at AS at, rn.n AS earner_n,
       CASE WHEN m.created_at > now() - interval '1 day' THEN 'pending' WHEN gen.h(m.id * 3) % 100 < 63 THEN 'won' ELSE 'expired' END AS status
  FROM (SELECT x.id, x.sender AS sender_id, x.recipient AS recipient_id, x.created_at FROM messages x WHERE x.source IN ('manual', 'auto_opener') AND x.ref NOT LIKE 'gift:%') m
  JOIN gen.u rn ON rn.id = m.recipient_id AND rn.n BETWEEN 101 AND 600
  JOIN gen.u sn ON sn.id = m.sender_id AND sn.kind = 'user'
 WHERE gen.h(m.id * 7) % 4 = 0;
INSERT INTO message_holds (message_id, payer, earner, coins, held_lots, status, delivered_at, deadline_at, reply_id, replied_at, reply_source, returned, settled_at, ref)
SELECT message_id, payer, earner, 50, '[{"lot": null, "amount": 50, "channel": "jeton_noktasi", "lockHours": 24}]'::jsonb, status, at, at + interval '24 hours',
       NULL, CASE WHEN status = 'won' THEN at + interval '1 hour' END, CASE WHEN status = 'won' THEN 'manual' END,
       CASE WHEN status = 'expired' THEN 50 ELSE 0 END, CASE WHEN status = 'won' THEN at + interval '1 hour' WHEN status = 'expired' THEN at + interval '24 hours 1 minute' END,
       'msg:' || message_id
  FROM gen.hold ORDER BY message_id;
INSERT INTO gen.ls SELECT payer, 'coin', -50, 'Mesaj ücreti (cevap bekleniyor)', 'msg:' || message_id, earner, at, 'jeton_noktasi', NULL,
       jsonb_build_object('oneOnOne', 'message', 'message', message_id, 'held', true, 'lots', jsonb_build_array(jsonb_build_object('lot', NULL, 'amount', 50, 'channel', 'jeton_noktasi', 'lockHours', 24))), 0 FROM gen.hold;
INSERT INTO gen.ls SELECT earner, 'diamond', 50, 'Mesaj ücreti', 'msg:' || message_id || '-in', payer, at + interval '1 hour', 'jeton_noktasi', NULL, '{}'::jsonb, 1 FROM gen.hold WHERE status = 'won';
INSERT INTO gen.ls SELECT payer, 'coin', 50, 'Mesaj ücreti iade edildi', 'msg:' || message_id || ':iade', earner, at + interval '24 hours 1 minute', NULL, NULL, jsonb_build_object('message', message_id), 2 FROM gen.hold WHERE status = 'expired';
INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at)
SELECT earner, payer, 50, 'jeton_noktasi', at + interval '25 hours', NULL, NULL, 'active', 'msg:' || message_id, at + interval '1 hour' FROM gen.hold WHERE status = 'won' ORDER BY at;
INSERT INTO paid_events (kind, payer, earner, coins, message_id, ref, created_at)
SELECT 'message', payer, earner, 50, message_id, 'msg:' || message_id, at + interval '1 hour' FROM gen.hold WHERE status = 'won' ORDER BY at;
INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at, calc_status, created_at)
SELECT h.earner, 'message', 'msg:' || h.message_id, 50, h.at + interval '1 hour',
       CASE WHEN EXISTS (SELECT 1 FROM gen.am a WHERE a.streamer_n = h.earner_n AND a.joined_at <= h.at AND (a.ended_at IS NULL OR a.ended_at > h.at)) THEN 'done' ELSE 'no_agency' END, h.at + interval '1 hour'
  FROM gen.hold h WHERE h.status = 'won' ORDER BY h.at;

-- Withdrawals by hosts (diamonds out): ~20k, the hot hosts weekly; one pending request for ~300 streamers.
INSERT INTO withdrawals (user_id, diamonds, usd, method, holder, account, status, play, ref, note, decided_by, decided_at, ip, created_at)
SELECT u.id, w.d, round(w.d / 1000.0, 2), (ARRAY['iban','papara'])[1 + k % 2], 'Hesap Sahibi ' || u.n, 'TR' || lpad((u.n::bigint * 7919 % 1000000000000)::text, 24, '0'),
       CASE WHEN k % 20 = 0 THEN 'rejected' ELSE 'paid' END, false, gen.ref('wd' || k), '',
       (SELECT id FROM gen.u WHERE n = 4), w.at + interval '1 day', '176.' || (k % 250) || '.1.1', w.at
  FROM generate_series(1, 20000) k
  CROSS JOIN LATERAL (SELECT CASE WHEN k <= 5000 THEN 101 + k % 10 ELSE 131 + gen.h(k) % 470 END AS un) p
  JOIN gen.u u ON u.n = p.un
  CROSS JOIN LATERAL (SELECT (100000 + gen.h(k * 3) % 2000000)::bigint AS d, u.created_at + interval '30 days' + (now() - u.created_at - interval '32 days') * sqrt((gen.h(k * 5) % 10000) / 10000.0) AS at) w
 ORDER BY w.at;
INSERT INTO withdrawals (user_id, diamonds, usd, method, holder, account, status, play, ref, note, ip, created_at)
SELECT u.id, 150000, 150, 'iban', 'Hesap Sahibi ' || u.n, 'TR' || lpad((u.n::bigint * 7919 % 1000000000000)::text, 24, '0'), 'pending', false, gen.ref('wdp' || u.n), '', '176.1.1.1', now() - (u.n % 40) * interval '1 hour'
  FROM gen.u u WHERE u.n BETWEEN 101 AND 600 AND u.n % 5 <> 0 AND u.n % 3 = 0;
INSERT INTO gen.ls SELECT user_id, 'diamond', -diamonds, 'Para çekme talebi', ref, NULL, created_at, 'cekim', NULL, jsonb_build_object('withdrawal', id, 'usd', usd), 0 FROM withdrawals;
INSERT INTO gen.ls SELECT user_id, 'diamond', diamonds, 'Para çekme talebi reddedildi', ref || ':iade', NULL, decided_at, 'cekim', decided_by, jsonb_build_object('withdrawal', id), 1 FROM withdrawals WHERE status = 'rejected';
