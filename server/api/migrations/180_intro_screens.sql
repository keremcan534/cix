-- Açılış ekranı (owners, 30 Nov 2026; intro-screens.mjs, docs/ACILIS_EKRANI.md): a full-screen event poster the app
-- shows once it has opened, beside Banner Yönetimi (the same team, the same states). A picture is an upload (media
-- kind intro, portrait) or one of the app's own (`art`, app/assets/acilis/*). Rows are never deleted: a removed one
-- keeps its row (removed_at) for the record and its numbers.
CREATE TABLE intro_screens (
  id              bigserial PRIMARY KEY,
  title           text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 60),
  -- The event's own days, drawn under the title ("1.12.2026 – 26.12.2026"); either may be empty.
  event_from      date,
  event_to        date,
  -- The big countdown ("1 Gün") to this moment, with its line above it; none without a time.
  countdown_to    timestamptz,
  countdown_label text NOT NULL DEFAULT '' CHECK (char_length(countdown_label) <= 40),
  link            text CHECK (link IS NULL OR char_length(link) <= 120),
  image_url       text CHECK (image_url IS NULL OR char_length(image_url) <= 500),
  art             text CHECK (art IS NULL OR art ~ '^[a-z0-9-]{1,40}$'),
  show_text       boolean NOT NULL DEFAULT true,
  -- How long it stays (the "5 Atla" button counts down and it closes at 0), and from which second Atla works.
  seconds         int NOT NULL DEFAULT 5 CHECK (seconds BETWEEN 3 AND 15),
  skip_after      int NOT NULL DEFAULT 0 CHECK (skip_after BETWEEN 0 AND 15),
  -- At most this many times a day on one phone; 0 (the owners' choice, 30 Nov 2026): every time the app opens,
  -- whoever doesn't want it taps Atla.
  per_day         int NOT NULL DEFAULT 0 CHECK (per_day BETWEEN 0 AND 10),
  starts_at       timestamptz,
  ends_at         timestamptz,
  enabled         boolean NOT NULL DEFAULT false,
  first_on_at     timestamptz,
  created_by      uuid REFERENCES users(id),
  updated_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  removed_at      timestamptz,
  removed_by      uuid REFERENCES users(id),
  CHECK (image_url IS NOT NULL OR art IS NOT NULL),
  CHECK (skip_after <= seconds),
  CHECK (event_from IS NULL OR event_to IS NULL OR event_to >= event_from),
  CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX intro_screens_live ON intro_screens (id) WHERE removed_at IS NULL AND enabled;

-- How many people saw, tapped and skipped each one a day (Türkiye's day); each person once a day for each.
CREATE TABLE intro_stats (
  intro_id bigint NOT NULL REFERENCES intro_screens(id),
  day      date NOT NULL,
  views    int NOT NULL DEFAULT 0 CHECK (views >= 0),
  clicks   int NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  skips    int NOT NULL DEFAULT 0 CHECK (skips >= 0),
  PRIMARY KEY (intro_id, day)
);

-- The owners asked for a "Çok Yakında" poster to test with (30 Nov 2026): the app's own picture, on until the end of
-- the year, every time the app opens. They switch it off or replace it in the panel; a new one starts off.
INSERT INTO intro_screens (title, art, show_text, seconds, per_day, ends_at, enabled, first_on_at)
VALUES ('Çok Yakında', 'cok-yakinda', false, 5, 0, '2026-12-31 23:59:00+03', true, now());
