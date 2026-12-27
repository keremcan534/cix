-- Hemen Tanış çağrısı (match-rings.mjs; owners, 27 Dec 2026: "erkek sıraya girince uygun kadın yayıncılara 'Biri tanışmak
-- istiyor · Katıl' kartı çıksın, ilk basan görüşsün"): one row each time a waiting man rings the streamers in the app.
-- It is open for 40 seconds while he waits (match_queue); call_id is the match somebody joined, null when nobody did.
-- The closed rows are kept 30 days: how often nobody was free, and the limit against raining cards by leaving and joining.
CREATE TABLE match_rings (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  mode text NOT NULL CHECK (mode IN ('voice', 'video')),
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  call_id bigint REFERENCES calls(id)
);
CREATE UNIQUE INDEX match_rings_open ON match_rings (user_id) WHERE ended_at IS NULL;
CREATE INDEX match_rings_user ON match_rings (user_id, created_at);
CREATE INDEX match_rings_call ON match_rings (call_id) WHERE call_id IS NOT NULL;
CREATE INDEX match_rings_age ON match_rings (created_at);
