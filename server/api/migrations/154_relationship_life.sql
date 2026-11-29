-- İlişki, Faz 4 (docs/ILISKI_SISTEMI_PLAN.md; relationship-life.mjs): what fills İlişki Merkezi.
--
-- Shared tasks done (once per relationship, task and day or week), Anılarımız (text one partner writes and the other
-- approves, and the server's own cards), the anniversaries reached (once each) and the couple's cover and motto. Who
-- wrote a memory is `by_a` (the bond's a or b), never a user id: the people are the bond's.

CREATE TABLE IF NOT EXISTS relationship_task_done (
  bond_id  bigint NOT NULL REFERENCES bonds(id) ON DELETE CASCADE,
  task     text NOT NULL,
  -- The day (a daily task) or the week's Monday (a weekly one), in Istanbul.
  period   date NOT NULL,
  done_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bond_id, task, period)
);

CREATE TABLE IF NOT EXISTS relationship_memories (
  id          bigserial PRIMARY KEY,
  bond_id     bigint NOT NULL REFERENCES bonds(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('text', 'start', 'level', 'anniversary', 'award')),
  -- The writer of a text memory: the bond's a (true) or b (false); null on the server's cards.
  by_a        boolean,
  body        text CHECK (char_length(body) <= 1000),
  cover       text NOT NULL DEFAULT 'gul',
  data        jsonb NOT NULL DEFAULT '{}',
  -- The other partner's yes (text); the server's cards are approved at once.
  approved_at timestamptz,
  -- A phone's request id (text, once) or the card's own key ('sys:start', 'sys:level:3', …).
  ref         text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  deleted_by  text CHECK (deleted_by IN ('a', 'b', 'staff')),
  UNIQUE (bond_id, ref),
  CHECK ((kind = 'text') = (by_a IS NOT NULL AND body IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS relationship_memories_bond ON relationship_memories (bond_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS relationship_memories_text ON relationship_memories (created_at DESC) WHERE kind = 'text';

CREATE TABLE IF NOT EXISTS relationship_anniversaries (
  bond_id     bigint NOT NULL REFERENCES bonds(id) ON DELETE CASCADE,
  days        integer NOT NULL,
  reached_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bond_id, days)
);

-- The couple's cover and motto (both agreed); a change one asked for, waiting for the other: { cover?, motto?, byA, at }.
ALTER TABLE bonds
  ADD COLUMN IF NOT EXISTS rel_cover text,
  ADD COLUMN IF NOT EXISTS rel_motto text CHECK (char_length(rel_motto) <= 200),
  ADD COLUMN IF NOT EXISTS rel_pending jsonb;

-- Today's relationships: their start card (on the day they began) and their levels' cards, and the anniversaries
-- they have passed already marked reached on the day they passed them (nobody is told of one, nor sees it celebrated).
INSERT INTO relationship_memories (bond_id, kind, data, approved_at, ref, created_at)
SELECT x.id, 'start', jsonb_build_object('gift', x.proposal_gift), x.accepted_at, 'sys:start', x.accepted_at
  FROM bonds x JOIN relationship_members m ON m.bond_id = x.id AND m.user_id = x.a
 WHERE x.status = 'active' AND x.accepted_at IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO relationship_anniversaries (bond_id, days, reached_at)
SELECT x.id, d, x.accepted_at + (d - 1) * interval '1 day'
  FROM bonds x JOIN relationship_members m ON m.bond_id = x.id AND m.user_id = x.a
 CROSS JOIN unnest(ARRAY[7, 30, 100, 180, 365, 500, 1000]) AS d
 WHERE x.status = 'active' AND x.accepted_at IS NOT NULL
   AND (now() AT TIME ZONE 'Europe/Istanbul')::date - (x.accepted_at AT TIME ZONE 'Europe/Istanbul')::date + 1 >= d
ON CONFLICT DO NOTHING;
