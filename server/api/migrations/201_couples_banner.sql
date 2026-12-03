-- Çiftler Sıralaması banner (owners, 3 Dec 2026): Odalar's sliding banners open the couples' ranking. Its picture ships
-- with the app (app/assets/banners/ciftler-siralamasi.webp); second in the order, after Ajans Başvurusu. An older app
-- without the picture leaves it out. Staff turn it off or move it in Banner Yönetimi.
INSERT INTO banners (title, subtitle, cta, link, art, show_text, accent, enabled, first_on_at, sort, audience)
SELECT 'Çiftler Sıralaması', '', '', '/iliski/siralama', 'ciftler-siralamasi', false, 'pembe', true, now(), 0, 'all'
 WHERE NOT EXISTS (SELECT 1 FROM banners WHERE art = 'ciftler-siralamasi');
