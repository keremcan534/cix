-- Hesap şifresi (owners, 22 Dec 2026: "Sürekli OTP şifre geliyor … kişi o ID'ye şifre tanımlamalı ve şifre ile giriş
-- yapmalı"; password.mjs, auth.mjs): the account's sign-in password, only as a salted scrypt hash with its own
-- parameters. A table of its own, not a column of users: users rows are read whole all over the server, and the hash
-- must never travel with them. Wrong tries are counted in otp_failures under keys of their own (they never lock SMS codes).
CREATE TABLE user_passwords (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  hash       text NOT NULL CHECK (hash LIKE 'scrypt$%'),
  created_at timestamptz NOT NULL DEFAULT now(),
  changed_at timestamptz NOT NULL DEFAULT now()
);
-- A session opened with the password alone proves less than one opened with a code, Google or Apple: it can't move the
-- account to another number or address, nor erase it (auth.mjs assertRecentSignIn).
ALTER TABLE sessions ADD COLUMN by_password boolean NOT NULL DEFAULT false;
-- Emülatör engeli (309): a refused password sign-in is on record like the others.
ALTER TABLE device_env_refusals DROP CONSTRAINT device_env_refusals_route_check;
ALTER TABLE device_env_refusals ADD CONSTRAINT device_env_refusals_route_check CHECK (route IN ('dev', 'phone', 'email', 'google', 'apple', 'password', 'register'));
