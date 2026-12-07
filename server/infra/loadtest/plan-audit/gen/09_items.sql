SET synchronous_commit = off; SET work_mem = '512MB';
-- Shop catalog for entitlements.
CREATE TABLE gen.shop (sku text PRIMARY KEY, kind text, name text, price int, days int);
INSERT INTO gen.shop VALUES
 ('fr-neon','frame','Ses Halkası',150,7),('fr-ocean','frame','Yörünge',300,30),('fr-aurora','frame','Aurora',600,30),('fr-fire','frame','Ateş',900,30),('fr-gold','frame','Altın Taç',2500,NULL),
 ('fr-silver','frame','Gümüş Kristal',800,30),('fr-frost','frame','Buz Kristali',1200,30),('fr-rose','frame','Gül Kalpler',1200,30),('fr-laurel','frame','Altın Defne',2000,30),
 ('fr-crown-silver','frame','Gümüş Taç',4000,30),('fr-crown-gold','frame','Kraliyet Kanatları',9000,NULL),('fr-wing-rose','frame','Aşk Kanatları',3000,30),
 ('en-sparkle','entry','Işıltı',200,7),('en-thunder','entry','Şimşek',600,30),('en-comet','entry','Kuyruklu Yıldız',1200,30),('en-dragon','entry','Ejderha',3000,30),
 ('en-roket','entry','Roket',2000,30),('en-panda','entry','Sevimli Panda',3000,30),('en-aslan','entry','Altın Aslan',10000,30),
 ('rd-scooter','ride','Scooter',250,7),('rd-sport','ride','Spor Araba',1200,30),('rd-jet','ride','Özel Jet',5000,30),
 ('bb-candy','bubble','Şeker',120,7),('bb-galaxy','bubble','Galaksi',450,30),('bb-gold','bubble','Altın',1500,NULL),('bb-kiraz','bubble','Kiraz Çiçeği',400,30),('bb-gul','bubble','Gül Bahçesi',700,30),
 ('wv-sparkle','wave','Parıltı',1500,NULL),('wv-flame','wave','Alev',2500,NULL),('wv-gold','wave','Altın Halka',5000,NULL),
 ('pack-fun','sticker','Eğlence',50,NULL),('pack-love','sticker','Aşk',80,NULL),('pack-animals','sticker','Hayvanlar',60,NULL),('pack-anim','sticker','Animasyonlu',150,NULL),('pack-tea','sticker','Çay Ocağı',60,NULL),
 ('an-mic-neon','micfx','Neon Halka',500,NULL),('noble-1','noble','Rütbe 1',20000,30),('noble-2','noble','Rütbe 2',50000,30),('noble-3','noble','Rütbe 3',100000,30),
 ('bg2','roombg','Arka plan',5000,30);
CREATE TABLE gen.shopa AS SELECT array_agg(sku ORDER BY sku) AS skus FROM gen.shop;

-- Entitlements (~500k): big fans renew dozens of items monthly; streamers get rewards; ordinary people a few each.
CREATE UNLOGGED TABLE gen.ent AS
SELECT row_number() OVER (ORDER BY x.at) AS k, x.* FROM (
  SELECT u.n, u.id AS user_id, s.sku, s.kind, s.price, s.days, s.name,
         CASE WHEN u.kind = 'streamer' OR u.kind LIKE 'hot%' THEN (ARRAY['level','event','task','buy','buy'])[1 + gen.h(k) % 5]
              WHEN gen.h(k * 3) % 100 < 84 THEN 'buy' WHEN gen.h(k * 3) % 100 < 92 THEN 'level' WHEN gen.h(k * 3) % 100 < 96 THEN 'task' WHEN gen.h(k * 3) % 100 < 98 THEN 'rocket' ELSE 'admin' END AS source,
         u.created_at + (now() - u.created_at) * sqrt((gen.h(k * 5) % 10000) / 10000.0) AS at
    FROM generate_series(1, 520000) k
    CROSS JOIN LATERAL (SELECT CASE WHEN k <= 90000 THEN 601 + k % 50 WHEN k <= 140000 THEN 101 + k % 500 ELSE gen.pick((gen.h(k * 7) % 1000000) / 1000000.0, 2.2) END AS un) p
    JOIN gen.u u ON u.n = p.un AND NOT u.deleted
    CROSS JOIN gen.shopa sa
    JOIN gen.shop s ON s.sku = sa.skus[1 + gen.h(k * 11) % cardinality(sa.skus)]
) x;
-- A permanent item is owned once (later copies of it are dropped).
DELETE FROM gen.ent e USING (SELECT k, row_number() OVER (PARTITION BY user_id, sku ORDER BY k) AS r FROM gen.ent WHERE days IS NULL) d WHERE d.k = e.k AND d.r > 1;
INSERT INTO entitlements (user_id, sku, kind, tier, price, starts_at, ends_at, source, ref, actor, revoked_at, revoked_why, created_at, origin)
SELECT e.user_id, e.sku, e.kind, CASE WHEN e.kind = 'noble' THEN substr(e.sku, 7)::smallint END,
       CASE WHEN e.source = 'buy' THEN e.price ELSE 0 END, e.at, CASE WHEN e.days IS NULL THEN NULL ELSE e.at + e.days * interval '1 day' END,
       e.source, 'shop:' || gen.ref('en' || e.k), CASE WHEN e.source = 'admin' THEN (SELECT id FROM gen.u WHERE n = 4) END,
       CASE WHEN gen.h(e.k * 13) % 100 = 0 THEN e.at + interval '2 days' END, CASE WHEN gen.h(e.k * 13) % 100 = 0 THEN 'iade' END,
       e.at, NULL
  FROM gen.ent e ORDER BY e.k;
-- Special IDs: one per big fan, never shared.
INSERT INTO entitlements (user_id, sku, kind, price, starts_at, source, ref, created_at)
SELECT u.id, 'id-' || (1000 + u.n), 'specialId', 8000, u.created_at + interval '10 days', 'buy', 'shop:sid' || u.n, u.created_at + interval '10 days' FROM gen.u u WHERE u.kind = 'bigfan';
-- The coins of what was bought.
INSERT INTO gen.ls
SELECT e.user_id, 'coin', -e.price, CASE WHEN e.kind = 'sticker' THEN 'Çıkartma paketi: ' || e.name WHEN e.kind = 'noble' THEN 'Rütbe: ' || e.name || ' (' || e.days || ' gün)'
                                          ELSE 'Mağaza: ' || e.name || CASE WHEN e.days IS NOT NULL THEN ' (' || e.days || ' gün)' ELSE '' END END,
       'shop:' || gen.ref('en' || e.k), NULL, e.at, 'jeton_noktasi', NULL, jsonb_build_object('sku', e.sku, 'kind', e.kind, 'days', e.days, 'lots', jsonb_build_array(jsonb_build_object('lot', NULL, 'amount', e.price, 'channel', 'jeton_noktasi', 'lockHours', 24))), 0
  FROM gen.ent e WHERE e.source = 'buy' AND e.price > 0;

-- Profile and settings rows.
INSERT INTO privacy_settings (user_id, profile_public, show_online, show_last_seen, show_current_room, dm_from, calls_from, invites_from, updated_at, voice_calls, video_calls, message_push, push_close_only,
                              auto_receive, auto_opener, auto_opener_seen, auto_send, profile_marks, global_hide_name, marks_from)
SELECT u.id, gen.h(u.n) % 20 <> 0, gen.h(u.n * 3) % 8 <> 0, gen.h(u.n * 5) % 6 <> 0, gen.h(u.n * 7) % 5 <> 0,
       (ARRAY['everyone','everyone','everyone','following','mutual'])[1 + gen.h(u.n * 11) % 5], (ARRAY['everyone','everyone','following','nobody'])[1 + gen.h(u.n * 13) % 4],
       (ARRAY['everyone','everyone','following','nobody'])[1 + gen.h(u.n * 17) % 4], u.created_at + interval '3 days', true, gen.h(u.n * 19) % 3 <> 0, true, true,
       gen.h(u.n * 23) % 4 <> 0, true, gen.h(u.n * 29) % 2 = 0, true, gen.h(u.n * 31) % 10 <> 0, false, (ARRAY['everyone','following','following','nobody'])[1 + gen.h(u.n * 37) % 4]
  FROM gen.u u WHERE NOT u.deleted AND (u.n <= 1000 OR gen.h(u.n * 41) % 100 < 50);
INSERT INTO profile_extras (user_id, height_cm, weight_kg, job, languages, zodiac, tags, relationship, education, slogan, country, hide_wealth, hide_charm, updated_at)
SELECT u.id, 150 + gen.h(u.n) % 45, 45 + gen.h(u.n * 3) % 60, (ARRAY['Öğrenci','Mühendis','Öğretmen','Esnaf','Hemşire','Serbest'])[1 + gen.h(u.n * 5) % 6],
       ARRAY['Türkçe'], (ARRAY['Koç','Boğa','İkizler','Yengeç','Aslan','Başak'])[1 + gen.h(u.n * 7) % 6], ARRAY['Müzik'], (ARRAY['Bekar','İlişkisi var','Evli'])[1 + gen.h(u.n * 11) % 3],
       (ARRAY['Lise','Üniversite','Yüksek lisans'])[1 + gen.h(u.n * 13) % 3], CASE WHEN gen.h(u.n * 17) % 3 = 0 THEN 'Hayat güzel' END, 'TR', gen.h(u.n * 19) % 20 = 0, gen.h(u.n * 23) % 25 = 0, u.created_at + interval '1 day'
  FROM gen.u u WHERE NOT u.deleted AND (u.n <= 1000 OR gen.h(u.n * 43) % 100 < 75);
INSERT INTO profile_photos (user_id, url, created_at)
SELECT u.id, '/media/photos/' || u.id || '-' || k || '.jpg', u.created_at + k * interval '1 day'
  FROM gen.u u CROSS JOIN LATERAL generate_series(1, CASE WHEN u.n BETWEEN 101 AND 600 THEN 6 WHEN gen.h(u.n * 47) % 100 < 30 THEN 1 + gen.h(u.n) % 4 ELSE 0 END) k WHERE NOT u.deleted;
INSERT INTO notify_settings (user_id, social, live, invites, agency, updated_at)
SELECT u.id, gen.h(u.n) % 5 <> 0, gen.h(u.n * 3) % 4 <> 0, true, true, u.created_at + interval '2 days' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 53) % 100 < 20;
INSERT INTO relationship_prefs (user_id, updated_at) SELECT u.id, u.created_at + interval '5 days' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 59) % 100 < 8;
INSERT INTO rank_user_preferences (user_id, prefs, updated_at) SELECT u.id, '{"hideRank": false}'::jsonb, u.created_at + interval '5 days' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 61) % 100 < 5;
INSERT INTO guard_settings (user_id, off, threshold) SELECT u.id, gen.h(u.n) % 4 = 0, (gen.h(u.n * 3) % 5) * 10000 FROM gen.u u WHERE u.n BETWEEN 101 AND 600;
INSERT INTO referral_codes (user_id, code, created_at)
SELECT u.id, 'SIMI-' || upper(lpad(to_hex(gen.h(u.n * 67) % 16777216), 6, '0')), u.created_at + interval '1 hour' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 71) % 100 < 30
ON CONFLICT DO NOTHING;
INSERT INTO referrals (invitee_id, inviter_id, status, reason, coins, created_at, settled_at)
SELECT i.id, r.user_id, (ARRAY['paid','paid','pending','refused'])[1 + gen.h(i.n) % 4], CASE WHEN gen.h(i.n) % 4 = 3 THEN 'device' END,
       CASE WHEN gen.h(i.n) % 4 < 2 THEN 500 ELSE 0 END, i.created_at, CASE WHEN gen.h(i.n) % 4 <> 2 THEN i.created_at + interval '7 days' END
  FROM gen.u i JOIN LATERAL (SELECT user_id FROM referral_codes ORDER BY user_id OFFSET (gen.h(i.n * 73) % 1000) LIMIT 1) r ON true
 WHERE i.n > 5000 AND gen.h(i.n * 79) % 100 < 12 AND r.user_id <> i.id;
