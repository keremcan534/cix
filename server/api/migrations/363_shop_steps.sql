-- İlk alıcılar (ad-buyers.mjs, docs/ILK_ALICI.md): a new account's steps in Jeton Yükle before a payment: the packs were
-- shown ('view'), Google Play's or the App Store's payment window was asked for ('checkout'). Kept only for an account's
-- first 8 days, for the report's first 7; card orders are already in store_orders. `ref`: the app's own random number for
-- that opening or that try, so a repeated request is one row. Erased with the account. Older code never reads the table.
CREATE TABLE IF NOT EXISTS shop_steps (
  user_id    uuid NOT NULL REFERENCES users(id),
  ref        text NOT NULL CHECK (ref ~ '^[A-Za-z0-9-]{8,64}$'),
  step       text NOT NULL CHECK (step IN ('view', 'checkout')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ref)
);

-- Google ölçümü (first-topup.mjs, docs/GOOGLE_OLCUMU.md): the accounts whose first real payment an app was told to report,
-- one row an account for good. `ref`: that app's own random number. Erased with the account.
CREATE TABLE IF NOT EXISTS first_topup_claims (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  ref        text NOT NULL CHECK (ref ~ '^[A-Za-z0-9-]{8,64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
