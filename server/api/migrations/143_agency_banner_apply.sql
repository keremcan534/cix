-- Ajans Başvurusu banner (owners, 29 Nov 2026): it opens only the agency application (/ajans?basvuru=1), no longer
-- the agency screen with "Ajansa katıl" beside it. Only a banner the panel hasn't changed: an owner's own link stays.
-- An older app ignores the parameter and opens the agency screen as before.
UPDATE banners SET link = '/ajans?basvuru=1' WHERE art = 'ajans-basvurusu' AND link = '/ajans';
UPDATE banners SET subtitle = 'Kendi ajansını kur' WHERE art = 'ajans-basvurusu' AND subtitle = 'Kendi ajansını kur veya güçlü bir ekibe katıl';
