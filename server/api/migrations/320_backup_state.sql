-- The nightly backup's last outcome (owners, 23 Dec 2026: "Yedek alınamaz ya da gidemezse panelde uyarı çıksın"), one row
-- written by infra/backup.sh at the end of every run and read by alerts.mjs (backup_failed, backup_stale). It starts as
-- good now: the first night has not come yet, and a server whose backup never runs is warned about a day later.
CREATE TABLE backup_state (
  id        int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ok_at     timestamptz NOT NULL DEFAULT now(),
  failed_at timestamptz,
  error     text,
  CHECK ((failed_at IS NULL) = (error IS NULL))
);
INSERT INTO backup_state DEFAULT VALUES;
