SET synchronous_commit = off; SET work_mem = '512MB';
-- Rooms: 300 open (rooms 201..300 resting), 2.700 closed.
INSERT INTO rooms (id, owner, title, announcement, room_type, password_hash, created_at, closed_at, mic_count, locked_seats, mic_queue, theme, gift_effects, rules,
                   boss_id, boss_since, boss_until, boss_spent, bg_id, cover_url, no_staff_since, paused_at, music_repeat, seat_color)
SELECT r.id, u.id, left((SELECT name FROM users WHERE id = u.id) || ' odası', 40),
       CASE WHEN r.n % 3 = 0 THEN 'Hoş geldiniz! Saygısızlık yasak 🌸' ELSE '' END,
       (ARRAY['free','free','free','free','music','stage','qa','private'])[1 + gen.h(r.n) % 8],
       CASE WHEN gen.h(r.n) % 8 = 7 THEN md5('pw' || r.n) END,
       r.created_at, r.closed_at,
       (ARRAY[8,10,12,15])[1 + gen.h(r.n * 3) % 4], '{}', r.n <= 30, 'chat', true, '{}'::jsonb,
       CASE WHEN r.n <= 40 THEN (SELECT id FROM gen.u WHERE n = 601 + r.n % 50) END,
       CASE WHEN r.n <= 40 THEN now() - interval '2 hours' END,
       CASE WHEN r.n <= 40 THEN now() + interval '1 hour' END,
       CASE WHEN r.n <= 40 THEN 100000 + r.n * 5000 ELSE 0 END,
       CASE WHEN r.n % 4 = 0 THEN 'bg' || (1 + r.n % 9) END,
       CASE WHEN r.n % 5 = 0 THEN '/media/covers/' || r.id || '.jpg' END,
       NULL,
       CASE WHEN r.open AND r.n > 200 THEN now() - (r.n - 200) * interval '3 hours' END,
       'off', NULL
  FROM gen.r r JOIN gen.u u ON u.n = r.owner_n ORDER BY r.n;
-- Who is in a room now: room 1 holds 5.000, rooms 2..10 700..2.500, the other awake rooms ~170 each (~50k in all).
CREATE UNLOGGED TABLE gen.pres AS
WITH sizes AS (
  SELECT n, CASE n WHEN 1 THEN 5000 WHEN 2 THEN 2500 WHEN 3 THEN 2000 WHEN 4 THEN 1800 WHEN 5 THEN 1500 WHEN 6 THEN 1200 WHEN 7 THEN 1000 WHEN 8 THEN 900 WHEN 9 THEN 800 WHEN 10 THEN 700
                ELSE 20 + gen.h(n) % 300 END AS size
    FROM gen.r WHERE open AND n <= 200),
cum AS (SELECT n, size, sum(size) OVER (ORDER BY n) - size AS lo FROM sizes),
people AS (SELECT n AS user_n, row_number() OVER (ORDER BY gen.h(n * 101)) AS rk FROM gen.u WHERE NOT deleted AND n > 3)
SELECT c.n AS room_n, p.user_n FROM cum c CROSS JOIN LATERAL generate_series(c.lo + 1, c.lo + c.size) k JOIN people p ON p.rk = k;
INSERT INTO room_presence (room, identity, sid, joined_at)
SELECT 'oda-' || r.id, u.id::text, 'PA_' || substr(md5(r.n || '-' || u.n), 1, 12), now() - (gen.h(u.n) % 10800) * interval '1 second'
  FROM gen.pres p JOIN gen.r r ON r.n = p.room_n JOIN gen.u u ON u.n = p.user_n;
-- Owners sit in their own awake rooms.
INSERT INTO room_presence (room, identity, sid, joined_at)
SELECT 'oda-' || r.id, u.id::text, 'PA_' || substr(md5('o' || r.n), 1, 12), now() - interval '3 hours'
  FROM gen.r r JOIN gen.u u ON u.n = r.owner_n WHERE r.open AND r.n <= 200
ON CONFLICT DO NOTHING;
-- Speakers' voice tracks (up to the mic count in awake rooms).
INSERT INTO voice_tracks (track, room, identity, sid, started_at)
SELECT 'TR_' || substr(md5(p.room || p.identity), 1, 14), p.room, p.identity, p.sid, p.joined_at
  FROM (SELECT room, identity, sid, joined_at, row_number() OVER (PARTITION BY room ORDER BY joined_at) AS k FROM room_presence) p WHERE p.k <= 8;

-- Visits that ended (presence_log, ~350k): busy rooms far more often.
INSERT INTO presence_log (user_id, room, joined_at, left_at, seconds)
SELECT u.id, 'oda-' || r.id, t.j, t.j + d.s * interval '1 second', d.s
  FROM generate_series(1, 350000) k
  CROSS JOIN LATERAL (SELECT 1 + floor(300 * power((gen.h(k * 3) % 100000) / 100000.0, 2.2))::int AS rn, gen.pick((gen.h(k * 5) % 1000000) / 1000000.0, 2) AS un,
                             30 + floor(7200 * power((gen.h(k * 7) % 10000) / 10000.0, 3))::int AS s) d
  JOIN gen.r r ON r.n = d.rn JOIN gen.u u ON u.n = d.un
  CROSS JOIN LATERAL (SELECT greatest(r.created_at, u.created_at) + (now() - greatest(r.created_at, u.created_at)) * sqrt((gen.h(k * 11) % 10000) / 10000.0) - interval '3 hours' AS j) t
 WHERE t.j > r.created_at
 ORDER BY t.j;

-- Room follows (~300k): hot hosts' rooms are followed by tens of thousands.
INSERT INTO room_follows (owner_id, user_id, created_at)
SELECT o.id, u.id, greatest(o.created_at, u.created_at) + (now() - greatest(o.created_at, u.created_at)) * sqrt((gen.h(k * 13) % 10000) / 10000.0)
  FROM generate_series(1, 320000) k
  CROSS JOIN LATERAL (SELECT CASE WHEN gen.h(k) % 100 < 55 THEN 101 + floor(10 * power((gen.h(k * 3) % 10000) / 10000.0, 1.5))::int
                                  ELSE 111 + floor(290 * power((gen.h(k * 3) % 10000) / 10000.0, 1.5))::int END AS on_,
                             gen.pick((gen.h(k * 17) % 1000000) / 1000000.0, 1.8) AS un) p
  JOIN gen.u o ON o.n = p.on_ JOIN gen.u u ON u.n = p.un
 WHERE NOT u.deleted AND o.n <> u.n
ON CONFLICT DO NOTHING;
-- Returning listeners (room_returns, ~120k).
INSERT INTO room_returns (owner, user_id, last_seen, returned_at)
SELECT f.owner_id, f.user_id, now() - (gen.h(hashtext(f.user_id::text)) % 720) * interval '1 hour', CASE WHEN gen.h(hashtext(f.owner_id::text || f.user_id::text)) % 3 = 0 THEN now() - interval '1 day' END
  FROM room_follows f WHERE gen.h(hashtext(f.owner_id::text || f.user_id::text)) % 100 < 38;

-- Admins of open rooms, members, bans, DJs.
INSERT INTO room_admins (room_id, user_id, super)
SELECT r.id, u.id, k = 1
  FROM gen.r r CROSS JOIN LATERAL generate_series(1, CASE WHEN r.n <= 10 THEN 12 ELSE 2 + gen.h(r.n) % 5 END) k
  JOIN gen.u u ON u.n = 1001 + gen.h(r.n * 100 + k) % 150000
 WHERE r.open ON CONFLICT DO NOTHING;
INSERT INTO room_members (room_id, user_id, status, created_at, seen_at)
SELECT r.id, u.id, CASE WHEN gen.h(r.n * 7 + k) % 20 = 0 THEN 'pending' ELSE 'member' END, now() - (gen.h(k) % 200) * interval '1 day', now() - (gen.h(k * 3) % 30) * interval '1 day'
  FROM gen.r r CROSS JOIN LATERAL generate_series(1, CASE WHEN r.n = 1 THEN 20000 WHEN r.n <= 10 THEN 8000 - r.n * 500 WHEN r.n <= 300 THEN 50 + gen.h(r.n) % 250 ELSE 0 END) k
  JOIN gen.u u ON u.n = gen.pick((gen.h(r.n * 1000003 + k) % 1000000) / 1000000.0, 1.6)
 WHERE r.open ON CONFLICT DO NOTHING;
INSERT INTO room_bans (room_id, user_id, until, by_user, created_at)
SELECT r.id, u.id, CASE WHEN gen.h(k) % 3 = 0 THEN NULL ELSE now() + ((gen.h(k * 3) % 600) - 300) * interval '1 hour' END, o.id, now() - (gen.h(k * 5) % 300) * interval '1 day'
  FROM gen.r r JOIN gen.u o ON o.n = r.owner_n
  CROSS JOIN LATERAL generate_series(1, CASE WHEN r.n = 1 THEN 3000 WHEN r.n <= 10 THEN 800 WHEN r.open THEN gen.h(r.n) % 60 ELSE 0 END) k
  JOIN gen.u u ON u.n = gen.pick((gen.h(r.n * 7000003 + k) % 1000000) / 1000000.0, 1.5)
 WHERE u.n <> r.owner_n ON CONFLICT DO NOTHING;
INSERT INTO room_djs (room_id, user_id, by_user, created_at)
SELECT r.id, u.id, o.id, now() - interval '10 days' FROM gen.r r JOIN gen.u o ON o.n = r.owner_n JOIN gen.u u ON u.n = 1001 + gen.h(r.n * 5) % 100000 WHERE r.open AND r.n % 3 = 0;
-- Room rank (one per open room), decor (per owner), seat colours.
INSERT INTO room_rank (room_id, score, parts, counts, computed_at)
SELECT r.id, greatest(1, 100000 - r.n * 300), '{}'::jsonb, '{}'::jsonb, now() - interval '5 minutes' FROM gen.r r WHERE r.open;
INSERT INTO room_decor (owner, pick, changes, updated_at)
SELECT u.id, (ARRAY['kalp','yildiz','gul','ay'])[1 + gen.h(r.n) % 4], 0, now() - interval '3 days' FROM gen.r r JOIN gen.u u ON u.n = r.owner_n WHERE r.open AND r.n % 2 = 0;
