-- Tek cihaz (owners, 13 Dec 2026): a sign-in on another phone ends the account's other app sessions at once. The
-- ended row stays (expires_at = now()) with replaced_at set, so the old phone's next call is told why: 401
-- { code: 'signed_in_elsewhere' } (core.mjs auth), and the app says "Hesabına başka bir cihazdan giriş yapıldı".
-- A web store session (scope 'store') and an appeal session are never ended by this (single-device.mjs).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS replaced_at timestamptz;
