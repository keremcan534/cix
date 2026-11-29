-- İlişki, Faz 3 (docs/ILISKI_SISTEMI_PLAN.md; relationship-ranks.mjs): Çift Sıralaması.
--
-- The boards are worked out from relationship_days (152) and the relationships; these tables keep what must last:
-- each board's places at the start of a day (a row's change), each closed week and month (once: its first row is the
-- claim), its final places and the awards it gave. Nothing here holds money: awards are looks only (spec §15).

-- Shared tasks and relationship events per day (Faz 4 fills them): the weekly score counts them.
ALTER TABLE relationship_days
  ADD COLUMN IF NOT EXISTS tasks integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS events integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS relationship_rank_marks (
  board    text NOT NULL,
  day      date NOT NULL,
  bond_id  bigint NOT NULL REFERENCES bonds(id) ON DELETE CASCADE,
  rank     integer NOT NULL,
  PRIMARY KEY (board, day, bond_id)
);

CREATE TABLE IF NOT EXISTS relationship_rank_closings (
  board         text NOT NULL CHECK (board IN ('week', 'month')),
  period_start  date NOT NULL,
  closed_at     timestamptz NOT NULL DEFAULT now(),
  -- Who closed it by hand (staff, audited); null: the server's own tick. couples < 0: skipped (before the boards began).
  closed_by     uuid,
  couples       integer,
  awards        integer,
  PRIMARY KEY (board, period_start)
);

CREATE TABLE IF NOT EXISTS relationship_rank_results (
  board         text NOT NULL,
  period_start  date NOT NULL,
  rank          integer NOT NULL,
  bond_id       bigint NOT NULL REFERENCES bonds(id) ON DELETE CASCADE,
  score         numeric(7, 1) NOT NULL,
  parts         jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (board, period_start, bond_id),
  FOREIGN KEY (board, period_start) REFERENCES relationship_rank_closings (board, period_start)
);
CREATE INDEX IF NOT EXISTS relationship_rank_results_rank ON relationship_rank_results (board, period_start, rank);

CREATE TABLE IF NOT EXISTS relationship_awards (
  id            bigserial PRIMARY KEY,
  bond_id       bigint NOT NULL REFERENCES bonds(id) ON DELETE CASCADE,
  board         text NOT NULL CHECK (board IN ('week', 'month')),
  period_start  date NOT NULL,
  rank          integer NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('gold', 'silver', 'bronze', 'tag')),
  title         text NOT NULL,
  starts_at     timestamptz NOT NULL DEFAULT now(),
  ends_at       timestamptz NOT NULL,
  UNIQUE (bond_id, board, period_start)
);
CREATE INDEX IF NOT EXISTS relationship_awards_on ON relationship_awards (bond_id, ends_at DESC);

-- The boards begin now: the week and the month that ended before this are not closed (no awards from days nobody
-- could have known counted).
INSERT INTO relationship_rank_closings (board, period_start, couples, awards)
VALUES ('week', (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') - interval '7 days')::date, -1, 0),
       ('month', (date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul') - interval '1 month')::date, -1, 0)
ON CONFLICT DO NOTHING;
