-- Aile, Faz 1 (docs/AILE_SISTEMI_PLAN.md; families.mjs, family-manage.mjs, family-admin.mjs): the family's profile and
-- look, four ways in (open, approve, invite, closed) with join conditions, five ranks, a leader handed over only when the
-- new one accepts, a 72-hour disband, invite links, the family's history, staff statuses, and a summary row per family
-- that the lists read instead of summing every gift on each request. Only additions: every older row keeps working.

-- The profile and look. Emblem and color come from family-rules.mjs FAMILY_EMBLEMS / FAMILY_COLORS (the app's own
-- pictures); the cover is an upload (media.mjs kind familycover). Category, language and country are names from lists
-- (Canlı ayarlar family_categories; language and country as a profile has them, profile-rules.mjs LANGUAGES and
-- COUNTRIES), kept as written so a renamed category leaves old ones readable.
ALTER TABLE families ADD COLUMN IF NOT EXISTS slogan text NOT NULL DEFAULT '' CHECK (char_length(slogan) <= 60);
ALTER TABLE families ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300);
ALTER TABLE families ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 40);
ALTER TABLE families ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'Türkçe' CHECK (char_length(language) <= 30);
ALTER TABLE families ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT 'TR' CHECK (country ~ '^[A-Z]{2}$');
ALTER TABLE families ADD COLUMN IF NOT EXISTS interests text[] NOT NULL DEFAULT '{}' CHECK (cardinality(interests) <= 5);
ALTER TABLE families ADD COLUMN IF NOT EXISTS emblem text NOT NULL DEFAULT 'cadir' CHECK (emblem ~ '^[a-z]{1,20}$');
ALTER TABLE families ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT 'turkuaz' CHECK (color ~ '^[a-z]{1,20}$');
ALTER TABLE families ADD COLUMN IF NOT EXISTS cover_url text CHECK (cover_url IS NULL OR char_length(cover_url) <= 500);
-- Who may come in: open (at once), approve (a manager accepts), invite (only invites and the invite link), closed (no one
-- for now). Older apps know only open and approve; the server answers them with the family's own words.
ALTER TABLE families DROP CONSTRAINT IF EXISTS families_join_mode_check;
ALTER TABLE families ADD CONSTRAINT families_join_mode_check CHECK (join_mode IN ('open', 'approve', 'invite', 'closed'));
-- Join conditions the family sets: the higher of a person's Cömertlik and Yankı levels, how old their account is, and a
-- language or country their profile must have (null: any).
ALTER TABLE families ADD COLUMN IF NOT EXISTS join_min_level int NOT NULL DEFAULT 0 CHECK (join_min_level BETWEEN 0 AND 100);
ALTER TABLE families ADD COLUMN IF NOT EXISTS join_min_days int NOT NULL DEFAULT 0 CHECK (join_min_days BETWEEN 0 AND 365);
ALTER TABLE families ADD COLUMN IF NOT EXISTS join_language text CHECK (char_length(join_language) <= 30);
ALTER TABLE families ADD COLUMN IF NOT EXISTS join_country text CHECK (join_country ~ '^[A-Z]{2}$');
-- Staff: restricted (out of the lists, no new members) or suspended (also no chat and no changes), with why and until when.
ALTER TABLE families ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'restricted', 'suspended'));
ALTER TABLE families ADD COLUMN IF NOT EXISTS status_reason text NOT NULL DEFAULT '' CHECK (char_length(status_reason) <= 300);
ALTER TABLE families ADD COLUMN IF NOT EXISTS status_until timestamptz;
-- The leader asked to disband: the family closes at this time unless they take it back.
ALTER TABLE families ADD COLUMN IF NOT EXISTS disband_at timestamptz;
-- Why a family closed: empty (the last one left), disbanded, or staff.
ALTER TABLE families ADD COLUMN IF NOT EXISTS closed_reason text CHECK (closed_reason IN ('empty', 'disbanded', 'staff'));
-- The leader's account went (deleted): someone leads for now and staff decide (Panel › Aileler › Liderlik sorunları).
ALTER TABLE families ADD COLUMN IF NOT EXISTS leader_issue text CHECK (leader_issue IN ('acting'));
ALTER TABLE families ADD COLUMN IF NOT EXISTS leader_issue_at timestamptz;

-- Five ranks (family-rules.mjs FAMILY_RANKS). `role` stays for older apps and the code that reads it (streamer rule,
-- profiles): reis is owner, yardimci is helper, the other three are member. A row written without a rank (older code,
-- tests) takes the one its role means.
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS rank text CHECK (rank IN ('reis', 'yardimci', 'yonetici', 'kidemli', 'uye'));
UPDATE family_members m SET role = 'owner' FROM families f WHERE f.id = m.family_id AND f.leader = m.user_id AND m.role <> 'owner';
UPDATE family_members m SET role = 'helper' FROM families f WHERE f.id = m.family_id AND f.leader <> m.user_id AND m.role = 'owner';
UPDATE family_members SET rank = CASE role WHEN 'owner' THEN 'reis' WHEN 'helper' THEN 'yardimci' ELSE 'uye' END WHERE rank IS NULL;
CREATE OR REPLACE FUNCTION family_rank_from_role() RETURNS trigger AS $$
BEGIN
  IF NEW.rank IS NULL THEN
    NEW.rank := CASE NEW.role WHEN 'owner' THEN 'reis' WHEN 'helper' THEN 'yardimci' ELSE 'uye' END;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS family_members_rank ON family_members;
CREATE TRIGGER family_members_rank BEFORE INSERT ON family_members FOR EACH ROW EXECUTE FUNCTION family_rank_from_role();
ALTER TABLE family_members ALTER COLUMN rank SET NOT NULL;
ALTER TABLE family_members ADD CONSTRAINT family_members_rank_role CHECK ((rank = 'reis') = (role = 'owner') AND (rank = 'yardimci') = (role = 'helper'));
-- One leader per family, in the database too.
CREATE UNIQUE INDEX IF NOT EXISTS family_members_one_reis ON family_members (family_id) WHERE rank = 'reis';

-- A join request may say why (shown to the managers).
ALTER TABLE family_requests ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200);

-- After leaving of one's own accord everyone waits a little before joining any family (Canlı ayarlar family_rejoin_hours,
-- 24 to begin with): any_until. A streamer's longer wait (until, family_rejoin_days) stays as it was; a row may now
-- carry only the short wait.
ALTER TABLE family_cooldowns ADD COLUMN IF NOT EXISTS any_until timestamptz;
ALTER TABLE family_cooldowns ALTER COLUMN until DROP NOT NULL;

-- The family's history: joins, leaves, ranks, handovers, disbands, profile changes and staff actions. scope: social
-- (every member sees it), manage (the family's managers), staff (only the panel). Moderation reasons are never social.
CREATE TABLE IF NOT EXISTS family_log (
  id         bigserial PRIMARY KEY,
  family_id  bigint NOT NULL REFERENCES families(id),
  kind       text NOT NULL CHECK (kind ~ '^[a-z_]{2,30}$'),
  actor      uuid REFERENCES users(id),
  target     uuid REFERENCES users(id),
  detail     jsonb NOT NULL DEFAULT '{}',
  scope      text NOT NULL DEFAULT 'social' CHECK (scope IN ('social', 'manage', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_log_of ON family_log (family_id, id DESC);
CREATE INDEX IF NOT EXISTS family_log_target ON family_log (target, id DESC) WHERE target IS NOT NULL;
CREATE INDEX IF NOT EXISTS family_log_joined ON family_log (created_at) WHERE kind = 'joined';

-- A leader hands the family over: the offer waits for the new leader's answer (Canlı ayarlar family_transfer_hours).
CREATE TABLE IF NOT EXISTS family_transfers (
  id          bigserial PRIMARY KEY,
  family_id   bigint NOT NULL REFERENCES families(id),
  from_user   uuid NOT NULL REFERENCES users(id),
  to_user     uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  answered_at timestamptz,
  outcome     text CHECK (outcome IN ('accepted', 'declined', 'cancelled', 'expired'))
);
CREATE UNIQUE INDEX IF NOT EXISTS family_transfers_open ON family_transfers (family_id) WHERE outcome IS NULL;
CREATE INDEX IF NOT EXISTS family_transfers_to ON family_transfers (to_user) WHERE outcome IS NULL;

-- The family's invite link (one live code a family; a new one ends the old). Joining by it skips the request.
CREATE TABLE IF NOT EXISTS family_invite_links (
  code       text PRIMARY KEY CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  family_id  bigint NOT NULL REFERENCES families(id),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  uses       int NOT NULL DEFAULT 0,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS family_invite_links_of ON family_invite_links (family_id, created_at DESC);

-- Each open family's numbers as of the last count (family-admin.mjs, every minute): the lists and the week's rank read
-- these instead of summing every member's gifts on each request (the Nov 2026 load test's top cost).
CREATE TABLE IF NOT EXISTS family_stats (
  family_id  bigint PRIMARY KEY REFERENCES families(id),
  members    int NOT NULL DEFAULT 0,
  power      bigint NOT NULL DEFAULT 0,
  weekly     bigint NOT NULL DEFAULT 0,
  -- Members seen in the app in the last 7 days, and members who joined in the last 7 days.
  active7    int NOT NULL DEFAULT 0,
  joined7    int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_stats_weekly ON family_stats (weekly DESC);
