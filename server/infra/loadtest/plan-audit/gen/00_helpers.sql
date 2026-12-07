-- Helper schema for generating the skew database; dropped at the end.
DROP SCHEMA IF EXISTS gen CASCADE;
CREATE SCHEMA gen;

-- Deterministic v4-shaped uuid for (kind, n).
CREATE FUNCTION gen.uid(k text, n bigint) RETURNS uuid LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT (substr(h, 1, 12) || '4' || substr(h, 14, 3) || '8' || substr(h, 18, 15))::uuid FROM (SELECT md5(k || n::text) AS h) x $$;

-- 64-hex token hash like sha256 output.
CREATE FUNCTION gen.hex64(k text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT md5(k) || md5(k || '#') $$;

-- Short client-style ref (REF = /^[A-Za-z0-9_-]{8,64}$/).
CREATE FUNCTION gen.ref(k text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT substr(md5(k), 1, 16) $$;

-- Skewed pick among ordinary users (n 1001..200000): low n (older, more active accounts) far more likely.
-- Deleted accounts (n % 67 = 0) are shifted to the next number.
CREATE FUNCTION gen.pick(r double precision, p double precision DEFAULT 3) RETURNS int LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN x % 67 = 0 THEN x + 1 ELSE x END FROM (SELECT 1001 + floor(199000 * power(r, p))::int AS x) s $$;

-- Users: n -> attributes.
CREATE TABLE gen.u (
  n int PRIMARY KEY,
  id uuid NOT NULL,
  kind text NOT NULL,
  gender text,
  created_at timestamptz NOT NULL,
  deleted boolean NOT NULL
);

INSERT INTO gen.u (n, id, kind, gender, created_at, deleted)
SELECT n, gen.uid('u', n),
  CASE WHEN n <= 3 THEN 'bank' WHEN n <= 8 THEN 'admin' WHEN n <= 28 THEN 'mod'
       WHEN n BETWEEN 101 AND 110 THEN 'hothost' WHEN n BETWEEN 111 AND 120 THEN 'hotchat'
       WHEN n BETWEEN 121 AND 130 THEN 'hotfollow' WHEN n BETWEEN 131 AND 600 THEN 'streamer'
       WHEN n BETWEEN 601 AND 650 THEN 'bigfan' ELSE 'user' END,
  CASE WHEN n <= 3 THEN 'Erkek' WHEN n <= 28 THEN (CASE WHEN n % 3 = 0 THEN 'Kadın' ELSE 'Erkek' END)
       WHEN n BETWEEN 101 AND 125 THEN 'Kadın' WHEN n BETWEEN 126 AND 130 THEN 'Erkek'
       WHEN n BETWEEN 131 AND 600 THEN 'Kadın' WHEN n BETWEEN 601 AND 650 THEN 'Erkek'
       WHEN (hashint4(n) & 1023) < 640 THEN 'Erkek' WHEN (hashint4(n) & 1023) < 980 THEN 'Kadın' ELSE NULL END,
  CASE WHEN n <= 1000 THEN now() - interval '400 days' + (n / 1000.0) * interval '60 days'
       ELSE least(now() - interval '2 hours', now() - interval '400 days' + sqrt((n - 1000) / 199000.0) * interval '400 days'
                  + ((hashint4(n * 7) & 1023) / 1023.0) * interval '6 hours') END,
  n > 1000 AND n % 67 = 0
FROM generate_series(1, 200000) n;

-- Gift catalog with a send weight (cheap gifts far more common).
CREATE TABLE gen.gift (id text PRIMARY KEY, name text, price int, w double precision);
INSERT INTO gen.gift VALUES
 ('g1','Gül',10,300),('g2','Kalp',50,180),('g3','Kahve',99,120),('g4','Pasta',200,80),('g5','Taç',500,40),
 ('g6','Roket',1999,10),('h15','Sevimli Panda',5999,3),('h16','Hazine Sandığı',7999,2),('h17','Efsanevi Tek Boynuz',9999,2),
 ('h18','Anka Kuşu',14999,1),('h19','Altın Gemi',19999,0.8),('h20','Kristal Saray',24999,0.6),('h21','Altın Süper Otomobil',29999,0.5),
 ('h22','Altın Aslan',39999,0.4),('g7','Elmas',4950,4),('g8','Şato',19999,0.8),('h1','Oyun Zamanı',7777,1.5),('h2','Dünya Turu',249999,0.05),
 ('h3','Seni Seviyorum',500,30),('h4','Panda Sarılması',3999,3),('h5','Tatil Keyfi',7999,1.5),('h6','Uçan Öpücük',1999,8),
 ('h7','Gece Kralı',39999,0.3),('h8','Birlikte Bisiklet',777,10),('h9','Parti Zamanı',9999,1.5),('h10','Anı Fotoğrafı',1299,8),
 ('h11','Altın Çan',4950,2),('h12','Altın Kuğu',99950,0.1),('h13','Tatlı Ayıcık',2999,5),('h14','Kraliyet Tacı',9999,1),
 ('p1','Kar Topu',50,40),('p2','Sulu Balon',99,30),('p3','Domates At',200,20),('p4','Kâğıt Uçak',200,15),('p5','Su Kovası',500,8),
 ('p6','Pasta At',777,5),('p7','Yumurta At',1299,4),('p8','Terlik Geldi!',1299,4),('p9','Konfeti Topu',1999,3),('p10','Aşk Oku',2399,3),
 ('k1','Kaka Şakası',999,6),('k2','Temizlik Suyu',1999,3),
 ('c1','Can Dostum',5000,2),('c2','Dilek Kavanozu',8999,1),('c3','Masal Kalesi',99999,0.1),('c4','Aşk Mektubu',7999,1),
 ('c5','Sevgi Tatlısı',39999,0.3),('c6','Yıldız Faytonu',699999,0.01),('c7','Evlilik Teklifi',19999,0.5),('c8','Düğün Günü',399999,0.02),
 ('c9','Sonsuz Öpücük',777,8),('c10','Kristal Kolye',9999,1),('c11','Lunapark Randevusu',49950,0.2),('c12','Aşk Ateşi',1999,4),
 ('c13','Pırlanta Yüzük',19999,0.4),('koruma','Koruma Kartı',999,3),
 ('a2','Mega Kalp',3000,3),('a3','Çay Bardağı',150,15);
-- Cumulative weights for a weighted pick by a uniform number.
CREATE TABLE gen.giftc AS
SELECT id, name, price, (sum(w) OVER (ORDER BY id) - w) / sum(w) OVER () AS lo, sum(w) OVER (ORDER BY id) / sum(w) OVER () AS hi FROM gen.gift;
CREATE INDEX ON gen.giftc (lo);

-- Rooms: n 1..3000; 1..300 open. Owners: room 1..10 hot hosts 101..110, 11..300 streamers 131..420, closed rooms below.
CREATE TABLE gen.r (n int PRIMARY KEY, id uuid NOT NULL, owner_n int NOT NULL, open boolean NOT NULL, created_at timestamptz NOT NULL, closed_at timestamptz);
-- Open rooms 1..300 belong to users 101..400 (hot hosts own rooms 1..10). Closed rooms 301..3000: 100 earlier rooms of
-- hot host 101, 400 of other streamers, the rest of ordinary users (skewed).
INSERT INTO gen.r (n, id, owner_n, open, created_at, closed_at)
SELECT n, gen.uid('r', n), o.owner_n, n <= 300, c.created_at, CASE WHEN n > 300 THEN c.created_at + (now() - c.created_at) * (0.05 + 0.9 * ((hashint4(n * 13) & 1023) / 1023.0)) END
FROM generate_series(1, 3000) n
CROSS JOIN LATERAL (SELECT CASE WHEN n <= 300 THEN 100 + n
                                WHEN n <= 400 THEN 101
                                WHEN n <= 800 THEN 131 + (hashint4(n) & 1023) % 470
                                ELSE gen.pick((hashint4(n * 5) & 1048575) / 1048576.0, 2) END AS owner_n) o
CROSS JOIN LATERAL (SELECT greatest(u.created_at, now() - interval '400 days') + (now() - greatest(u.created_at, now() - interval '400 days')) *
                           CASE WHEN n <= 300 THEN 0.02 + 0.3 * ((hashint4(n * 3) & 1023) / 1023.0) ELSE 0.9 * ((hashint4(n * 3) & 1023) / 1023.0) END AS created_at
                      FROM gen.u u WHERE u.n = o.owner_n) c;
ANALYZE gen.u; ANALYZE gen.r; ANALYZE gen.giftc;
-- Non-negative 31-bit hash.
CREATE OR REPLACE FUNCTION gen.h(x bigint) RETURNS int LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT (hashint8(x) & 2147483647)::int $$;
