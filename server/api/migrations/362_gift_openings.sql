-- Açılış videosu (owners, 2 Jan 2027): a gift that plays over its receivers (361, fx_place 'seat') may have a second video
-- that plays first, once, over the whole screen; the gift's own video follows over the receivers. One row per gift that
-- was ever given one, its id the gift's. The video_* and job_* columns are the ones the gifts' converter writes
-- (custom-gifts.mjs VIDEO_TABLES); `rev` is from the gifts' own sequence, so the catalog's version grows with it.
CREATE TABLE IF NOT EXISTS gift_openings (
  id          text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 32),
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
  -- Never set (a video is taken off, the row stays); the converter's queries expect the column.
  deleted_at  timestamptz,
  rev         bigint NOT NULL DEFAULT nextval('custom_gift_rev'),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((video_url IS NULL) = (video_v IS NULL) AND (video_url IS NULL) = (video_bytes IS NULL))
);
CREATE INDEX IF NOT EXISTS gift_openings_jobs ON gift_openings (job_at) WHERE job_status = 'processing';
