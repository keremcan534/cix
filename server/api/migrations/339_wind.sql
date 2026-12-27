-- Rüzgâr Gülü (wind.mjs, docs/RUZGAR.md; owners, 24 Dec 2026): our own wheel in the rooms, a web page on similarclub.online
-- played through API oyunları like any provider's game. Its draws run in this server and its coins move only through the
-- API games wallet (game_wallet_tx, signed calls); what else it gives goes into the winner's Çantam. These tables are the
-- wheel's own book, no money of their own.

-- Each wheel's JACKPOT, in thousandths of a coin: a share of every turn goes in, its winner takes the whole coins and it
-- starts again from its seed. Made at the wheel's first turn. The team's test accounts have their own (crew).
CREATE TABLE wind_funds (
  arena  text NOT NULL CHECK (arena IN ('kiyi', 'acik', 'okyanus')),
  crew   boolean NOT NULL,
  milli  bigint NOT NULL CHECK (milli >= 0),
  PRIMARY KEY (arena, crew)
);

-- One press of the key: 1, 10 or 50 turns. state: new (being taken), drawn (decided: `result`, and `coins` to pay), back
-- (given back), refused (the wallet took nothing). settled: the wallet has been told. token: the launch token its wallet
-- calls need, dropped once settled. coins: what it pays, the JACKPOT (`jackpot`) among them; goods and gifts: what the items and
-- the gifts it put in the bag cost in Çarşı.
CREATE TABLE wind_spins (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref         text NOT NULL CHECK (char_length(ref) BETWEEN 8 AND 64),
  token       text,
  arena       text NOT NULL CHECK (arena IN ('kiyi', 'acik', 'okyanus')),
  count       smallint NOT NULL CHECK (count > 0),
  stake       integer NOT NULL CHECK (stake > 0),
  crew        boolean NOT NULL DEFAULT false,
  state       text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'drawn', 'back', 'refused')),
  settled     boolean NOT NULL DEFAULT false,
  coins       bigint NOT NULL DEFAULT 0 CHECK (coins >= 0),
  jackpot     bigint NOT NULL DEFAULT 0 CHECK (jackpot >= 0),
  goods       bigint NOT NULL DEFAULT 0 CHECK (goods >= 0),
  gifts       bigint NOT NULL DEFAULT 0 CHECK (gifts >= 0),
  result      jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ref),
  CHECK ((state = 'drawn') = (result IS NOT NULL))
);
CREATE INDEX wind_spins_due ON wind_spins (id) WHERE NOT settled;
CREATE INDEX wind_spins_time ON wind_spins (created_at);

-- A won frame or entry effect: the winner's row in entitlements, and, once they gave it to someone, that person's (rows
-- there are never deleted, and nothing points into that table).
CREATE TABLE wind_prizes (
  id           bigserial PRIMARY KEY,
  spin         bigint NOT NULL REFERENCES wind_spins(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sku          text NOT NULL,
  days         integer NOT NULL CHECK (days > 0),
  entitlement  bigint NOT NULL,
  given        bigint,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wind_prizes_spin ON wind_prizes (spin);

-- Çantam: a gift the wheel gave (backpack.mjs grantBagGift) and an item it gave, taken back when its winner gives it on.
ALTER TABLE backpack_moves DROP CONSTRAINT IF EXISTS backpack_moves_source_check;
ALTER TABLE backpack_moves ADD CONSTRAINT backpack_moves_source_check CHECK (source IN ('call_task', 'send', 'rocket', 'wind'));
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('buy', 'bridge', 'migrate', 'admin', 'event', 'task', 'level', 'rocket', 'role', 'gift', 'wind'));
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_revoked_why_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_revoked_why_check
  CHECK (revoked_why IN ('iade', 'hesap silindi', 'destek', 'kaldırıldı', 'rol bitti', 'hediye edildi'));

-- The provider and its game, closed: the provider is off, the game waits for admins and the test accounts. Staff open
-- the provider in the panel (API oyunları). The key is made here, stays in this row and is never shown to anyone. The name
-- is the one the app shows (its ledger, its icon in a room), so it has none of the words the stores refuse.
INSERT INTO game_providers (id, name, launch_url, secret, player_salt, money, status, kind)
VALUES ('ruzgar', 'Similar Club Rüzgâr', 'https://similarclub.online/ruzgar/#token={token}',
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), true, 'off', 'standard')
ON CONFLICT (id) DO NOTHING;
INSERT INTO provider_games (id, provider, code, name, icon, category, status, sort, orientation)
VALUES ('ruzgar', 'ruzgar', 'ruzgar', 'Rüzgâr', 'https://similarclub.online/ruzgar/img/simge.webp', 'diger', 'staff', -9, 'portrait')
ON CONFLICT DO NOTHING;
