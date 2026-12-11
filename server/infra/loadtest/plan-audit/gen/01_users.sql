SET synchronous_commit = off; SET work_mem = '256MB';
-- Name pools.
DROP TABLE IF EXISTS gen.names, gen.cities;
CREATE TABLE gen.names (g text, i int, name text);
INSERT INTO gen.names SELECT 'Kadın', ord, x FROM unnest(ARRAY['Ayşe','Fatma','Zeynep','Elif','Merve','Esra','Büşra','Seda','Derya','Gizem','Selin','Ebru','Ece','Damla','Melis','Burcu','Aslı','Nur','Sibel','Gamze','Duygu','İrem','Tuğba','Cansu','Hande','Pınar','Özge','Yasemin','Dilan','Sena']) WITH ORDINALITY t(x, ord);
INSERT INTO gen.names SELECT 'Erkek', ord, x FROM unnest(ARRAY['Mehmet','Ahmet','Mustafa','Ali','Hüseyin','Hasan','İbrahim','Murat','Emre','Burak','Can','Kerem','Onur','Serkan','Volkan','Tolga','Barış','Cem','Deniz','Eren','Furkan','Gökhan','Halil','Kaan','Oğuz','Ozan','Selim','Tuna','Umut','Yusuf']) WITH ORDINALITY t(x, ord);
CREATE TABLE gen.cities AS SELECT ord AS i, x AS city FROM unnest(ARRAY['İstanbul','İstanbul','İstanbul','İstanbul','Ankara','Ankara','İzmir','İzmir','Bursa','Antalya','Adana','Konya','Gaziantep','Şanlıurfa','Kocaeli','Mersin','Diyarbakır','Hatay','Manisa','Kayseri','Samsun','Balıkesir','Trabzon','Eskişehir','Denizli','Malatya','Erzurum','Van','Sakarya','Tekirdağ']) WITH ORDINALITY t(x, ord);

INSERT INTO users (id, name, device_key_hash, coins, diamonds, game_coins, created_at, username, gender, birth_date, city, bio, interests, avatar_url, role,
                   deleted_at, phone, svip_xp, bonds_hidden, equipped, room_xp, gender_hidden, vip_sub_until, public_no, voice_url, voice_ms, voice_at,
                   vip_period_start, vip_eval_at, vip_period_level, vip_first, vip_misses, verified_avatar, woman_verified_at, woman_check_open, woman_staff_only)
SELECT u.id,
  CASE WHEN u.deleted THEN 'Silinmiş hesap'
       WHEN u.kind = 'bank' THEN 'Jeton Noktası ' || u.n
       ELSE coalesce((SELECT name FROM gen.names nm WHERE nm.g = coalesce(u.gender, CASE WHEN h & 1 = 0 THEN 'Erkek' ELSE 'Kadın' END) AND nm.i = 1 + (h >> 3) % 30), 'Üye')
            || ' ' || chr((65 + (h >> 8) % 26)::int) || '.' END,
  CASE WHEN NOT u.deleted AND u.kind = 'user' AND (h >> 4) % 200 = 0 THEN gen.hex64('dev' || u.n) END,
  0, 0, 0, u.created_at,
  CASE WHEN u.deleted THEN NULL WHEN u.kind <> 'user' OR (h >> 5) % 10 < 7 THEN 'user' || u.n END,
  CASE WHEN u.deleted THEN NULL ELSE u.gender END,
  CASE WHEN u.deleted THEN NULL ELSE date '1976-01-01' + ((h >> 6) % 11300)::int END,
  CASE WHEN u.deleted THEN NULL ELSE (SELECT city FROM gen.cities WHERE i = 1 + (h >> 9) % 30) END,
  CASE WHEN u.deleted OR (h >> 10) % 10 < 6 THEN '' ELSE 'Sohbet etmeyi severim 🌸 ' || (h >> 11) % 100 END,
  CASE WHEN u.deleted OR (h >> 12) % 3 = 0 THEN '{}'::text[] ELSE (ARRAY['Müzik','Sohbet','Seyahat','Spor','Oyun','Film'])[(1 + (h >> 13) % 6)::int : (1 + (h >> 13) % 6 + (h >> 14) % 3)::int] END,
  CASE WHEN u.deleted OR (h >> 15) % 4 = 0 THEN NULL ELSE '/media/avatars/' || u.id || '.jpg' END,
  CASE u.kind WHEN 'bank' THEN 'coins_bank' WHEN 'admin' THEN 'admin' WHEN 'mod' THEN 'moderator' ELSE 'user' END,
  CASE WHEN u.deleted THEN u.created_at + (now() - u.created_at) * (0.2 + 0.8 * ((h >> 16) % 1000) / 1000.0) END,
  CASE WHEN u.deleted THEN NULL WHEN u.kind <> 'user' OR (h >> 17) % 100 < 62 THEN '+905' || lpad(((u.n::bigint * 7919) % 1000000000)::text, 9, '0') END,
  CASE WHEN u.kind = 'bigfan' THEN 2000000 + (h >> 3) % 20000000
       WHEN u.kind IN ('bank','admin','mod') THEN 0
       WHEN u.kind <> 'user' THEN (h >> 3) % 30000
       WHEN (h >> 18) % 100 < 15 THEN floor(400000 * power(((h >> 3) % 100000) / 100000.0, 4))::bigint
       ELSE 0 END,
  (h >> 19) % 50 = 0,
  CASE WHEN u.deleted THEN '{}'::jsonb
       WHEN u.kind = 'bigfan' THEN '{"frame":"fr-crown-gold","entry":"en-aslan","ride":"rd-jet","bubble":"bb-gold","wave":"wv-gold"}'::jsonb
       WHEN u.kind IN ('hothost','hotchat','hotfollow','streamer') THEN '{"frame":"fr-wing-rose","bubble":"bb-kiraz"}'::jsonb
       WHEN (h >> 20) % 5 = 0 THEN jsonb_build_object('frame', (ARRAY['fr-neon','fr-ocean','fr-aurora','fr-fire','fr-silver'])[(1 + (h >> 21) % 5)::int])
       ELSE '{}'::jsonb END,
  CASE WHEN u.n BETWEEN 101 AND 400 THEN 50000 + (h >> 3) % 5000000 WHEN u.kind = 'user' AND (h >> 22) % 50 = 0 THEN (h >> 3) % 20000 ELSE 0 END,
  NOT u.deleted AND (h >> 23) % 33 = 0,
  CASE WHEN u.kind = 'bigfan' THEN now() + ((h >> 3) % 60) * interval '1 day' WHEN u.kind = 'user' AND (h >> 24) % 50 = 0 THEN now() + (((h >> 3) % 90) - 45) * interval '1 day' END,
  10100000 + u.n::bigint,
  CASE WHEN NOT u.deleted AND (h >> 25) % 20 = 0 THEN '/media/voice/' || u.id || '.m4a' END,
  CASE WHEN NOT u.deleted AND (h >> 25) % 20 = 0 THEN 3000 + (h >> 3) % 25000 END,
  CASE WHEN NOT u.deleted AND (h >> 25) % 20 = 0 THEN u.created_at + interval '1 day' END,
  NULL, NULL, 0, false, 0,
  CASE WHEN NOT u.deleted AND u.gender = 'Kadın' AND (u.kind <> 'user' OR (h >> 26) % 3 = 0) THEN '/media/verified/' || u.id || '.jpg' END,
  CASE WHEN NOT u.deleted AND u.gender = 'Kadın' AND (u.kind <> 'user' OR (h >> 26) % 3 = 0) THEN u.created_at + interval '2 days' END,
  false, false
FROM gen.u u CROSS JOIN LATERAL (SELECT hashint8(u.n::bigint * 31 + 7) & 9223372036854775807 AS h) hh;
SELECT setval('users_public_no_seq', (SELECT max(public_no) FROM users)); -- numbers after these from the counter (238)

-- VIP period fields for accounts at VIP 1 and above (25.000 points).
UPDATE users SET vip_period_start = date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul',
                 vip_eval_at = (date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') + interval '1 month') AT TIME ZONE 'Europe/Istanbul',
                 vip_period_level = CASE WHEN svip_xp >= 2000000 THEN 7 WHEN svip_xp >= 375000 THEN 5 WHEN svip_xp >= 125000 THEN 3 ELSE 1 END
 WHERE svip_xp >= 25000 AND id IN (SELECT id FROM gen.u);
