SET synchronous_commit = off; SET work_mem = '256MB';
-- Agencies: 1..120 top level, 121..500 sub-agencies (parents skewed to the first ones). Program started ~120 days ago.
CREATE TABLE gen.ag AS
SELECT n, gen.uid('a', n) AS id,
       CASE WHEN n <= 120 THEN NULL ELSE 1 + floor(120 * power((gen.h(n * 7) % 10000) / 10000.0, 2))::int END AS parent_n,
       CASE WHEN n <= 120 THEN 1 ELSE 2 END AS level,
       700 + n AS owner_n,
       CASE WHEN n % 50 = 7 THEN 'closed' WHEN n % 50 = 13 THEN 'suspended' WHEN n % 50 IN (19, 23) THEN 'pending' WHEN n % 50 = 29 THEN 'rejected' ELSE 'approved' END AS status,
       now() - interval '120 days' + (n / 500.0) * interval '100 days' AS created_at
  FROM generate_series(1, 500) n;
-- Membership plan: core streamers, hot accounts and ~4.300 casual women hosts.
CREATE TABLE gen.am (streamer_n int, agency_n int, joined_at timestamptz, ended_at timestamptz, method text, end_reason text);
INSERT INTO gen.am
SELECT n, CASE n WHEN 101 THEN 1 WHEN 103 THEN 2 WHEN 105 THEN 3 WHEN 107 THEN 1 WHEN 109 THEN 2 END,
       now() - (20 + (n - 101) * 8) * interval '1 day', NULL, 'invite', NULL
  FROM generate_series(101, 109, 2) n;
INSERT INTO gen.am
SELECT n, 3 + n % 5, now() - (50 + n % 40) * interval '1 day', NULL, 'code', NULL FROM generate_series(111, 125) n;
-- Core streamers 131..600: 85% in an agency (big agencies far more likely), joined in the last 100 days.
INSERT INTO gen.am
SELECT s.k, a.n2, now() - (5 + gen.h(s.k * 3) % 95) * interval '1 day', NULL, (ARRAY['link','code','invite','application'])[1 + gen.h(s.k) % 4], NULL
  FROM generate_series(131, 600) s(k)
  CROSS JOIN LATERAL (SELECT 1 + floor(500 * power((gen.h(s.k * 11) % 10000) / 10000.0, 2.5))::int AS n1) x
  CROSS JOIN LATERAL (SELECT CASE WHEN (SELECT status FROM gen.ag WHERE gen.ag.n = x.n1) = 'approved' THEN x.n1 ELSE 1 + x.n1 % 6 END AS n2) a
 WHERE gen.h(s.k * 5) % 100 < 85;
-- Casual women hosts: 4.300 ordinary women; 40% left again.
INSERT INTO gen.am
SELECT u.n, a.n2, j.joined_at,
       CASE WHEN gen.h(u.n * 13) % 100 < 40 THEN j.joined_at + (now() - j.joined_at) * (0.1 + 0.8 * (gen.h(u.n * 17) % 1000) / 1000.0) END,
       (ARRAY['link','code','invite','application'])[1 + gen.h(u.n) % 4],
       CASE WHEN gen.h(u.n * 13) % 100 < 40 THEN (ARRAY['left','inactive','owner'])[1 + gen.h(u.n * 19) % 3] END
  FROM (SELECT n FROM gen.u WHERE kind = 'user' AND gender = 'Kadın' AND NOT deleted AND n > 1200 ORDER BY gen.h(n * 23) LIMIT 4300) u
  CROSS JOIN LATERAL (SELECT 1 + floor(500 * power((gen.h(u.n * 11) % 10000) / 10000.0, 2))::int AS n1) x
  CROSS JOIN LATERAL (SELECT CASE WHEN (SELECT status FROM gen.ag WHERE gen.ag.n = x.n1) = 'approved' THEN x.n1 ELSE 1 + x.n1 % 6 END AS n2) a
  CROSS JOIN LATERAL (SELECT greatest((SELECT ux.created_at FROM gen.u ux WHERE ux.n = u.n), now() - interval '100 days') + interval '1 day' * (gen.h(u.n * 29) % 60) AS joined_at) j
 WHERE j.joined_at < now();
-- A previous agency for 10% of core streamers (moved: ended when the current one began).
INSERT INTO gen.am
SELECT m.streamer_n, 1 + (m.agency_n + 7) % 100, m.joined_at - interval '20 days', m.joined_at, 'transfer', 'left'
  FROM gen.am m WHERE m.streamer_n BETWEEN 131 AND 600 AND m.ended_at IS NULL AND gen.h(m.streamer_n * 31) % 10 = 0
   AND m.joined_at - interval '20 days' > now() - interval '115 days'
   AND (SELECT status FROM gen.ag WHERE gen.ag.n = 1 + (m.agency_n + 7) % 100) = 'approved';
CREATE INDEX ON gen.am (streamer_n);

-- Families: 10.000; 20 full ones (250), 200 big (100..200), the rest 2..12 members. Members are a shuffled run of accounts.
CREATE TABLE gen.fam AS
SELECT k AS n, CASE WHEN k <= 20 THEN 250 WHEN k <= 220 THEN 100 + gen.h(k) % 101 ELSE 2 + floor(11 * power((gen.h(k * 3) % 1000) / 1000.0, 1.6))::int END AS size
  FROM generate_series(1, 10000) k;
ALTER TABLE gen.fam ADD COLUMN lo bigint, ADD COLUMN hi bigint;
UPDATE gen.fam f SET lo = s.c - f.size + 1, hi = s.c FROM (SELECT n, sum(size) OVER (ORDER BY n) AS c FROM gen.fam) s WHERE s.n = f.n;
CREATE TABLE gen.perm AS SELECT n AS user_n, row_number() OVER (ORDER BY gen.h(n * 37)) AS rk FROM gen.u WHERE NOT deleted AND n > 100 AND kind <> 'bigfan';
CREATE INDEX ON gen.perm (rk);
CREATE TABLE gen.fm AS
SELECT f.n AS fam_n, p.user_n, (r - f.lo)::int AS pos
  FROM gen.fam f CROSS JOIN LATERAL generate_series(f.lo, f.hi) r JOIN gen.perm p ON p.rk = r;
CREATE INDEX ON gen.fm (fam_n, pos); CREATE INDEX ON gen.fm (user_n);
ANALYZE gen.ag; ANALYZE gen.am; ANALYZE gen.fam; ANALYZE gen.fm;
