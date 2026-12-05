SET synchronous_commit = off; SET work_mem = '512MB';
-- Similar Ekibi broadcasts (target NULL) and banners.
INSERT INTO team_notices (kind, title, body, image_url, link, target, banner, ends_at, created_by, created_at)
SELECT (ARRAY['update','event','rule','notice','reward'])[1 + k % 5], 'Duyuru ' || k, 'SimilarClub ekibinden duyuru: yeni özellikler ve etkinlikler. #' || k,
       CASE WHEN k % 4 = 0 THEN '/media/notices/' || k || '.jpg' END, CASE WHEN k % 3 = 0 THEN '/etkinlikler' END, NULL, k % 10 = 0,
       CASE WHEN k % 10 = 0 THEN now() - interval '390 days' + k * interval '1 day' + interval '7 days' END,
       (SELECT id FROM gen.u WHERE n = 4 + k % 5), now() - interval '390 days' + k * interval '1 day'
  FROM generate_series(1, 330) k;
-- Personal notices from staff (no category).
INSERT INTO team_notices (kind, title, body, link, target, created_by, created_at)
SELECT 'notice', 'Ekipten mesaj', 'Hesabınla ilgili bir bilgilendirme var.', NULL, u.id, (SELECT id FROM gen.u WHERE n = 4 + k % 5), u.created_at + (now() - u.created_at) * random()
  FROM generate_series(1, 20000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 1.5) WHERE NOT u.deleted;
-- SimilarClub Sistem notices (category + ref), ~1.8M: streamers and hot accounts get most.
CREATE UNLOGGED TABLE gen.tn (target_n int, category text, ref text, at timestamptz);
-- PK results: 500k, 60% to streamers.
INSERT INTO gen.tn SELECT CASE WHEN gen.h(k) % 100 < 60 THEN 101 + floor(500 * power((gen.h(k * 3) % 10000) / 10000.0, 2))::int ELSE gen.pick((gen.h(k * 5) % 1000000) / 1000000.0, 2) END, 'pk', 'pk:' || k, NULL FROM generate_series(1, 300000) k;
-- Daily message summaries and quota warnings for streamers (on ~60% / ~45% of their days).
INSERT INTO gen.tn SELECT s, 'message_summary', 'msgsum:' || d::date, d FROM generate_series(111, 600) s CROSS JOIN generate_series(now() - interval '300 days', now() - interval '1 day', interval '1 day') d WHERE gen.h(s * 1000 + extract(doy FROM d)::int) % 100 < 60;
INSERT INTO gen.tn SELECT s, 'quota', 'quota:auto:' || d::date, d FROM generate_series(101, 600) s CROSS JOIN generate_series(now() - interval '300 days', now() - interval '1 day', interval '1 day') d WHERE gen.h(s * 2000 + extract(doy FROM d)::int) % 100 < 45;
-- Monthly VIP evaluations.
INSERT INTO gen.tn SELECT u.n, 'vip', 'vip:' || to_char(m, 'YYYY-MM'), m FROM users x JOIN gen.u u ON u.id = x.id CROSS JOIN generate_series(date_trunc('month', now() - interval '11 months'), date_trunc('month', now()), interval '1 month') m WHERE x.svip_xp >= 25000 AND m > u.created_at;
-- Calls: the earner's earnings and the payer's receipt.
INSERT INTO gen.tn SELECT e.n, CASE k.mode WHEN 'voice' THEN 'voice_call' ELSE 'video_call' END, 'call:' || k.id, k.ended_at FROM calls k JOIN gen.u e ON e.id = k.earner WHERE k.status = 'ended' AND k.minutes > 0;
INSERT INTO gen.tn SELECT p.n, 'call_paid', 'callpaid:' || k.id, k.ended_at FROM calls k JOIN gen.u p ON p.id = k.payer WHERE k.status = 'ended' AND k.minutes > 0;
-- The rest.
INSERT INTO gen.tn SELECT 101 + floor(500 * power((gen.h(k * 7) % 10000) / 10000.0, 2))::int, 'message_reward', 'msgrew:' || k, NULL FROM generate_series(1, 70000) k;
INSERT INTO gen.tn SELECT gen.pick((gen.h(k * 11) % 1000000) / 1000000.0, 2), 'bond', 'bond:' || k, NULL FROM generate_series(1, 90000) k;
INSERT INTO gen.tn SELECT gen.pick((gen.h(k * 13) % 1000000) / 1000000.0, 2), 'bag_gift', 'bag:' || k, NULL FROM generate_series(1, 60000) k;
INSERT INTO gen.tn SELECT gen.pick((gen.h(k * 17) % 1000000) / 1000000.0, 2), 'event_reward', 'event:' || k, NULL FROM generate_series(1, 60000) k;
INSERT INTO gen.tn SELECT u.n, 'bonus', 'bonus:' || p.ref, p.created_at FROM purchases p JOIN gen.u u ON u.id = p.user_id WHERE p.bonus > 0;
INSERT INTO gen.tn SELECT u.n, 'rocket', 'rocket:' || l.ref, l.created_at FROM coin_lots l JOIN gen.u u ON u.id = l.user_id WHERE l.channel = 'ugurlu';
INSERT INTO gen.tn SELECT s, 'performance', 'perf:' || w::date, w FROM generate_series(131, 600) s CROSS JOIN generate_series(now() - interval '100 days', now(), interval '7 days') w;
INSERT INTO gen.tn SELECT u.n, 'withdrawal', 'withdrawal:' || w.id, w.decided_at FROM withdrawals w JOIN gen.u u ON u.id = w.user_id WHERE w.decided_at IS NOT NULL;
INSERT INTO gen.tn SELECT gen.pick((gen.h(k * 19) % 1000000) / 1000000.0, 2), 'rank', 'rank:' || k, NULL FROM generate_series(1, 50000) k;
INSERT INTO gen.tn SELECT u.n, 'streamer_rights', 'woman-verify:2026-11', now() - interval '20 days' FROM gen.u u JOIN users x ON x.id = u.id WHERE u.gender = 'Kadın' AND x.woman_verified_at IS NULL AND NOT u.deleted;
DELETE FROM gen.tn t USING gen.u u WHERE u.n = t.target_n AND u.deleted;
INSERT INTO team_notices (kind, title, body, link, target, category, ref, data, created_at)
SELECT CASE t.category WHEN 'event_reward' THEN 'event' WHEN 'performance' THEN 'notice' WHEN 'quota' THEN 'notice' WHEN 'bond' THEN 'notice' WHEN 'vip' THEN 'notice' WHEN 'rank' THEN 'notice' WHEN 'streamer_rights' THEN 'notice' WHEN 'withdrawal' THEN 'notice' ELSE 'reward' END,
       CASE t.category WHEN 'pk' THEN 'PK sonucu' WHEN 'message_summary' THEN 'Günlük mesaj kazancın' WHEN 'quota' THEN '🔔 Otomatik mesaj hakkın bitti' WHEN 'vip' THEN 'VIP aylık değerlendirmen'
                       WHEN 'voice_call' THEN 'Sesli arama kazancı' WHEN 'video_call' THEN 'Görüntülü arama kazancı' WHEN 'call_paid' THEN 'Görüşme bilgisi' WHEN 'message_reward' THEN 'Mesaj kazancı'
                       WHEN 'bond' THEN 'Bağ bildirimi' WHEN 'bag_gift' THEN 'Çanta hediyesi' WHEN 'event_reward' THEN 'Etkinlik ödülü' WHEN 'bonus' THEN 'İlk alım hediyesi' WHEN 'rocket' THEN 'Roket ödülü'
                       WHEN 'performance' THEN 'Haftalık performans' WHEN 'withdrawal' THEN 'Çekim talebin' WHEN 'rank' THEN 'Rütbe bildirimi' ELSE 'Kadın hesap doğrulaması' END,
       'Ayrıntılar SimilarClub Sistem sohbetinde.', CASE WHEN t.category IN ('quota','message_summary') THEN '/yayinci/mesajlar' END,
       u.id, t.category, t.ref, '{}'::jsonb,
       coalesce(least(t.at, now()), u.created_at + (now() - u.created_at) * sqrt((gen.h(hashtext(t.ref) + t.target_n) % 10000) / 10000.0))
  FROM gen.tn t JOIN gen.u u ON u.n = t.target_n
 ORDER BY 9
ON CONFLICT DO NOTHING;
-- Read marks.
INSERT INTO team_notice_seen (user_id, last_id)
SELECT target, max(id) - (gen.h(hashtext(target::text)) % 5) FROM team_notices WHERE target IS NOT NULL GROUP BY target HAVING gen.h(hashtext(target::text)) % 10 < 7;
