-- Telefonla giriş tanımla (owners, 1 Jan 2027: someone reset their phone and could not get back into an account opened with
-- Google; phone-login.mjs, admin.mjs, auth.mjs). The panel names a number for an account. Waiting: `phone` and
-- expires_at, until an SMS code proves the number. Proved: used_at, and the number is users.phone from then on, so it is
-- not kept here too. With such a row an account opened with Google, Apple or e-mail also signs in by SMS.
CREATE TABLE phone_logins (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  phone      text,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((used_at IS NULL) = (phone IS NOT NULL))
);
-- One account waits for a number at a time.
CREATE UNIQUE INDEX phone_logins_phone ON phone_logins (phone) WHERE phone IS NOT NULL;
