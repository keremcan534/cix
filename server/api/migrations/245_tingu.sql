-- API oyunları, 12 Dec 2026 (owners): TingU, the first provider, and the money rules of the games section.
--
-- A provider has a kind: 'standard' calls our own wallet contract (POST /api/games/wallet/<id>, JSON, HMAC), 'tingu'
-- calls TingU's (POST /api/games/wallet/<id>/userinfo|balance|reimburse, a form, TingU's MD5 signature with the key
-- TingU gives: staff enter it, it is never made here). ips: where its calls may come from (empty: anywhere).
ALTER TABLE game_providers ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'standard' CHECK (kind IN ('standard', 'tingu'));
ALTER TABLE game_providers ADD COLUMN IF NOT EXISTS ips text[] NOT NULL DEFAULT '{}';

-- A game may have its own launch address (TingU: every game has its own page); without one the provider's is used.
ALTER TABLE provider_games ADD COLUMN IF NOT EXISTS launch_url text CHECK (launch_url IS NULL OR char_length(launch_url) BETWEEN 12 AND 500);

-- The number a provider knows a person by (TingU asks for a number): random, one per provider and person, never our
-- id. Deleted with the account.
CREATE TABLE IF NOT EXISTS game_players (
  provider   text NOT NULL REFERENCES game_providers(id),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  num        bigint NOT NULL CHECK (num BETWEEN 1000000000 AND 9999999999),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, user_id),
  UNIQUE (provider, num)
);

-- TingU's incrId: grows with every wallet answer, so the game shows the newest balance.
CREATE SEQUENCE IF NOT EXISTS game_wallet_incr;

-- A game's win is a normal coin from 12 Dec 2026 (owners: "kazandım hediye attım fark yok"): its own channel 'oyun'
-- (wallet.mjs), spent anywhere; like every coin nobody bought, what it pays for never counts for Cömertlik.
ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web', 'hosgeldin', 'davet', 'oyun'));

-- A key a provider gives (TingU's has 32 characters) may be shorter than the ones made here (64).
ALTER TABLE game_providers DROP CONSTRAINT IF EXISTS game_providers_secret_check;
ALTER TABLE game_providers ADD CONSTRAINT game_providers_secret_check CHECK (char_length(secret) >= 16);
