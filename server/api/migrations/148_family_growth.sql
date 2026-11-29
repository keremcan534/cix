-- Aile Faz 3 (gelişim ve görevler): the score engine, the ten family and ten personal levels, the task engine.
-- Only additions: today's level (from members' gift coins) stays as it is while Canlı ayarlar › family_growth_on is 0.

-- Each score movement once, by its source (a chat line, a day's visit, a room's ten minutes, a task claimed, staff's
-- correction, the transition's starting experience). akp: the member's personal contribution; axp: the family's
-- experience (akp × the coefficient, or staff's / the transition's own); abp: the family's union points (shared tasks).
-- A reversal keeps the row and marks it; the totals go down by what it gave.
CREATE TABLE IF NOT EXISTS family_score_events (
  id          bigserial PRIMARY KEY,
  family_id   bigint NOT NULL REFERENCES families(id),
  user_id     uuid REFERENCES users(id),
  metric      text NOT NULL CHECK (metric ~ '^[a-z_]{2,24}$'),
  source      text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 120),
  akp         int NOT NULL DEFAULT 0,
  axp         int NOT NULL DEFAULT 0,
  abp         int NOT NULL DEFAULT 0,
  day         date NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/Istanbul')::date,
  actor       uuid REFERENCES users(id),
  reason      text CHECK (reason IS NULL OR char_length(reason) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id),
  reverse_reason text CHECK (reverse_reason IS NULL OR char_length(reverse_reason) <= 300)
);
-- One event per source: a person's per person, the family's (user_id NULL) per family.
CREATE UNIQUE INDEX IF NOT EXISTS family_score_events_person ON family_score_events (user_id, source) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS family_score_events_family ON family_score_events (family_id, source) WHERE user_id IS NULL;
CREATE INDEX IF NOT EXISTS family_score_events_by_family ON family_score_events (family_id, id DESC);
CREATE INDEX IF NOT EXISTS family_score_events_by_day ON family_score_events (user_id, day, metric) WHERE reversed_at IS NULL;

-- The totals, kept with each write (the lists and screens read these, never a sum over the events).
ALTER TABLE families ADD COLUMN IF NOT EXISTS xp bigint NOT NULL DEFAULT 0;
ALTER TABLE families ADD COLUMN IF NOT EXISTS abp bigint NOT NULL DEFAULT 0;
-- The transition's starting experience was written (once per family, owners' decision #4).
ALTER TABLE families ADD COLUMN IF NOT EXISTS xp_seeded_at timestamptz;
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS akp bigint NOT NULL DEFAULT 0;
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS akp_week int NOT NULL DEFAULT 0;
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS akp_week_of date;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS xp_week bigint NOT NULL DEFAULT 0;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS activity text NOT NULL DEFAULT 'sakin';

-- What each member did each Turkey day, counted by the server (a task's progress reads these): chat lines that
-- counted, minutes in a family room, seconds talking with family, distinct members they talked to, gift coins, the
-- day's visit. family_id: the family they were in when it happened.
CREATE TABLE IF NOT EXISTS family_day_counts (
  user_id   uuid NOT NULL REFERENCES users(id),
  family_id bigint NOT NULL REFERENCES families(id),
  day       date NOT NULL,
  metric    text NOT NULL CHECK (metric ~ '^[a-z_]{2,24}$'),
  n         bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, metric, family_id)
);
CREATE INDEX IF NOT EXISTS family_day_counts_family ON family_day_counts (family_id, day);
-- The distinct members someone talked to today (for the "farklı üyelerle etkileşim" points), one row each.
CREATE TABLE IF NOT EXISTS family_day_peers (
  user_id uuid NOT NULL REFERENCES users(id),
  peer    uuid NOT NULL REFERENCES users(id),
  day     date NOT NULL,
  PRIMARY KEY (user_id, day, peer)
);

-- The task engine (Yönetim › Aileler › Görevler in the panel): what a task counts, its goal and reward.
-- scope: daily / weekly (each member's), family (the family's together: the members' sum, or how many members did it),
-- special (a dated one, either kind). metric: one of the day counts, or 'members' for "N members did X today".
CREATE TABLE IF NOT EXISTS family_task_defs (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z0-9_-]{2,32}$'),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200),
  scope       text NOT NULL CHECK (scope IN ('daily', 'weekly', 'family', 'special')),
  metric      text NOT NULL CHECK (metric ~ '^[a-z_]{2,24}$'),
  goal        int NOT NULL CHECK (goal BETWEEN 1 AND 1000000),
  -- For a family task over 'members': what each member must reach that day to count (e.g. 10 minutes in a room).
  each        int NOT NULL DEFAULT 1 CHECK (each BETWEEN 1 AND 100000),
  akp         int NOT NULL DEFAULT 0 CHECK (akp BETWEEN 0 AND 1000),
  abp         int NOT NULL DEFAULT 0 CHECK (abp BETWEEN 0 AND 100000),
  min_members int NOT NULL DEFAULT 0 CHECK (min_members BETWEEN 0 AND 1000),
  starts_at   timestamptz,
  ends_at     timestamptz,
  active      boolean NOT NULL DEFAULT true,
  sort        int NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users(id)
);

-- A task's reward, once per person (or family) and period (the day, the week's Monday, or the special task's own).
CREATE TABLE IF NOT EXISTS family_task_claims (
  id         bigserial PRIMARY KEY,
  task_id    text NOT NULL REFERENCES family_task_defs(id),
  family_id  bigint NOT NULL REFERENCES families(id),
  user_id    uuid REFERENCES users(id),
  period     text NOT NULL,
  akp        int NOT NULL DEFAULT 0,
  abp        int NOT NULL DEFAULT 0,
  claimed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS family_task_claims_person ON family_task_claims (task_id, user_id, period) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS family_task_claims_family ON family_task_claims (task_id, family_id, period) WHERE user_id IS NULL;

-- The spec's tasks to start with (§11); staff change, add or switch them off in the panel.
INSERT INTO family_task_defs (id, name, description, scope, metric, goal, each, akp, abp, min_members, sort) VALUES
  ('gunluk-ziyaret', 'Aile Merkezi’ne uğra', 'Bugün Aile Merkezi’ni aç', 'daily', 'visit', 1, 1, 20, 0, 0, 10),
  ('gunluk-sohbet', 'Ailene yaz', 'Aile sohbetinde 3 mesaj yaz', 'daily', 'chat', 3, 1, 20, 0, 0, 20),
  ('gunluk-oda', 'Aile odasında vakit geçir', 'Aile odasında 15 dakika kal', 'daily', 'room_min', 15, 1, 20, 0, 0, 30),
  ('gunluk-farkli', 'Farklı üyelerle konuş', 'Bugün 3 farklı aile üyesiyle yazış', 'daily', 'peers', 3, 1, 20, 0, 0, 40),
  ('haftalik-oda', 'Haftanın odası', 'Bu hafta aile odasında 120 dakika', 'weekly', 'room_min', 120, 1, 60, 0, 0, 50),
  ('haftalik-sohbet', 'Haftanın sohbeti', 'Bu hafta aile sohbetinde 30 mesaj', 'weekly', 'chat', 30, 1, 60, 0, 0, 60),
  ('ortak-oda', 'Birlikte odada', 'Bugün 10 farklı üye aile odasında 10 dakika kalsın', 'family', 'members', 10, 10, 0, 50, 5, 70),
  ('ortak-sohbet', 'Kalabalık sohbet', 'Bugün 15 farklı üye aile sohbetine yazsın', 'family', 'members_chat', 15, 1, 0, 40, 5, 80)
ON CONFLICT (id) DO NOTHING;
