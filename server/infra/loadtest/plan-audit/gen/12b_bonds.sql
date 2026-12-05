SET synchronous_commit = off; SET work_mem = '512MB';
INSERT INTO relationship_days (bond_id, day, visit_a, visit_b, msg_a, msg_b, room_sec, voice_sec, gift_coins, act_a, act_b, xp, xp_visit, xp_chat, tasks)
SELECT m.bond_id, d::date, true, gen.h(m.bond_id + (d::date - date '2026-01-01')) % 3 > 0, gen.h(m.bond_id * 3) % 40, gen.h(m.bond_id * 5) % 40, gen.h(m.bond_id) % 3600, gen.h(m.bond_id * 7) % 1800,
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
