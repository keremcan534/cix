-- Hemen Tanış, the other way round (match-rings.mjs; owners, 31 Dec 2026: "yayıncı girince uygulaması açık olan bir odada
-- aktif bulunmayan tüm erkeklere 'Biri seninle tanışmak istiyor · Katıl' çıksın, ilk basan konuşsun"): a waiting streamer's
-- ring (match_rings) reaches men too. One row for each card a man's app was given: it is his count of the day, and what
-- the owners look at before anything more is sent (joined_at: he pressed "Katıl" and they were connected).
CREATE TABLE match_ring_cards (
  ring_id bigint NOT NULL REFERENCES match_rings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz,
  PRIMARY KEY (ring_id, user_id)
);
CREATE INDEX match_ring_cards_user ON match_ring_cards (user_id, created_at);
-- Ana Sayfa's smiley › "Tanışma isteği al" (privacy.mjs matchCards): off, no such card comes.
ALTER TABLE privacy_settings ADD COLUMN IF NOT EXISTS match_cards boolean NOT NULL DEFAULT true;
