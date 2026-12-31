-- Sıfırlanan telefon (owners, 30 Dec 2026: "zili cihazı formatlamış olsak da banlıyor, biz niye yapamıyoruz"; device-marks.mjs):
-- every id the app reads changes with a factory reset, so a banned phone came back as a new one. Three things outlast it:
--   mark_state   the mark Apple (DeviceCheck) or Google (Play Integrity device recall) keeps for the phone on its own
--                servers. It only says "this phone was banned once"; which ban is found from our own rows.
--                NULL never written · 'set' written · 'moved' it now belongs to the row the phone came back as.
--   mark_read_at the first time the mark was read for this row (a phone we don't know is asked about once).
--   drm_hash     SHA-256 of the phone's media DRM id, hashed on the phone and again here. Some phones share one, so by
--                itself it only warns staff unless the owners switch the block on.
--   same_as      the row this phone had before it was reset, once recognised: that row's device ban holds here too.
ALTER TABLE device_registry
  ADD COLUMN drm_hash     text,
  ADD COLUMN mark_state   text CHECK (mark_state IN ('set', 'moved')),
  ADD COLUMN mark_read_at timestamptz,
  ADD COLUMN same_as      bigint REFERENCES device_registry(id);
CREATE INDEX device_registry_drm ON device_registry(drm_hash) WHERE drm_hash IS NOT NULL;
CREATE INDEX device_registry_marked ON device_registry(platform, model) WHERE mark_state = 'set';
CREATE INDEX device_registry_same_as ON device_registry(same_as) WHERE same_as IS NOT NULL;

-- Google lets the mark be written with a phone's last checked token for 14 days: a ban marks the phone at once, even if
-- the app is never opened again. Older ones are deleted. A token opens nothing; it is Google's opaque, single-app text.
CREATE TABLE device_mark_tokens (
  device_id bigint PRIMARY KEY REFERENCES device_registry(id),
  token     text NOT NULL CHECK (char_length(token) <= 20000),
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX device_mark_tokens_at ON device_mark_tokens(at);

-- Why the warning was given: the same phone's own ids, the DRM id, or the kept mark when it fits more than one ban.
ALTER TABLE evasion_alerts ADD COLUMN why text NOT NULL DEFAULT 'device' CHECK (why IN ('device', 'drm', 'mark'));

-- A reset phone turned away because of its old ban, among the other refused sign-ins.
ALTER TABLE device_env_refusals DROP CONSTRAINT device_env_refusals_reason_check;
ALTER TABLE device_env_refusals ADD CONSTRAINT device_env_refusals_reason_check CHECK (reason IN ('emulator', 'integrity', 'returned'));
-- Taking back an account waiting for its deletion is a sign-in too (auth.mjs /api/auth/restore); its refusals were lost.
ALTER TABLE device_env_refusals DROP CONSTRAINT device_env_refusals_route_check;
ALTER TABLE device_env_refusals ADD CONSTRAINT device_env_refusals_route_check CHECK (route IN ('dev', 'phone', 'email', 'google', 'apple', 'password', 'register', 'restore'));
