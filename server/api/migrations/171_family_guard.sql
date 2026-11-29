-- Aile Faz 6 (optimizasyon ve güvenlik): the indexes the minute's family counts read by day and time, and the
-- suspicious-activity records staff decide on (a scan flags, a person decides; nothing is taken away automatically).

-- The minute's counts read a day's or a week's rows across every family (family-score / -compete / -eco).
CREATE INDEX IF NOT EXISTS family_day_counts_day ON family_day_counts (day, metric);
CREATE INDEX IF NOT EXISTS family_task_claims_time ON family_task_claims (claimed_at);
CREATE INDEX IF NOT EXISTS family_score_events_day_metric ON family_score_events (day, metric) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS presence_log_room_left ON presence_log (room, left_at);

-- What the scan found (family-guard.mjs): one row per kind, person and family, kept up to date while open.
-- kind: shared_device (family members on one phone), join_hop (joining families again and again), gift_ring
-- (members gifting each other back and forth in large amounts), reward_hop (task rewards taken in several families).
-- status: open (to look at), held (their points in that family wait), cleared (looked at, nothing wrong), reversed
-- (their recent points taken back). appeal: what the person wrote while held.
CREATE TABLE IF NOT EXISTS family_suspicions (
  id         bigserial PRIMARY KEY,
  family_id  bigint NOT NULL REFERENCES families(id),
  user_id    uuid NOT NULL REFERENCES users(id),
  kind       text NOT NULL CHECK (kind IN ('shared_device', 'join_hop', 'gift_ring', 'reward_hop')),
  detail     jsonb NOT NULL DEFAULT '{}',
  first_at   timestamptz NOT NULL DEFAULT now(),
  last_at    timestamptz NOT NULL DEFAULT now(),
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'held', 'cleared', 'reversed')),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  reason     text CHECK (reason IS NULL OR char_length(reason) <= 300),
  appeal     text CHECK (appeal IS NULL OR char_length(appeal) <= 500),
  appeal_at  timestamptz,
  UNIQUE (kind, user_id, family_id)
);
CREATE INDEX IF NOT EXISTS family_suspicions_status ON family_suspicions (status, last_at DESC);
CREATE INDEX IF NOT EXISTS family_suspicions_held ON family_suspicions (user_id, family_id) WHERE status = 'held';

-- Points earned while held (family-score.mjs award): written but not yet in the totals; staff letting the person go
-- (or closing the flag) adds them, taking their points back cancels them.
ALTER TABLE family_score_events ADD COLUMN IF NOT EXISTS held_at timestamptz;
CREATE INDEX IF NOT EXISTS family_suspicions_held ON family_suspicions (user_id, family_id) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS family_score_events_held ON family_score_events (user_id, family_id) WHERE held_at IS NOT NULL;

-- Birlik Anıtı: the points of the season's days before base_day, counted once a day, so the minute's count reads only
-- today's rows (family-eco.mjs monumentCount).
ALTER TABLE family_monuments ADD COLUMN IF NOT EXISTS base bigint NOT NULL DEFAULT 0;
ALTER TABLE family_monuments ADD COLUMN IF NOT EXISTS base_day date;
