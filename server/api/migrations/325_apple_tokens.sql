-- Apple ile giriş izni (24 Dec 2026; apple-tokens.mjs, docs/HESAP_SILME.md): the refresh token Apple gives for a sign-in,
-- kept encrypted for one use only: taking the permission back at Apple (POST /auth/revoke) when the account is erased
-- (App Store guideline 5.1.1(v)). One row an Apple account, the latest token.
CREATE TABLE IF NOT EXISTS apple_tokens (
  -- SHA-256 (hex) of Apple's stable id for the person: the same Apple account signing in again finds its row.
  subject_hash text PRIMARY KEY CHECK (subject_hash ~ '^[0-9a-f]{64}$'),
  -- Null once the account is erased: nothing then ties the row to a person of ours.
  user_id      uuid REFERENCES users (id),
  -- The app the token was given to (the bundle id): the revocation must name the same one.
  client_id    text NOT NULL,
  -- AES-256-GCM, never the token itself.
  token_enc    text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  -- Set when the account is erased: when to ask Apple (next). The row goes once Apple took the permission back.
  revoke_at    timestamptz,
  tries        int NOT NULL DEFAULT 0,
  CHECK ((user_id IS NULL) = (revoke_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS apple_tokens_user ON apple_tokens (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS apple_tokens_due ON apple_tokens (revoke_at) WHERE revoke_at IS NOT NULL;
