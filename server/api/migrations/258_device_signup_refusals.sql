-- Reddedilen ikinci hesap denemeleri (ONE_ACCOUNT_PER_DEVICE): someone tried to open a new account on a phone that
-- already has one, and auth.mjs refused it with 409 device_has_account. Kept for support (owners, 15 Dec 2026): a
-- person who says "ilk defa giriyorum" is found by the time of the try, with the account already on that phone.
-- Written after the refused transaction rolled back; at most one row a minute per device and account.
CREATE TABLE device_signup_refusals (
  id               bigserial PRIMARY KEY,
  device_id        bigint NOT NULL REFERENCES device_registry(id),
  existing_user_id uuid NOT NULL REFERENCES users(id),
  method_tried     text NOT NULL CHECK (method_tried IN ('google', 'apple', 'email', 'phone')),
  existing_method  text NOT NULL CHECK (existing_method IN ('google', 'apple', 'email', 'phone')),
  app_version      text,
  platform         text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX device_signup_refusals_recent ON device_signup_refusals(created_at DESC);
CREATE INDEX device_signup_refusals_user ON device_signup_refusals(existing_user_id, created_at DESC);
CREATE INDEX device_signup_refusals_device ON device_signup_refusals(device_id, created_at DESC);
