-- Duyurular: metin en çok 4000 karakter (owners, 13 Dec 2026: 1000 sürüm duyurusuna yetmedi).
ALTER TABLE team_notices DROP CONSTRAINT IF EXISTS team_notices_body_check;
ALTER TABLE team_notices ADD CONSTRAINT team_notices_body_check CHECK (char_length(body) <= 4000);
