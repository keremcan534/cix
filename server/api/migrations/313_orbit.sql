-- Yörünge (orbit.mjs, docs/YORUNGE.md; owners, 22 Dec 2026): our own web game on similarclub.online, played through API
-- oyunları like any provider's game. Its rounds run in this server and its coins move only through the API games
-- wallet (game_wallet_tx, signed calls); these two tables are the game's own book of rounds, no money of their own.

-- A round everyone flies in: its crash point (hundredths, drawn at the start; 0: it blows up on the pad) and the house
-- share it was drawn with. state: bet, fly, done, void (a restart cut it off).
CREATE TABLE orbit_rounds (
  id          bigserial PRIMARY KEY,
  crash       integer NOT NULL CHECK (crash >= 0),
  house_pct   integer NOT NULL CHECK (house_pct BETWEEN 0 AND 100),
  state       text NOT NULL DEFAULT 'bet' CHECK (state IN ('bet', 'fly', 'done', 'void')),
  launched_at timestamptz,
  ended_at    timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orbit_rounds_time ON orbit_rounds (created_at);

-- One fuel someone took on board. state: open (taken, or being taken), win / loss (how the round ended for it), back
-- (given back), refused (the wallet took nothing). settled: the wallet has been told. token: the launch token its wallet
-- calls need, dropped once settled. cashed: where it left, in hundredths; payout: on the person's first fuel of the round.
CREATE TABLE orbit_fuel (
  id          bigserial PRIMARY KEY,
  round       bigint NOT NULL REFERENCES orbit_rounds(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref         text NOT NULL CHECK (char_length(ref) BETWEEN 8 AND 64),
  token       text,
  amount      integer NOT NULL CHECK (amount > 0),
  auto        integer CHECK (auto IS NULL OR auto > 100),
  cashed      integer,
  payout      bigint NOT NULL DEFAULT 0 CHECK (payout >= 0),
  state       text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'win', 'loss', 'back', 'refused')),
  settled     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ref)
);
CREATE INDEX orbit_fuel_round ON orbit_fuel (round, user_id);
CREATE INDEX orbit_fuel_due ON orbit_fuel (id) WHERE NOT settled;

-- The provider and its game, closed: the provider is off, the game waits for admins and the test accounts. Staff open
-- the provider in the panel (API oyunları). The key is made here, stays in this row and is never shown to anyone.
INSERT INTO game_providers (id, name, launch_url, secret, player_salt, money, status, kind)
VALUES ('yorunge', 'Similar Club', 'https://similarclub.online/yorunge/#token={token}',
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), true, 'off', 'standard')
ON CONFLICT (id) DO NOTHING;
INSERT INTO provider_games (id, provider, code, name, icon, category, status, sort, orientation)
VALUES ('yorunge', 'yorunge', 'yorunge', 'Yörünge', 'https://similarclub.online/yorunge/img/ikon.webp', 'crash', 'staff', -10, 'portrait')
ON CONFLICT DO NOTHING;
