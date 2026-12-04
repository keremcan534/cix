-- A push token belongs to the session that registered it (push.mjs): once that session is gone (signed out, "tüm
-- oturumları kapat" from another phone, a ban), the phone stops getting the account's notifications, message texts
-- included. Rows from before this migration have no session and keep getting them until the phone registers again.
ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS session_hash text;
