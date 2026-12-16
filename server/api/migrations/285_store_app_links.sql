-- Jeton Yükle's "Kredi kartı ile satın al" (web-store-app.mjs, docs/WEB_MAGAZA.md §Uygulamadan): the app asks the
-- server for a one-time link into the web store, already signed in as the person (no code by message). The link's
-- ticket lives 10 minutes and opens one store session; only its hash is kept. On Android the link goes out through
-- Google Play's billing choice program: Play gives the app an external transaction token, kept here and on every
-- order of the session it opened, and the server reports each credited order to Google with it (within 24 hours),
-- and its refund.
CREATE TABLE store_app_links (
  id           bigserial PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id),
  ticket_hash  text NOT NULL UNIQUE,
  platform     text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  -- Google Play's external transaction token (billing choice), null where Play gave none.
  ext_token    text CHECK (char_length(ext_token) <= 2000),
  ip           text NOT NULL DEFAULT '' CHECK (char_length(ip) <= 64),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  -- The store session the link opened (sessions.token_hash): its orders carry the token.
  session_hash text
);
CREATE INDEX store_app_links_user ON store_app_links (user_id, created_at);
CREATE INDEX store_app_links_session ON store_app_links (session_hash, used_at DESC) WHERE session_hash IS NOT NULL;

-- An order placed in a session the app opened: its Google token, and the report to Google (externaltransactions).
ALTER TABLE store_orders
  ADD COLUMN ext_token text CHECK (char_length(ext_token) <= 2000),
  ADD COLUMN ext_reported_at timestamptz,
  ADD COLUMN ext_refund_reported_at timestamptz,
  ADD COLUMN ext_tries int NOT NULL DEFAULT 0,
  ADD COLUMN ext_error text CHECK (char_length(ext_error) <= 500);
CREATE INDEX store_orders_ext_due ON store_orders (credited_at) WHERE ext_token IS NOT NULL AND (ext_reported_at IS NULL OR ext_refund_reported_at IS NULL);
