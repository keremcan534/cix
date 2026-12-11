-- 8-digit IDs (owners, 10 Dec 2026: the 12-digit ID was long; "8 hane", "Ortası olsun"; docs/KIMLIK_NUMARASI.md).
-- Everyone's own number (users.public_no, 082) becomes 8 digits, given in order from 10100000: the first members get
-- small numbers, yet a number doesn't tell how many accounts there are. 10000000–10099999 is kept back for the
-- founders and the shop's special IDs (given by hand; the counter never goes there). A number is still never changed
-- by the app and never given again (a deleted account's stays with it: the counter doesn't go back).
--   - The accounts there are (3-4 on live, 10 Dec 2026) are numbered again once, oldest first. The old 12-digit
--     numbers are not kept: owners, "önemli değil".
--   - The contact filter lets an 8-digit ID of 10xxxxxx through (contact-filter.mjs userId): about 900 000 accounts;
--     before 10999999 the shape needs widening there too.

DROP TRIGGER users_public_no ON users;
DROP FUNCTION users_public_no();
DROP FUNCTION free_public_no(bigint);
DROP FUNCTION app_public_no(uuid);
ALTER TABLE users DROP CONSTRAINT users_public_no_shape;

CREATE SEQUENCE users_public_no_seq AS bigint START 10100000 MINVALUE 10100000 MAXVALUE 99999999 OWNED BY users.public_no;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM users ORDER BY created_at, id LOOP
    UPDATE users SET public_no = nextval('users_public_no_seq') WHERE id = r.id;
  END LOOP;
END $$;

ALTER TABLE users ALTER COLUMN public_no SET DEFAULT nextval('users_public_no_seq');
ALTER TABLE users ADD CONSTRAINT users_public_no_shape CHECK (public_no BETWEEN 10000000 AND 99999999);
