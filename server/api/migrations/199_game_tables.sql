-- Oyun masası (tables.mjs, owners 2 Dec 2026): the one free game table a room may have (Okey, Pişti, Batak). Nothing here
-- is money: no stake, no prize. `players`: the people seated now (bots are only in the state); `state`: the table as
-- tables/rules.mjs keeps it, every hand in it, never sent whole. Kept while it is played; see tables.mjs.
CREATE TABLE IF NOT EXISTS game_tables (
  room_id    uuid PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
  game       text NOT NULL CHECK (game IN ('okey', 'pisti', 'batak')),
  opened_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  players    uuid[] NOT NULL DEFAULT '{}',
  state      jsonb NOT NULL,
  -- Starts at the time it was opened (ms) and grows by one: a phone never takes an older table for a newer one.
  version    bigint NOT NULL,
  -- When the turn on now started (a person's clock), and the last change (a bot's next move).
  turn_at    timestamptz NOT NULL DEFAULT now(),
  acted_at   timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_tables_players ON game_tables USING gin (players);
CREATE INDEX IF NOT EXISTS game_tables_acted ON game_tables (acted_at);
