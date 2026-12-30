-- Yükleme kaynağı (install-source.mjs, docs/YUKLEME_KAYNAGI.md): where a new Android account's install came from, as
-- Google Play said it: an ad network, an invite link, Google Play itself. One row per account, written once within two
-- days of the sign-up and erased with the account. No click ID, no advertising ID. Older code never reads the table.
CREATE TABLE IF NOT EXISTS user_install_source (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  source     text NOT NULL CHECK (source IN ('google', 'tiktok', 'invite', 'store', 'other', 'unknown')),
  name       text CHECK (length(name) <= 100),
  campaign   text CHECK (length(campaign) <= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
