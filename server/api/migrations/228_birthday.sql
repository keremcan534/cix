-- Doğum günü (birthday.mjs, docs/DOGUM_GUNU.md): once a year per person. A row is written with the gifts in one
-- transaction, so a second server or a retry gives nothing twice; a birth date corrected later by support (it is set
-- once) can't bring a second celebration in the same year. `day` is the Türkiye day it was given: the rooms show
-- "bugün doğum günü" only on it.
CREATE TABLE birthday_gifts (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year     smallint NOT NULL CHECK (year BETWEEN 2026 AND 2200),
  day      date NOT NULL,
  gender   text CHECK (gender IN ('Kadın', 'Erkek')),
  at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, year)
);
CREATE INDEX birthday_gifts_day ON birthday_gifts (day);

-- The daily look-up: whose birthday is today, by month and day of the birth date.
CREATE INDEX users_birthday ON users ((extract(month FROM birth_date)::int), (extract(day FROM birth_date)::int))
  WHERE birth_date IS NOT NULL AND deleted_at IS NULL;
