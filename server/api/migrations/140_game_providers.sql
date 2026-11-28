-- API oyunları (game-providers.mjs, docs/API_OYUNLARI.md): third-party games shown in the app's games section, played
-- on the provider's servers and paid from our wallet by the provider's server-to-server calls (seamless wallet).
-- Nothing here is on until staff add a provider and a game and switch them on.

-- A game provider: its launch address (https, with {token}), the secret its wallet calls are signed with, the salt
-- that makes the player id it sees (never sent anywhere), whether it may take bets (money) and its status.
CREATE TABLE IF NOT EXISTS game_providers (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{1,23}$'),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  launch_url  text NOT NULL CHECK (char_length(launch_url) BETWEEN 12 AND 500),
  secret      text NOT NULL CHECK (char_length(secret) >= 32),
  player_salt text NOT NULL CHECK (char_length(player_salt) >= 32),
  money       boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'off' CHECK (status IN ('off', 'staff', 'on')),
  secret_at   timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES users(id),
  updated_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- One of a provider's games as the app lists it: our id, the provider's code for it, its shelf, whether it is a game of
-- chance (18+, the Cömertlik level of the coin games), its status, order, screen orientation and level.
CREATE TABLE IF NOT EXISTS provider_games (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  provider    text NOT NULL REFERENCES game_providers(id),
  code        text NOT NULL CHECK (char_length(code) BETWEEN 1 AND 100),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  icon        text CHECK (icon IS NULL OR char_length(icon) <= 500),
  category    text NOT NULL DEFAULT 'diger' CHECK (char_length(category) <= 20),
  chance      boolean NOT NULL DEFAULT true,
  status      text NOT NULL DEFAULT 'off' CHECK (status IN ('off', 'staff', 'on')),
  sort        integer NOT NULL DEFAULT 0 CHECK (sort BETWEEN -100000 AND 100000),
  orientation text NOT NULL DEFAULT 'portrait' CHECK (orientation IN ('portrait', 'landscape')),
  min_level   integer NOT NULL DEFAULT 0 CHECK (min_level BETWEEN 0 AND 100),
  created_by  uuid REFERENCES users(id),
  updated_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, code)
);

-- A launch: the token the provider's wallet calls carry (only its hash), whose game, until when it may take bets.
-- Kept 30 days past its end (a late credit still finds its player), and with the account until it is deleted.
CREATE TABLE IF NOT EXISTS game_sessions (
  token_hash  text PRIMARY KEY CHECK (char_length(token_hash) = 64),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider    text NOT NULL REFERENCES game_providers(id),
  game        text NOT NULL REFERENCES provider_games(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS game_sessions_user ON game_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS game_sessions_end ON game_sessions (expires_at);

-- Every wallet call that moved money (or refused a late debit): one row per (provider, txId), the idempotency key.
-- kind debit: a bet (game_leg from game coins, coin_leg from coins); credit: a win (game_leg, paid in game coins
-- only); rollback: a bet given back (ref_tx, what came back to each). state: ok; rolled_back (a debit a rollback gave
-- back); tombstone (a rollback came before its debit: a debit with this txId is refused). request: the call's fields,
-- to tell a retry from a different call with the same txId; result: the stored answer. Ledger rows carry
-- gp:<provider>:<txId> (money-check.mjs `games`). Kept 180 days, deleted with the account; the ledger keeps the trail.
CREATE TABLE IF NOT EXISTS game_wallet_tx (
  provider    text NOT NULL REFERENCES game_providers(id),
  tx_id       text NOT NULL CHECK (char_length(tx_id) BETWEEN 1 AND 100),
  kind        text NOT NULL CHECK (kind IN ('debit', 'credit', 'rollback')),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game        text REFERENCES provider_games(id),
  round_id    text CHECK (round_id IS NULL OR char_length(round_id) <= 100),
  amount      bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),
  game_leg    bigint NOT NULL DEFAULT 0 CHECK (game_leg >= 0),
  coin_leg    bigint NOT NULL DEFAULT 0 CHECK (coin_leg >= 0),
  ref_tx      text CHECK (ref_tx IS NULL OR char_length(ref_tx) <= 100),
  state       text NOT NULL DEFAULT 'ok' CHECK (state IN ('ok', 'rolled_back', 'tombstone')),
  request     jsonb NOT NULL DEFAULT '{}',
  result      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, tx_id)
);
CREATE INDEX IF NOT EXISTS game_wallet_tx_round ON game_wallet_tx (provider, user_id, round_id);
CREATE INDEX IF NOT EXISTS game_wallet_tx_user ON game_wallet_tx (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS game_wallet_tx_time ON game_wallet_tx (created_at);
CREATE INDEX IF NOT EXISTS game_wallet_tx_game ON game_wallet_tx (game, created_at);
