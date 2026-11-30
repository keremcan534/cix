-- Bildirimler on the server (notices.mjs, docs/SUNUCU.md): every notification push.mjs notify() sends is also kept here
-- for each recipient, so the app's Bildirimler lists it on any phone, after a reinstall, and when it came while the app
-- was closed. A sweep keeps at most 200 per person and nothing older than 90 days (notices.mjs sweepNotices).
--
-- No foreign key on user_id, on purpose: one notify to many people (a room's followers, a family) writes all their rows
-- in one statement, and a key check would take a share lock on each recipient's users row while gifts and other money
-- routes hold some of those rows FOR UPDATE and wait for others (the deadlock of the live rocket, CLAUDE.md Lessons).
-- Accounts are never deleted (social.mjs eraseAccount anonymises them and deletes their notices) and the insert only
-- writes rows for live accounts, so the key would add nothing but the lock.
CREATE TABLE notices (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL,
  -- The notification's data.type (follow, gift, family_joined…): the app's icon, group and where a tap goes.
  type       text NOT NULL CHECK (char_length(type) BETWEEN 1 AND 32),
  title      text NOT NULL CHECK (char_length(title) <= 120),
  body       text NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  -- The notification's data as the push carries it (ids only: from, room, family, id…), for the tap's target.
  data       jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz
);
CREATE INDEX notices_user ON notices (user_id, id DESC);
-- The 90-day sweep.
CREATE INDEX notices_created ON notices (created_at);
-- Who a notice is about (a follower, a gift's sender, a visitor): their notices in other people's lists go with their
-- account (social.mjs eraseAccount).
CREATE INDEX notices_from ON notices ((data->>'from')) WHERE data ? 'from';
