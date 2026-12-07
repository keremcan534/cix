SET synchronous_commit = off; SET work_mem = '1GB';
-- Pick arrays: 1000 slots by send weight (normal) and by weight * sqrt(price) (rich senders).
CREATE TABLE gen.gpick AS
SELECT (SELECT array_agg(g.id ORDER BY s) FROM generate_series(0, 999) s CROSS JOIN LATERAL (SELECT id FROM gen.giftc WHERE lo <= s / 1000.0 ORDER BY lo DESC LIMIT 1) g) AS normal,
       (SELECT array_agg(g.id ORDER BY s) FROM generate_series(0, 999) s CROSS JOIN LATERAL (
          SELECT id FROM (SELECT id, (sum(w2) OVER (ORDER BY id) - w2) / sum(w2) OVER () AS lo FROM (SELECT id, w * sqrt(price) AS w2 FROM gen.gift) q) z WHERE lo <= s / 1000.0 ORDER BY lo DESC LIMIT 1) g) AS rich;
-- Hot hosts' shares (thousands of gifts received in total).
CREATE TABLE gen.hh AS
SELECT j, 100 + j AS host_n, t, (sum(t) OVER (ORDER BY j) - t) / 2000.0 AS lo, sum(t) OVER (ORDER BY j) / 2000.0 AS hi
  FROM unnest(ARRAY[400,330,280,230,190,160,130,110,90,80]) WITH ORDINALITY x(t, j);

DROP TABLE IF EXISTS gen.gs;
CREATE UNLOGGED TABLE gen.gs (k bigint, grp char, sender_n int, recipient_n int, free boolean, room_n int, closed_room boolean, r1 double precision, r2 double precision, r3 double precision, r4 double precision);
-- A: big fans 601..650, from 40.000 sends down to 800; 70% to hot hosts (by their share), 30% to streamers.
INSERT INTO gen.gs
SELECT row_number() OVER (), 'A', f, CASE WHEN r1 < 0.7 THEN (SELECT host_n FROM gen.hh WHERE r2 >= lo AND r2 < hi) ELSE 131 + floor(470 * power(r2, 2))::int END,
       random() < 0.02, NULL, false, r1, r2, random(), random()
  FROM generate_series(601, 650) f CROSS JOIN LATERAL generate_series(1, round(40000 * (1 - (f - 601) / 50.0))::int) k
  CROSS JOIN LATERAL (SELECT random() AS r1, random() AS r2 WHERE k IS NOT NULL OFFSET 0) r;
-- B: the crowd to the hot hosts (64% of each one's total), 45% the free daily gift.
INSERT INTO gen.gs
SELECT 3000000 + row_number() OVER (), 'B', CASE WHEN r1 < 0.95 THEN gen.pick(r2, 3) ELSE 131 + floor(470 * r2)::int END, h.host_n,
       random() < 0.45, NULL, false, r1, r2, random(), random()
  FROM gen.hh h CROSS JOIN LATERAL generate_series(1, (h.t * 643)::int) k
  CROSS JOIN LATERAL (SELECT random() AS r1, random() AS r2 WHERE k IS NOT NULL OFFSET 0) r;
-- C: everything else (~694.000): ordinary senders and some streamers; to streamers, hot chatters and followees, people.
INSERT INTO gen.gs
SELECT 6000000 + k, 'C', s.sn, rr.rn, random() < 0.30, NULL, random() < 0.15, r1, r2, random(), random()
  FROM generate_series(1, 694000) k
  CROSS JOIN LATERAL (SELECT random() AS r1, random() AS r2, random() AS r5, random() AS r6 WHERE k IS NOT NULL OFFSET 0) r
  CROSS JOIN LATERAL (SELECT CASE WHEN r1 < 0.85 THEN gen.pick(r6, 3) ELSE 131 + floor(470 * r6)::int END AS sn OFFSET 0) s
  CROSS JOIN LATERAL (SELECT CASE WHEN r2 < 0.50 THEN 131 + floor(470 * power(r5, 2))::int WHEN r2 < 0.60 THEN 111 + floor(10 * r5)::int
                                  WHEN r2 < 0.68 THEN 121 + floor(10 * r5)::int ELSE gen.pick(r5, 2) END AS rn OFFSET 0) rr;
DELETE FROM gen.gs WHERE sender_n = recipient_n;
-- Rooms: hot hosts' own rooms (1..10) for 85% of their gifts; a streamer's open room (31..300) for 70%; closed rooms for some; else outside.
UPDATE gen.gs SET room_n = CASE
    WHEN closed_room THEN 301 + floor(2700 * r3)::int
    WHEN recipient_n BETWEEN 101 AND 400 AND r3 < CASE WHEN recipient_n <= 110 THEN 0.85 ELSE 0.70 END THEN recipient_n - 100
    WHEN grp = 'C' AND r3 > 0.85 THEN 1 + floor(300 * power(r4, 3))::int
    END;
ANALYZE gen.gs;

-- Times, gift, count, place; ids in time order.
DROP TABLE IF EXISTS gen.g2;
CREATE UNLOGGED TABLE gen.g2 AS
SELECT row_number() OVER (ORDER BY x.at, x.k) AS id, x.*
  FROM (
    SELECT g.k, g.grp, g.sender_n, g.recipient_n, g.free, g.room_n,
           CASE WHEN g.room_n > 300 THEN rm.created_at + (rm.closed_at - rm.created_at) * g.r4
                ELSE t.tmin + (now() - t.tmin) * sqrt(g.r4) END AS at,
           CASE WHEN g.free THEN 'a1' WHEN g.grp = 'A' THEN gp.rich[1 + floor(g.r3 * 1000)::int] ELSE gp.normal[1 + floor(((g.r3 * 7919) - floor(g.r3 * 7919)) * 1000)::int] END AS gift_id,
           g.r1, g.r2, g.r3
      FROM gen.gs g
      JOIN gen.u us ON us.n = g.sender_n JOIN gen.u ur ON ur.n = g.recipient_n
      LEFT JOIN gen.r rm ON rm.n = g.room_n
      CROSS JOIN gen.gpick gp
      CROSS JOIN LATERAL (SELECT greatest(us.created_at, ur.created_at, now() - interval '400 days') AS tmin) t
  ) x;
-- A closed room's gift can't predate its sender; such rows move to the room's last moment... simpler: keep only if after both accounts.
DELETE FROM gen.g2 g USING gen.u us, gen.u ur WHERE us.n = g.sender_n AND ur.n = g.recipient_n AND g.at < greatest(us.created_at, ur.created_at);
CREATE INDEX ON gen.g2 (id);
ANALYZE gen.g2;
