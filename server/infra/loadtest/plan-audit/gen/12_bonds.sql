SET synchronous_commit = off; SET work_mem = '512MB';
-- Bonds (~60k): couples and other kinds; hot hosts hold thousands.
CREATE UNLOGGED TABLE gen.bond AS
SELECT row_number() OVER (ORDER BY t.at) AS id, p.*, t.at FROM (
  SELECT k, CASE WHEN gen.h(k) % 100 < 25 THEN 101 + floor(30 * power((gen.h(k * 3) % 10000) / 10000.0, 1.5))::int WHEN gen.h(k) % 100 < 45 THEN 131 + gen.h(k * 3) % 470 ELSE gen.pick((gen.h(k * 5) % 1000000) / 1000000.0, 2) END AS b_n,
         CASE WHEN gen.h(k * 7) % 10 = 0 THEN 601 + gen.h(k * 11) % 50 ELSE gen.pick((gen.h(k * 13) % 1000000) / 1000000.0, 2) END AS a_n,
         (ARRAY['cift','cift','cift','cift','kardes','baci','agabey','abla','yenge','enishte','kanka','kanka'])[1 + gen.h(k * 17) % 12] AS kind,
         (ARRAY['active','active','active','ended','ended','expired','expired','refused','withdrawn','pending'])[1 + gen.h(k * 19) % 10] AS status
    FROM generate_series(1, 62000) k) p
  JOIN gen.u ua ON ua.n = p.a_n JOIN gen.u ub ON ub.n = p.b_n
  CROSS JOIN LATERAL (SELECT greatest(ua.created_at, ub.created_at) + (now() - greatest(ua.created_at, ub.created_at)) * sqrt((gen.h(p.k * 23) % 10000) / 10000.0) AS at) t
 WHERE p.a_n <> p.b_n AND NOT ua.deleted AND NOT ub.deleted;
-- One active and one pending bond per pair at most; pending ones are recent.
DELETE FROM gen.bond b USING (SELECT id, row_number() OVER (PARTITION BY least(a_n, b_n), greatest(a_n, b_n), status ORDER BY id) AS r FROM gen.bond WHERE status IN ('active','pending')) d WHERE d.id = b.id AND d.r > 1;
UPDATE gen.bond SET at = now() - (id % 60) * interval '1 hour' WHERE status = 'pending';
INSERT INTO bonds (id, a, b, pair_lo, pair_hi, kind, status, held_coins, held_lots, gift_coins, talk_points, talk_day, talk_today, ref, created_at, expires_at, accepted_at, ended_at, ended_by,
                   points_lost, gift_day, level, level_said, end_reason, proposal_gift, xp, heart_level)
SELECT b.id, ua.id, ub.id, least(ua.id, ub.id), greatest(ua.id, ub.id), b.kind, b.status, 999 + (b.id % 10) * 1000, '[]'::jsonb,
       CASE WHEN b.status IN ('active','ended') THEN gen.h(b.id) % 5000000 ELSE 0 END, gen.h(b.id * 3) % 20000, current_date - (b.id % 30)::int, 0, gen.ref('bond' || b.id), b.at,
       b.at + interval '3 days', CASE WHEN b.status IN ('active','ended') THEN b.at + interval '1 hour' END,
       CASE WHEN b.status IN ('ended','expired','refused','withdrawn') THEN b.at + interval '3 days' + (gen.h(b.id) % 100) * interval '1 day' END,
       CASE WHEN b.status = 'ended' THEN ua.id END, 0, CASE WHEN b.status = 'active' THEN current_date - (b.id % 20)::int END,
       CASE WHEN b.status = 'active' THEN 1 + gen.h(b.id * 5) % 15 ELSE 1 END, 1,
       CASE WHEN b.status = 'ended' THEN (ARRAY['idle','gone','block','upgrade'])[1 + b.id % 4] END,
       'c' || (1 + b.id % 13), CASE WHEN b.status = 'active' THEN gen.h(b.id * 7) % 100000 ELSE 0 END, 1
  FROM gen.bond b JOIN gen.u ua ON ua.n = b.a_n JOIN gen.u ub ON ub.n = b.b_n
 ORDER BY b.id;
SELECT setval('bonds_id_seq', (SELECT max(id) FROM bonds));
-- Couples: each person in at most one relationship (as the server assigns them).
SELECT relationship_assign();
INSERT INTO relationship_days (bond_id, day, visit_a, visit_b, msg_a, msg_b, room_sec, voice_sec, gift_coins, act_a, act_b, xp, xp_visit, xp_chat, tasks)
SELECT m.bond_id, d::date, true, gen.h(m.bond_id + d::date - date '2026-01-01') % 3 > 0, gen.h(m.bond_id * 3) % 40, gen.h(m.bond_id * 5) % 40, gen.h(m.bond_id) % 3600, gen.h(m.bond_id * 7) % 1800,
       gen.h(m.bond_id * 11) % 5000, true, true, 50, 10, 20, gen.h(m.bond_id) % 4
  FROM (SELECT DISTINCT bond_id, since FROM relationship_members) m
  CROSS JOIN generate_series(current_date - 120, current_date, interval '1 day') d
 WHERE d >= m.since AND gen.h(m.bond_id * 1000 + extract(doy FROM d)::int) % 100 < 65;
INSERT INTO relationship_xp_events (bond_id, source, source_key, by_a, amount, granted, day, note, created_at, applied_at)
SELECT r.bond_id, (ARRAY['visit','chat','room','voice','gift'])[1 + k], (ARRAY['visit','chat','room','voice','gift'])[1 + k] || ':' || r.day, k % 2 = 0, 10 + k * 5, 10 + k * 5, r.day, NULL,
       r.day + interval '20 hours', r.day + interval '20 hours 5 minutes'
  FROM relationship_days r CROSS JOIN generate_series(0, 2) k ORDER BY r.day;
INSERT INTO relationship_memories (bond_id, kind, by_a, body, cover, data, approved_at, ref, created_at)
SELECT m.bond_id, CASE WHEN k = 1 THEN 'start' ELSE 'text' END, CASE WHEN k = 1 THEN NULL ELSE k % 2 = 0 END, CASE WHEN k = 1 THEN NULL ELSE 'Güzel bir gündü 💕' END, 'gul', '{}'::jsonb,
       m.since + k * interval '3 days', 'mem:' || m.bond_id || ':' || k, m.since + k * interval '3 days'
  FROM (SELECT DISTINCT bond_id, since FROM relationship_members) m CROSS JOIN LATERAL generate_series(1, 1 + gen.h(m.bond_id) % 8) k
 WHERE m.since + k * interval '3 days' < now();
INSERT INTO relationship_task_done (bond_id, task, period, done_at)
SELECT r.bond_id, 'daily-chat', r.day, r.day + interval '21 hours' FROM relationship_days r WHERE r.tasks > 0;
INSERT INTO relationship_rank_closings (board, period_start, closed_at, couples, awards)
SELECT 'week', w::date, w + interval '7 days', 1000, 3 FROM generate_series(date_trunc('week', now() - interval '20 weeks'), date_trunc('week', now() - interval '1 week'), interval '1 week') w
ON CONFLICT DO NOTHING;
INSERT INTO relationship_rank_results (board, period_start, rank, bond_id, score, parts)
SELECT c.board, c.period_start, x.rk, x.bond_id, 1000 - x.rk, '{}'::jsonb
  FROM relationship_rank_closings c CROSS JOIN LATERAL (SELECT bond_id, row_number() OVER (ORDER BY gen.h(bond_id + (c.period_start - date '2026-01-01'))) AS rk FROM (SELECT DISTINCT bond_id FROM relationship_members) b) x
 WHERE x.rk <= 100 ON CONFLICT DO NOTHING;
INSERT INTO relationship_awards (bond_id, board, period_start, rank, kind, title, starts_at, ends_at)
SELECT bond_id, board, period_start, rank, (ARRAY['gold','silver','bronze'])[rank], 'Haftanın çifti', period_start + 7, period_start + 14 FROM relationship_rank_results WHERE rank <= 3;
