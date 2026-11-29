-- İlişki, Faz 2 (docs/ILISKI_SISTEMI_PLAN.md; relationship-xp.mjs): İlişki Deneyim Puanı (İDP) and the Kalp Seviyesi.
--
-- Every point comes from an event with a key of its own (relationship_xp_events, one row per source event: a gift,
-- a day's visit, ten minutes in a room…), so nothing counts twice; the applier gives it what the day's caps allow
-- (`granted`, NULL until then) and adds it to the relationship (bonds.xp). A correction (a refunded gift, staff) is an
-- event too, negative. relationship_days keeps a couple's day: what each did and what each source gave.

ALTER TABLE bonds
  ADD COLUMN IF NOT EXISTS xp bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
  -- The Kalp Seviyesi of xp with the steps of the last write (Canlı ayarlar rel_levels); heart_said: the level both
  -- were last told of (a notice and a live event once per level); heart_seen_a / _b: the level each one's phone
  -- celebrated (the level-up plays once, never again on the next start).
  ADD COLUMN IF NOT EXISTS heart_level integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS heart_said integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS heart_seen_a integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS heart_seen_b integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS relationship_xp_events (
  id          bigserial PRIMARY KEY,
  bond_id     bigint NOT NULL REFERENCES bonds(id),
  -- visit, chat, room, voice, task, game, memory, event, gift (amount in coins), day, admin, migration.
  source      text NOT NULL CHECK (source ~ '^[a-z]{2,16}$'),
  source_key  text NOT NULL CHECK (char_length(source_key) <= 120),
  -- Who of the two did it (true: bonds.a, false: bonds.b, NULL: both or neither).
  by_a        boolean,
  amount      bigint NOT NULL,
  granted     integer,
  day         date NOT NULL,
  note        text CHECK (char_length(note) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  applied_at  timestamptz,
  UNIQUE (bond_id, source_key)
);
CREATE INDEX IF NOT EXISTS relationship_xp_events_due ON relationship_xp_events (id) WHERE granted IS NULL;
CREATE INDEX IF NOT EXISTS relationship_xp_events_bond ON relationship_xp_events (bond_id, id DESC);

CREATE TABLE IF NOT EXISTS relationship_days (
  bond_id     bigint NOT NULL REFERENCES bonds(id),
  day         date NOT NULL,
  visit_a     boolean NOT NULL DEFAULT false,
  visit_b     boolean NOT NULL DEFAULT false,
  msg_a       integer NOT NULL DEFAULT 0,
  msg_b       integer NOT NULL DEFAULT 0,
  room_sec    integer NOT NULL DEFAULT 0,
  voice_sec   integer NOT NULL DEFAULT 0,
  gift_coins  bigint NOT NULL DEFAULT 0,
  -- Each one did something that counts today (visit, message, the room, a gift): both make a valid day.
  act_a       boolean NOT NULL DEFAULT false,
  act_b       boolean NOT NULL DEFAULT false,
  xp          integer NOT NULL DEFAULT 0,
  xp_visit    integer NOT NULL DEFAULT 0,
  xp_chat     integer NOT NULL DEFAULT 0,
  xp_room     integer NOT NULL DEFAULT 0,
  xp_voice    integer NOT NULL DEFAULT 0,
  xp_task     integer NOT NULL DEFAULT 0,
  xp_game     integer NOT NULL DEFAULT 0,
  xp_memory   integer NOT NULL DEFAULT 0,
  xp_event    integer NOT NULL DEFAULT 0,
  xp_gift     integer NOT NULL DEFAULT 0,
  xp_day      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bond_id, day)
);

-- Kalp görselleri (bond-looks.mjs): the panel's Bağ işaretleri page designs the hearts too, as kind 'kalp'.
ALTER TABLE bond_looks DROP CONSTRAINT IF EXISTS bond_looks_kind_check;
ALTER TABLE bond_looks ADD CONSTRAINT bond_looks_kind_check CHECK (kind IN ('cift', 'kardes', 'baci', 'agabey', 'abla', 'yenge', 'enishte', 'kanka', 'kalp'));

-- The relationships of today start with their points (owners' decision 5: coins / 100 + talk points, what the nights
-- took given back already by 151), at the level those reach with the spec's steps, celebrated (no level-up plays for
-- a level they had), and one event says where the points came from.
UPDATE bonds x SET xp = x.gift_coins / 100 + x.talk_points
 WHERE x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id);
UPDATE bonds x SET heart_level = (SELECT count(*)::int FROM unnest(ARRAY[0, 500, 1500, 4000, 10000, 25000, 60000, 150000, 350000, 750000]::bigint[]) t WHERE t <= x.xp)
 WHERE x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id);
UPDATE bonds x SET heart_said = heart_level, heart_seen_a = heart_level, heart_seen_b = heart_level
 WHERE x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id);
INSERT INTO relationship_xp_events (bond_id, source, source_key, amount, granted, day, note, applied_at)
SELECT x.id, 'migration', 'migration', x.xp, x.xp, (now() AT TIME ZONE 'Europe/Istanbul')::date, 'Çift bağından taşındı: jeton / 100 + sohbet puanı', now()
  FROM bonds x WHERE x.xp > 0 AND x.status = 'active' AND EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)
ON CONFLICT (bond_id, source_key) DO NOTHING;
