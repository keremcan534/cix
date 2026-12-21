-- Emülatör engeli (owners, 21 Dec 2026: "uygulamaya emülatör ile giriş yapılamasın"; device-env.mjs): every sign-in,
-- new account or app start refused because the device reported itself as an emulator, or Play Integrity said it is
-- not a genuine device or a Play copy of the app. Kept for staff (Şikâyet ve ceza › Yaptırımlar): how many, from what,
-- and the account when one was known. At most one row a minute per device and reason.
-- signs: the device's emulator signs (comma list of short codes), or Play Integrity's reason for 'integrity'.
CREATE TABLE device_env_refusals (
  id          bigserial PRIMARY KEY,
  device_id   bigint REFERENCES device_registry(id),
  user_id     uuid REFERENCES users(id),
  reason      text NOT NULL CHECK (reason IN ('emulator', 'integrity')),
  signs       text NOT NULL DEFAULT '' CHECK (char_length(signs) <= 200),
  route       text NOT NULL CHECK (route IN ('dev', 'phone', 'email', 'google', 'apple', 'register')),
  app_version text,
  platform    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX device_env_refusals_recent ON device_env_refusals(created_at DESC);
CREATE INDEX device_env_refusals_user ON device_env_refusals(user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX device_env_refusals_device ON device_env_refusals(device_id, created_at DESC) WHERE device_id IS NOT NULL;
