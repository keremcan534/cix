-- Rütbe ayrıcalıkları (rank-privileges.mjs, docs/RUTBE_MOTORU.md): the matrix staff set in the finance panel, each
-- person's own on/off choices, the use of a daily quota, and staff suspending someone's Rütbe rights. Membership itself
-- stays where it is: entitlements rows of kind 'noble' (bought: source 'buy'; given by staff: 'admin').
-- Nothing here changes what anyone has today: with no version saved, the matrix is the compiled one.
-- Going back: these tables are new and nothing else reads them; dropping them (and this row of schema_migrations)
-- undoes it.

-- Every save of the matrix, whole and never changed (the latest is the one in effect): who, when, what.
CREATE TABLE rank_privilege_versions (
  rev      bigserial PRIMARY KEY,
  doc      jsonb NOT NULL,
  action   text NOT NULL CHECK (action IN ('save', 'reset')),
  note     text CHECK (char_length(note) <= 200),
  saved_by uuid REFERENCES users(id),
  saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER rank_privilege_versions_append_only BEFORE UPDATE OR DELETE ON rank_privilege_versions FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER rank_privilege_versions_no_truncate BEFORE TRUNCATE ON rank_privilege_versions FOR EACH STATEMENT EXECUTE FUNCTION append_only();

-- A person's own choices (Rütbe Ayrıcalıklarım): { "RANK_BADGE": false, … }; kept when the Rütbe ends, so they come
-- back with it.
CREATE TABLE rank_user_preferences (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  prefs      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(prefs) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- What a person used of a daily quota (`period`: the day in Europe/Istanbul, 'YYYY-MM-DD').
CREATE TABLE rank_privilege_usage (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  privilege  text NOT NULL CHECK (privilege ~ '^RANK_[A-Z_]{2,40}$'),
  period     text NOT NULL CHECK (period ~ '^\d{4}-\d{2}-\d{2}$'),
  used       int NOT NULL DEFAULT 0 CHECK (used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, privilege, period)
);

-- Each use, once per operation id (a retry adds nothing); a failed one is given back (refunded_at), never deleted.
CREATE TABLE rank_privilege_usage_events (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  privilege   text NOT NULL CHECK (privilege ~ '^RANK_[A-Z_]{2,40}$'),
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}-\d{2}$'),
  op_id       text NOT NULL CHECK (op_id ~ '^[A-Za-z0-9:_-]{8,80}$'),
  amount      int NOT NULL CHECK (amount > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  refunded_at timestamptz,
  UNIQUE (user_id, op_id)
);
CREATE INDEX rank_privilege_usage_events_recent ON rank_privilege_usage_events (user_id, created_at DESC);

-- Staff suspending someone's Rütbe rights (their membership keeps running): one open at a time.
CREATE TABLE rank_suspensions (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 300),
  actor       uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  lifted_at   timestamptz,
  lifted_by   uuid REFERENCES users(id),
  lift_reason text CHECK (char_length(lift_reason) <= 300),
  CHECK ((lifted_at IS NULL) = (lifted_by IS NULL))
);
CREATE UNIQUE INDEX rank_suspensions_open ON rank_suspensions (user_id) WHERE lifted_at IS NULL;
