-- 18 new voice waves (owners, 28 Nov 2026: "oyuna 15-20 ses dalgası daha", then "aşırı havalı"; shop-items.mjs,
-- docs/MAGAZA_YONETIMI.md). They are the team's own waves ('sw' and a number), as if added in Yönetim › Mağaza, so the
-- panel changes or removes any of them (name, price, colours, style, on the shelf, order) without an app update. Kept for
-- good (days 0), no VIP level, at the top of the shelf in this order (cheapest first), as a wave added in the panel goes
-- to the top. The new APK draws every one with Skia (neon, glow, fire, an aurora…: app components/room/wave-skia).
--   - Four use the styles every app with the panel's waves draws (sparkle, double, ripple, spin): they show on the APKs
--     out there as soon as the server has them (in their plain look there).
--   - Fourteen use the new styles (WAVE_STYLES newApp): an older app reads none of them, so it leaves those out of its
--     shop and draws the plain ring for whoever wears one; the new APK draws them.
-- A wave whose name is already taken (the team's or an app's renamed one) is skipped, never doubled.
WITH v (n, name, style, colors, price) AS (
  VALUES
    (1, 'Kar Tanesi', 'sparkle', '["#A8E6FF", "#FFFFFF"]', 2000),
    (2, 'Buz Kristali', 'double', '["#E0FBFF", "#5AC8FA"]', 2500),
    (3, 'Yakut Halka', 'ripple', '["#FF2D55"]', 2500),
    (4, 'Gün Batımı', 'spin', '["#FF5E3A", "#FFB340", "#FF2D55", "#FFD60A"]', 3000),
    (5, 'Ateş Böceği', 'dots', '["#FFD60A", "#FF9F0A"]', 3500),
    (6, 'Ses Dalgası', 'flow', '["#13D9DF", "#3D9BFF", "#FF5FA2"]', 4000),
    (7, 'Yıldız Tozu', 'dots', '["#FFFFFF", "#FFD60A"]', 4000),
    (8, 'Ekolayzır', 'bars', '["#13D9DF", "#3D9BFF"]', 4500),
    (9, 'Kalp Atışı', 'pulse', '["#FF2D55", "#FF8FB1"]', 4500),
    (10, 'Renk Dalgası', 'flow', '["#FF3B30", "#FFD60A", "#34C759", "#3D9BFF"]', 5000),
    (11, 'Kuyruklu Yıldız', 'comet', '["#3D9BFF", "#FFFFFF"]', 5500),
    (12, 'Disko', 'bars', '["#FF2D55", "#FFD60A", "#13D9DF", "#34C759"]', 6000),
    (13, 'Elektrik', 'electric', '["#E0FBFF", "#3D9BFF"]', 6500),
    (14, 'Çift Yörünge', 'orbit', '["#F6BD60", "#FFFFFF"]', 7000),
    (15, 'Kuzey Işıkları', 'aurora', '["#34C759", "#13D9DF", "#3D9BFF", "#FF5FA2"]', 7500),
    (16, 'Alev Çemberi', 'flame', '["#FFD60A", "#FF3B30"]', 8000),
    (17, 'Mavi Alev', 'flame', '["#B9F2FF", "#3D9BFF"]', 8500),
    (18, 'Altın Frekans', 'bars', '["#F6BD60", "#FFE29A"]', 9000)
),
top AS (
  -- Above every wave there is now (the app's own sit at 1000 and after until moved): as shop-items.mjs firstSort.
  SELECT LEAST(1, coalesce((SELECT min(sort) FROM shop_items WHERE kind = 'wave' AND deleted_at IS NULL), 1)) - 19 AS at
),
added AS (
  INSERT INTO shop_items (id, kind, name, price, days, min_vip, enabled, sort, look)
  SELECT 'sw' || nextval('shop_item_no'), 'wave', v.name, v.price, 0, 0, true, top.at + v.n, jsonb_build_object('style', v.style, 'colors', v.colors::jsonb)
    FROM v, top
   WHERE NOT EXISTS (SELECT 1 FROM shop_items s WHERE s.kind = 'wave' AND s.deleted_at IS NULL AND lower(s.name) = lower(v.name))
   ORDER BY v.n
  RETURNING *
)
-- Yönetim's history shows each as added, by nobody (the server), with the owners' request.
INSERT INTO audit_events (actor, action, target, detail)
SELECT NULL, 'shop.create', NULL,
       jsonb_build_object('item', a.id, 'before', NULL, 'why', 'Sahiplerin isteği (28 Kasım 2026): 18 yeni ses dalgası',
                          'after', to_jsonb(a) - ARRAY['created_at', 'updated_at', 'created_by', 'updated_by', 'rev', 'job_at', 'job_tries'])
  FROM added a;
