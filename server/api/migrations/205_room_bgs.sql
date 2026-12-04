-- Oda süslemesi yönetimi (room-bgs.mjs; the finance panel's Mağaza › Oda arka planı): the rooms' backgrounds, changed
-- and added from the panel without an app update.
--   - The app's own (catalog.mjs ROOM_COVERS, the free ones opened by the room's level, and ROOM_BGS, the paid ones,
--     their id as id, builtin) have a row once something about them changed: every NULL column is "as in the app".
--     Such a row is never deleted: a deleted one keeps it with deleted_at (reset brings it back).
--   - The admins' own ('rbg' and a number) are rows of their own, each with its picture (art_*: media.mjs roombgart).
-- section: 'free' (every room may pick it from min_level on, rooms.bg_id) or 'paid' (bought for `days` by the room's
-- owner, an entitlement of kind 'roombg'; price 0 is free to take). days: 0 is for good (an app's row: NULL is the
-- app's own length). sale: on sale (a paid one) or offered (a free one). refunded: the coins given back to the
-- holders when it was deleted (each holder's unused part, the audit row has the detail).
CREATE SEQUENCE room_bg_rev;
CREATE SEQUENCE room_bg_no;
CREATE TABLE room_bgs (
  id         text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{1,19}$'),
  builtin    boolean NOT NULL DEFAULT false,
  section    text NOT NULL CHECK (section IN ('free', 'paid')),
  name       text CHECK (char_length(name) BETWEEN 2 AND 24),
  price      integer CHECK (price BETWEEN 0 AND 10000000),
  days       integer CHECK (days BETWEEN 0 AND 365),
  min_level  smallint CHECK (min_level BETWEEN 1 AND 15),
  sale       boolean,
  sort       integer,
  art_url    text CHECK (char_length(art_url) <= 500),
  art_w      integer CHECK (art_w > 0),
  art_h      integer CHECK (art_h > 0),
  deleted_at timestamptz,
  refunded   bigint CHECK (refunded >= 0),
  rev        bigint NOT NULL DEFAULT nextval('room_bg_rev'),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((art_url IS NULL) = (art_w IS NULL) AND (art_url IS NULL) = (art_h IS NULL)),
  CHECK (section = 'paid' OR (price IS NULL AND days IS NULL)),
  CHECK (section = 'free' OR min_level IS NULL),
  CHECK (builtin OR (name IS NOT NULL AND sale IS NOT NULL AND sort IS NOT NULL AND art_url IS NOT NULL)),
  CHECK (builtin OR section = 'free' OR (price IS NOT NULL AND days IS NOT NULL)),
  CHECK (builtin OR section = 'paid' OR min_level IS NOT NULL)
);
CREATE UNIQUE INDEX room_bgs_name ON room_bgs (lower(name)) WHERE NOT builtin AND deleted_at IS NULL;

-- A paid background deleted while rooms hold it: each holder's term is taken back ('kaldırıldı') and its unused part
-- refunded. The list is 020's with that code added.
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_revoked_why_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_revoked_why_check CHECK (revoked_why IN ('iade', 'hesap silindi', 'destek', 'kaldırıldı'));
