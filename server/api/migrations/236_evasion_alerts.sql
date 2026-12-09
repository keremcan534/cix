-- Ceza kaçağı şüphesi: an account signed in on a phone where another account has a live account-wide sanction
-- (account ban, global mute). Staff are only warned (owners' decision 9 Dec 2026): nothing is carried or applied.
-- One row per (new account, sanctioned account); seen_at once staff looked at it.
CREATE TABLE evasion_alerts (
  id              bigserial PRIMARY KEY,
  device_id       bigint NOT NULL REFERENCES device_registry(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  sanctioned_user uuid NOT NULL REFERENCES users(id),
  sanction_id     bigint NOT NULL REFERENCES user_sanctions(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  seen_by         uuid REFERENCES users(id),
  seen_at         timestamptz,
  UNIQUE (user_id, sanctioned_user)
);
CREATE INDEX evasion_alerts_open ON evasion_alerts(created_at DESC) WHERE seen_at IS NULL;
