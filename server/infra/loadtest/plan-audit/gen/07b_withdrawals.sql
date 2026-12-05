SET synchronous_commit = off; SET work_mem = '512MB';
-- Withdrawals by hosts (diamonds out): ~20k, the hot hosts weekly; one pending request for ~300 streamers.
INSERT INTO withdrawals (user_id, diamonds, usd, method, holder, account, status, play, ref, note, decided_by, decided_at, ip, created_at)
SELECT u.id, w.d, round(w.d / 1000.0, 2), (ARRAY['iban','other'])[1 + k % 2], 'Hesap Sahibi ' || u.n, 'TR' || lpad((u.n::bigint * 7919 % 1000000000000)::text, 24, '0'),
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
