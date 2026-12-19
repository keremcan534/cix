-- Panelde yazılan adların ve duyuruların çevirisi (owners, 20 Dec 2026; auto-words.mjs, docs/DIL.md): staff write Turkish
-- only; the server writes the English and Azerbaijani of each text once. A changed text is a new row. en and az NULL:
-- not translated yet (tries, retry_at) and shown in Turkish. `tr` can be long (a notice), so its md5 is the key.
CREATE TABLE IF NOT EXISTS auto_words (
  id         bigserial PRIMARY KEY,
  tr         text NOT NULL CHECK (char_length(tr) BETWEEN 1 AND 4000),
  en         text,
  az         text,
  tries      smallint NOT NULL DEFAULT 0,
  retry_at   timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((en IS NULL) = (az IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS auto_words_tr ON auto_words (md5(tr));
-- Grows with each translation that arrives: part of the catalog's version, so phones read the names again.
ALTER TABLE auto_words ADD COLUMN IF NOT EXISTS rev bigint NOT NULL DEFAULT 0;
CREATE SEQUENCE IF NOT EXISTS auto_words_rev;
