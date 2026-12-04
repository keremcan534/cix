-- Ayarlar › Bildirimler on the account (notify-prefs.mjs): which kinds of push my phones get, and a snooze. Every
-- switch starts on; a missing row is all on and not snoozed. Payments, security, account, calls and required staff
-- notices are never muted (notify-prefs.mjs PUSH_CATEGORY 'required').
CREATE TABLE IF NOT EXISTS notify_settings (
  user_id uuid PRIMARY KEY REFERENCES users (id),
  social boolean NOT NULL DEFAULT true,
  live boolean NOT NULL DEFAULT true,
  invites boolean NOT NULL DEFAULT true,
  agency boolean NOT NULL DEFAULT true,
  snooze_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
