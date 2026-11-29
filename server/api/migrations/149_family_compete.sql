-- Aile Faz 4 (rekabet ve sıralama): the weekly prestige (APP) counted each minute, each closed week kept with its
-- ranks, the week's rewards once, the families' badges and prestige, and Aile Mücadelesi. Only additions; nothing
-- here moves money (rewards are experience, prestige and badges).

ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS app numeric(6, 2) NOT NULL DEFAULT 0;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS app_parts jsonb NOT NULL DEFAULT '{}';
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS app_prev numeric(6, 2) NOT NULL DEFAULT 0;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS app_week date;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS tasks_week int NOT NULL DEFAULT 0;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS active_week int NOT NULL DEFAULT 0;
-- Prestige: what the family earned in weeks and challenges, kept forever (shown beside the level; never money).
ALTER TABLE families ADD COLUMN IF NOT EXISTS prestige bigint NOT NULL DEFAULT 0;

-- Each closed week (Monday 00:00, Turkey): the family's prestige, its parts and its place among the families.
CREATE TABLE IF NOT EXISTS family_weeks (
  family_id bigint NOT NULL REFERENCES families(id),
  week      date NOT NULL,
  app       numeric(6, 2) NOT NULL,
  parts     jsonb NOT NULL DEFAULT '{}',
  rank      int,
  members   int NOT NULL DEFAULT 0,
  active    int NOT NULL DEFAULT 0,
  closed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, week)
);
CREATE INDEX IF NOT EXISTS family_weeks_rank ON family_weeks (week, rank);

-- A family's badges (Haftanın Ailesi, a challenge won, …): each once by its kind and key.
CREATE TABLE IF NOT EXISTS family_badges (
  id         bigserial PRIMARY KEY,
  family_id  bigint NOT NULL REFERENCES families(id),
  kind       text NOT NULL CHECK (kind ~ '^[a-z_]{2,24}$'),
  key        text NOT NULL CHECK (char_length(key) BETWEEN 1 AND 60),
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  until      timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family_id, kind, key)
);

-- Aile Mücadelesi: one family invites another; whole Turkey days from the day after it is accepted.
CREATE TABLE IF NOT EXISTS family_challenges (
  id            bigserial PRIMARY KEY,
  from_family   bigint NOT NULL REFERENCES families(id),
  to_family     bigint NOT NULL REFERENCES families(id) CHECK (to_family <> from_family),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'declined', 'accepted', 'cancelled', 'done', 'disputed', 'void')),
  days          int NOT NULL CHECK (days BETWEEN 1 AND 14),
  starts_on     date,
  ends_on       date,
  created_by    uuid NOT NULL REFERENCES users(id),
  answered_by   uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  answered_at   timestamptz,
  from_score    int,
  to_score      int,
  result        jsonb,
  winner        bigint REFERENCES families(id),
  finished_at   timestamptz,
  dispute_by    uuid REFERENCES users(id),
  dispute_text  text CHECK (dispute_text IS NULL OR char_length(dispute_text) <= 500),
  dispute_at    timestamptz,
  resolved_by   uuid REFERENCES users(id),
  resolved_at   timestamptz,
  resolve_reason text CHECK (resolve_reason IS NULL OR char_length(resolve_reason) <= 300),
  cancelled_by  uuid REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS family_challenges_from ON family_challenges (from_family, id DESC);
CREATE INDEX IF NOT EXISTS family_challenges_to ON family_challenges (to_family, id DESC);
CREATE INDEX IF NOT EXISTS family_challenges_open ON family_challenges (status) WHERE status IN ('pending', 'accepted');
