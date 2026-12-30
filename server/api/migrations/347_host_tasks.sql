-- Yayıncı görevleri (owners, 30 Dec 2026; host-tasks.mjs): daily, weekly and monthly tasks of streamers, paid in diamonds
-- that never count for the weekly bonus.
--
-- host_task_minutes: the minutes a streamer's microphone (and camera) was open in a room with someone else, by Türkiye's
-- day. last_minute: the minute (epoch minutes) counted last, so two servers during a deploy count one minute once.
CREATE TABLE host_task_minutes (
  user_id     uuid NOT NULL REFERENCES users(id),
  day         date NOT NULL,
  mic         int NOT NULL DEFAULT 0 CHECK (mic BETWEEN 0 AND 1440),
  cam         int NOT NULL DEFAULT 0 CHECK (cam BETWEEN 0 AND 1440),
  last_minute bigint NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX host_task_minutes_day ON host_task_minutes (day);

-- host_task_claims: a reward paid, once per person, task and period (its primary key is what stops a second one). auto: put
-- in by the server when the period ended, because the streamer had not taken it.
CREATE TABLE host_task_claims (
  user_id    uuid NOT NULL REFERENCES users(id),
  task       text NOT NULL CHECK (char_length(task) <= 32),
  start      date NOT NULL,
  period     text NOT NULL CHECK (period IN ('day', 'week', 'month')),
  goal       int NOT NULL CHECK (goal > 0),
  done       int NOT NULL CHECK (done >= goal),
  reward     bigint NOT NULL CHECK (reward > 0),
  agency_id  uuid REFERENCES agencies(id),
  auto       boolean NOT NULL DEFAULT false,
  ref        text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, task, start)
);
CREATE INDEX host_task_claims_time ON host_task_claims (created_at);

-- host_task_runs: each period closed once; is_on false: the tasks were off then, nothing is paid for it.
CREATE TABLE host_task_runs (
  period   text NOT NULL CHECK (period IN ('day', 'week', 'month')),
  start    date NOT NULL,
  is_on    boolean NOT NULL,
  ran_at   timestamptz NOT NULL DEFAULT now(),
  done_at  timestamptz,
  people   int NOT NULL DEFAULT 0,
  diamonds bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (period, start)
);
