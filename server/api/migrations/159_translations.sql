-- Oda mesaj çevirisi (rank-translate.mjs; the owners' decision 6, 29 Nov 2026: Google Cloud Translation, a daily
-- ceiling): translations already made (by a hash of the text, no one's id or name; kept 30 days, so a repeat uses no
-- quota and costs nothing), and how many characters all translations of a day used (the ceiling). Going back: drop both.
CREATE TABLE translation_cache (
  hash text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),
  source text,
  translated text NOT NULL CHECK (char_length(translated) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX translation_cache_created ON translation_cache (created_at);
CREATE TABLE translation_daily (
  day text PRIMARY KEY CHECK (day ~ '^\d{4}-\d{2}-\d{2}$'),
  chars integer NOT NULL DEFAULT 0 CHECK (chars >= 0)
);
