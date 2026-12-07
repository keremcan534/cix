SET synchronous_commit = off; SET work_mem = '512MB';
-- Families 1..10000 (open), 10001..10400 closed (empty).
INSERT INTO families (id, name, announcement, join_mode, leader, created_at, closed_at, tag, theme, slogan, description, category, language, country, interests, emblem, color,
                      join_min_level, join_min_days, status, closed_reason, xp, abp, prestige, equipped)
SELECT f.n, 'Aile ' || f.n, CASE WHEN f.n <= 220 THEN 'Hoş geldiniz, her akşam odadayız' ELSE '' END,
       (ARRAY['open','approve','approve','invite'])[1 + gen.h(f.n) % 4], u.id, t.at, NULL, 'A' || (f.n % 9999), (ARRAY['gece','safak','deniz'])[1 + gen.h(f.n * 3) % 3], '', '', '', 'Türkçe', 'TR', '{}',
       'cadir', 'turkuaz', 0, 0, CASE WHEN f.n % 500 = 7 THEN 'restricted' ELSE 'active' END, NULL,
       CASE WHEN f.n <= 20 THEN 2500000 + (gen.h(f.n) % 1000000) WHEN f.n <= 220 THEN 150000 + gen.h(f.n) % 900000 ELSE gen.h(f.n) % 20000 END,
       CASE WHEN f.n <= 220 THEN gen.h(f.n * 5) % 100000 ELSE gen.h(f.n * 5) % 1000 END, 0, '{}'::jsonb
  FROM gen.fam f JOIN gen.fm m ON m.fam_n = f.n AND m.pos = 0 JOIN gen.u u ON u.n = m.user_n
  CROSS JOIN LATERAL (SELECT u.created_at + (now() - u.created_at) * 0.3 * ((gen.h(f.n * 7) % 1000) / 1000.0) AS at) t
 ORDER BY f.n;
INSERT INTO families (id, name, leader, created_at, closed_at, closed_reason, status)
SELECT 10000 + k, 'Eski Aile ' || k, gen.uid('u', 2000 + k * 7), now() - interval '300 days', now() - interval '200 days' + k * interval '6 hours', (ARRAY['empty','disbanded','staff'])[1 + k % 3], 'active'
  FROM generate_series(1, 400) k;
SELECT setval('families_id_seq', 10400);
INSERT INTO family_members (user_id, family_id, role, joined_at, rank, akp, akp_week, akp_week_of, equipped)
SELECT u.id, m.fam_n, CASE WHEN m.pos = 0 THEN 'owner' WHEN m.pos <= 2 AND f.size >= 10 THEN 'helper' ELSE 'member' END,
       greatest(fx.created_at, u.created_at) + (now() - greatest(fx.created_at, u.created_at)) * ((gen.h(u.n * 3) % 1000) / 1000.0) * CASE WHEN m.pos = 0 THEN 0 ELSE 1 END,
       NULL, CASE WHEN f.n <= 220 THEN gen.h(u.n) % 50000 ELSE gen.h(u.n) % 2000 END, gen.h(u.n * 5) % 500, date_trunc('week', now())::date, '{}'::jsonb
  FROM gen.fm m JOIN gen.fam f ON f.n = m.fam_n JOIN gen.u u ON u.n = m.user_n JOIN families fx ON fx.id = m.fam_n;
INSERT INTO family_stats (family_id, members, power, weekly, active7, joined7, updated_at, level, week, day, xp_week, activity, app, app_week, tasks_week, active_week)
SELECT f.n, f.size, CASE WHEN f.n <= 220 THEN 1000000 - f.n * 3000 ELSE gen.h(f.n) % 50000 END, CASE WHEN f.n <= 220 THEN 500000 - f.n * 2000 ELSE gen.h(f.n) % 5000 END,
       least(f.size, 3 + gen.h(f.n) % (f.size + 1)), gen.h(f.n * 3) % 5, now() - interval '10 minutes', CASE WHEN f.n <= 20 THEN 10 WHEN f.n <= 220 THEN 6 + f.n % 4 ELSE 1 + f.n % 3 END,
       date_trunc('week', now())::date, current_date, gen.h(f.n * 7) % 10000, (ARRAY['sakin','aktif','cok_aktif'])[1 + gen.h(f.n) % 3], (gen.h(f.n) % 10000) / 100.0, date_trunc('week', now())::date, gen.h(f.n) % 20, gen.h(f.n) % 30
  FROM gen.fam f;
-- Family chat (~400k): the 20 full families talk the most.
INSERT INTO family_messages (family_id, author, body, created_at, kind)
SELECT m.fam_n, u.id, (SELECT body FROM gen.body WHERE i = 1 + gen.h(k) % 20), t.at, 'text'
  FROM generate_series(1, 380000) k
  CROSS JOIN LATERAL (SELECT CASE WHEN k <= 300000 THEN 1 + k % 20 WHEN k <= 350000 THEN 21 + k % 200 ELSE 221 + gen.h(k) % 9780 END AS fam_n) p
  JOIN gen.fam f ON f.n = p.fam_n
  JOIN gen.fm m ON m.fam_n = p.fam_n AND m.pos = gen.h(k * 3) % f.size
  JOIN gen.u u ON u.n = m.user_n
  JOIN families fx ON fx.id = p.fam_n
  CROSS JOIN LATERAL (SELECT fx.created_at + (now() - fx.created_at) * sqrt((gen.h(k * 7) % 10000) / 10000.0) AS at) t
 ORDER BY t.at;
INSERT INTO family_messages (family_id, author, body, created_at, kind, about)
SELECT f.n, NULL, 'Aile görevi tamamlandı 🎉', now() - (k % 300) * interval '1 day', 'system', 'task'
  FROM gen.fam f CROSS JOIN LATERAL generate_series(1, CASE WHEN f.n <= 220 THEN 60 ELSE 1 END) k ORDER BY 4;
INSERT INTO family_reads (user_id, family_id, last_read, updated_at)
SELECT u.id, m.fam_n, 0, now() - (gen.h(u.n) % 30) * interval '1 day' FROM gen.fm m JOIN gen.u u ON u.n = m.user_n WHERE gen.h(u.n * 7) % 100 < 70;
UPDATE family_reads r SET last_read = x.mx - (gen.h(hashtext(r.user_id::text)) % 50) FROM (SELECT family_id, max(id) AS mx FROM family_messages GROUP BY family_id) x WHERE x.family_id = r.family_id;
INSERT INTO family_prefs (user_id, chat, announcements, assistant, show_on_profile, updated_at)
SELECT u.id, (ARRAY['all','mentions','off'])[1 + gen.h(u.n) % 3], true, true, true, now() - interval '20 days' FROM gen.fm m JOIN gen.u u ON u.n = m.user_n WHERE gen.h(u.n * 11) % 100 < 25;
-- Joins and leaves (family_log, ~150k), busy families most.
INSERT INTO family_log (family_id, kind, actor, target, detail, scope, created_at)
SELECT m.fam_n, 'joined', u.id, u.id, '{}'::jsonb, 'social', fm.joined_at FROM gen.fm m JOIN gen.u u ON u.n = m.user_n JOIN family_members fm ON fm.user_id = u.id ORDER BY fm.joined_at;
INSERT INTO family_log (family_id, kind, actor, target, detail, scope, created_at)
SELECT 1 + k % 220, (ARRAY['left','kicked','role','announcement','task'])[1 + gen.h(k) % 5], u.id, u.id, '{}'::jsonb, CASE WHEN gen.h(k) % 5 IN (1, 2) THEN 'manage' ELSE 'social' END, now() - (gen.h(k * 3) % 300) * interval '1 day'
  FROM generate_series(1, 60000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 5) % 1000000) / 1000000.0, 2) ORDER BY 7;
-- Daily check-ins and scores of the last months (busy families' members every day).
INSERT INTO family_checkins (family_id, user_id, day, created_at)
SELECT m.fam_n, u.id, d::date, d + interval '9 hours'
  FROM gen.fm m JOIN gen.u u ON u.n = m.user_n JOIN family_members fm ON fm.user_id = u.id
  CROSS JOIN generate_series(current_date - 120, current_date - 1, interval '1 day') d
 WHERE d >= fm.joined_at AND gen.h(u.n * 1000 + extract(doy FROM d)::int) % 100 < CASE WHEN m.fam_n <= 220 THEN 30 ELSE 4 END;
INSERT INTO family_score_events (family_id, user_id, metric, source, akp, axp, abp, day, created_at)
SELECT c.family_id, c.user_id, 'visit', 'visit:' || c.day, 10, 10, 0, c.day, c.created_at FROM family_checkins c ORDER BY c.created_at;
INSERT INTO family_score_events (family_id, user_id, metric, source, akp, axp, abp, day, created_at)
SELECT c.family_id, c.user_id, 'chat', 'chat:' || c.day, 20, 20, 5, c.day, c.created_at + interval '2 hours' FROM family_checkins c WHERE gen.h(hashtext(c.user_id::text) + (c.day - date '2026-01-01')) % 2 = 0 ORDER BY c.created_at;
INSERT INTO family_day_counts (user_id, family_id, day, metric, n)
SELECT c.user_id, c.family_id, c.day, 'chat', 1 + gen.h(c.day - date '2026-01-01') % 30 FROM family_checkins c WHERE c.day > current_date - 70;
INSERT INTO family_task_claims (task_id, family_id, user_id, period, akp, abp, claimed_at)
SELECT 'gunluk-ziyaret', c.family_id, c.user_id, c.day::text, 10, 0, c.created_at FROM family_checkins c WHERE gen.h(hashtext(c.user_id::text)) % 3 = 0;
INSERT INTO family_weeks (family_id, week, app, parts, rank, members, active, closed_at)
SELECT f.n, w::date, (gen.h(f.n + extract(week FROM w)::int) % 10000) / 100.0, '{}'::jsonb, CASE WHEN f.n <= 220 THEN f.n END, f.size, least(f.size, 2 + gen.h(f.n) % 20), w + interval '7 days'
  FROM gen.fam f CROSS JOIN generate_series(date_trunc('week', now() - interval '30 weeks'), date_trunc('week', now() - interval '1 week'), interval '1 week') w
 WHERE f.n <= 2000;
INSERT INTO family_monuments (family_id, season, points, stage, reached, updated_at)
SELECT f.n, date_trunc('month', now())::date, gen.h(f.n) % 100000, least(5, f.n % 6), '{}'::jsonb, now() - interval '1 hour' FROM gen.fam f WHERE f.n <= 3000;
-- Requests, invites, cooldowns, mutes; rooms linked to families.
INSERT INTO family_requests (family_id, user_id, created_at, note)
SELECT CASE WHEN k <= 12000 THEN 1 + k % 20 ELSE 21 + gen.h(k) % 5000 END, u.id, now() - (gen.h(k) % 30) * interval '1 day', ''
  FROM generate_series(1, 20000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 1.5)
 WHERE NOT EXISTS (SELECT 1 FROM family_members fm WHERE fm.user_id = u.id) ON CONFLICT DO NOTHING;
INSERT INTO family_invites (family_id, user_id, invited_by, created_at)
SELECT 1 + k % 2000, u.id, f.leader, now() - (k % 20) * interval '1 day'
  FROM generate_series(1, 10000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 7) % 1000000) / 1000000.0, 1.5) JOIN families f ON f.id = 1 + k % 2000
ON CONFLICT DO NOTHING;
INSERT INTO family_cooldowns (user_id, family_id, until, created_at, any_until)
SELECT u.id, 1 + gen.h(k) % 10000, now() + ((gen.h(k * 3) % 200) - 100) * interval '1 hour', now() - interval '5 days', NULL
  FROM generate_series(1, 30000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 11) % 1000000) / 1000000.0, 1.5) ON CONFLICT DO NOTHING;
INSERT INTO family_mutes (family_id, user_id, until, muted_by, reason, created_at)
SELECT m.fam_n, u.id, now() + ((gen.h(u.n) % 100) - 50) * interval '1 hour', f.leader, '', now() - interval '1 day'
  FROM gen.fm m JOIN gen.u u ON u.n = m.user_n JOIN families f ON f.id = m.fam_n WHERE m.fam_n <= 220 AND m.pos > 0 AND gen.h(u.n * 13) % 20 = 0;
INSERT INTO family_rooms (room_id, family_id, kind, linked_by, linked_at)
SELECT r.id, 1 + (r.n - 31) % 220, 'genel', f.leader, now() - interval '30 days' FROM gen.r r JOIN families f ON f.id = 1 + (r.n - 31) % 220 WHERE r.open AND r.n BETWEEN 31 AND 250;
INSERT INTO family_challenges (from_family, to_family, status, days, starts_on, ends_on, created_by, created_at, winner)
SELECT 1 + k % 220, 1 + (k * 7 + 3) % 220, (ARRAY['done','done','declined','cancelled','accepted','pending'])[1 + k % 6], 7, current_date - (k % 200), current_date - (k % 200) + 7,
       (SELECT leader FROM families WHERE id = 1 + k % 220), now() - (k % 200) * interval '1 day', CASE WHEN k % 6 < 2 THEN 1 + k % 220 END
  FROM generate_series(1, 3000) k WHERE 1 + k % 220 <> 1 + (k * 7 + 3) % 220;
DELETE FROM family_challenges WHERE status IN ('pending','accepted') AND id NOT IN (SELECT max(id) FROM family_challenges GROUP BY from_family);
