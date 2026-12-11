-- Şanslı hediye is back (owners, 11 Dec 2026: "eski demo verilerini getirme ama sadece hediyeleri istiyorum"): the
-- three tables migration 183 dropped, empty. Nothing of the old sends, settings or art comes back. The packages start
-- as the server's built-in ones (lucky-rules.mjs DEFAULT_CONFIG: Şans Yoncası, Uğur Böceği, Altın Nal, Kayan Yıldız)
-- until the panel saves its own; the whole feature is off until Canlı ayarlar › Şanslı hediye (lucky_gifts_on) is 1.
-- The prize channel 'ugurlu' is still in coin_lots_channel_check (Oda roketi uses it; migration 240's list), and
-- income_events still takes 'lucky_gift' (028): neither changes here.

-- The packages and odds the panel sets (lucky.mjs). One row (id 1); without it the server uses its built-in packages.
CREATE TABLE IF NOT EXISTS lucky_config (
  id         smallint PRIMARY KEY CHECK (id = 1),
  config     jsonb NOT NULL,
  version    int NOT NULL CHECK (version > 0),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One request: `count` gifts of one package to each recipient, one draw per gift (in recipient order).
CREATE TABLE IF NOT EXISTS lucky_sends (
  id             bigserial PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The app's request id: the same request twice is played once.
  ref            text NOT NULL,
  gift_id        text NOT NULL,
  room           text CHECK (char_length(room) <= 64),
  count          int NOT NULL CHECK (count > 0),
  recipients     uuid[] NOT NULL,
  unit_price     bigint NOT NULL CHECK (unit_price > 0),
  cost           bigint NOT NULL CHECK (cost > 0),
  -- What the recipients got as diamonds (their share of the price, all of them together).
  shared         bigint NOT NULL CHECK (shared >= 0),
  -- Paid to the sender in coins (channel 'ugurlu'): price × multiplier of every winning draw.
  payout         bigint NOT NULL DEFAULT 0 CHECK (payout >= 0),
  best_mult      int NOT NULL DEFAULT 0,
  draws          int[] NOT NULL,
  config_version int NOT NULL,
  -- The package's odds this send was drawn with (later edits never change it).
  odds           jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ref)
);
CREATE INDEX IF NOT EXISTS lucky_sends_time ON lucky_sends (created_at DESC);
CREATE INDEX IF NOT EXISTS lucky_sends_user ON lucky_sends (user_id, id DESC);

-- Each package's own icon and video, set in the panel (lucky-art.mjs), as migration 100 had it. Kept apart from
-- custom_gifts on purpose: no gift route ever reads this table, so a package can't be sent as a plain gift. The video_*
-- and job_* columns are the ones the gifts' converter writes (custom-gifts.mjs addVideoTable).
CREATE SEQUENCE IF NOT EXISTS lucky_art_rev;
CREATE TABLE IF NOT EXISTS lucky_art (
  id          text PRIMARY KEY CHECK (id ~ '^lk[a-z0-9]{1,20}$'),
  icon_url    text CHECK (char_length(icon_url) <= 500),
  icon_link   text CHECK (char_length(icon_link) <= 2000),
  video_link  text CHECK (char_length(video_link) <= 2000),
  video_url   text CHECK (char_length(video_url) <= 500),
  video_bytes integer CHECK (video_bytes > 0),
  video_ms    integer CHECK (video_ms >= 0),
  video_v     text CHECK (video_v ~ '^[0-9a-f]{12}$'),
  job_status  text CHECK (job_status IN ('processing', 'failed')),
  job_source  text CHECK (char_length(job_source) <= 500),
  job_error   text CHECK (char_length(job_error) <= 300),
  job_tries   smallint NOT NULL DEFAULT 0,
  job_at      timestamptz NOT NULL DEFAULT now(),
  job_fill    numeric(3, 2) CHECK (job_fill IN (0.45, 0.60, 0.80, 1.00)),
  job_opaque  boolean NOT NULL DEFAULT false,
  job_preview text CHECK (char_length(job_preview) <= 500),
  -- Never set by the panel (a package's art is taken off, not deleted); the converter's queries expect the column.
  deleted_at  timestamptz,
  rev         bigint NOT NULL DEFAULT nextval('lucky_art_rev'),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((video_url IS NULL) = (video_v IS NULL) AND (video_url IS NULL) = (video_bytes IS NULL))
);
CREATE INDEX IF NOT EXISTS lucky_art_jobs ON lucky_art (job_at) WHERE job_status = 'processing';
