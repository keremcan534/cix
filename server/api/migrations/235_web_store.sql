-- Web mağazası (Coins Bank web store, docs/WEB_MAGAZA.md): coins bought on the web, paid at a payment provider's own
-- page, credited only once the provider's server confirms the payment. Real money stays off until a provider is
-- approved (web-store.mjs). Undo before any real sale: migrations/down/235_web_store.down.sql.
--
-- A credited web order is an ordinary purchases row (platform 'web') with its coins as a lot of channel 'web' (a
-- provider's test mode and the mock: 'test', play money), so the money checks, the finance feed, the data copy and
-- the store refund (jeton.mjs refundPurchase, which follows the coins wherever they went) work for it as for a
-- Google Play purchase.

ALTER TABLE purchases DROP CONSTRAINT purchases_platform_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_platform_check CHECK (platform IN ('ios', 'android', 'test', 'web'));

ALTER TABLE coin_lots DROP CONSTRAINT coin_lots_channel_check;
ALTER TABLE coin_lots ADD CONSTRAINT coin_lots_channel_check CHECK (channel IN
  ('google', 'apple', 'test', 'bonus', 'legacy', 'jeton_noktasi', 'toptan', 'bozdurma', 'cevir', 'kampanya', 'odul', 'ugurlu', 'canta', 'web'));

-- A web store sign-in: a session that opens the store's routes only (core.mjs auth refuses it everywhere else).
ALTER TABLE sessions DROP CONSTRAINT sessions_scope_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_scope_check CHECK (scope IN ('full', 'appeal', 'store'));

-- Packages: staff change them in the panel; a change of coins or price raises `rev`, so an order keeps what it was
-- sold as. Never deleted (orders point at them): retired_at takes one off the shelf.
CREATE TABLE store_packages (
  id          bigserial PRIMARY KEY,
  code        text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9-]{1,32}$'),
  coins       bigint NOT NULL CHECK (coins > 0 AND coins <= 100000000),
  bonus_coins bigint NOT NULL DEFAULT 0 CHECK (bonus_coins >= 0 AND bonus_coins <= 100000000),
  price_kurus bigint NOT NULL CHECK (price_kurus > 0 AND price_kurus <= 100000000000),
  currency    text NOT NULL DEFAULT 'TRY' CHECK (currency ~ '^[A-Z]{3}$'),
  active      boolean NOT NULL DEFAULT false,
  badge       text CHECK (badge IN ('popular', 'best', 'new')),
  sort        int NOT NULL DEFAULT 0,
  title_tr    text NOT NULL DEFAULT '' CHECK (char_length(title_tr) <= 60),
  title_en    text NOT NULL DEFAULT '' CHECK (char_length(title_en) <= 60),
  rev         int NOT NULL DEFAULT 1,
  retired_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users(id)
);

-- The owners' starting list (8 Dec 2026): 1.000 coins = 200 TL. Up to 2.000 TL on sale; the larger ones stay off
-- until the provider's approval and a risk review (the panel turns them on). No badge: every package has the same
-- rate and nothing has sold yet, so "most chosen" or "best value" would not be true (staff set one when it is).
INSERT INTO store_packages (code, coins, price_kurus, active, badge, sort) VALUES
  ('500', 500, 10000, true, NULL, 10),
  ('1000', 1000, 20000, true, NULL, 20),
  ('2500', 2500, 50000, true, NULL, 30),
  ('5000', 5000, 100000, true, NULL, 40),
  ('10000', 10000, 200000, true, NULL, 50),
  ('15000', 15000, 300000, false, NULL, 60),
  ('25000', 25000, 500000, false, NULL, 70),
  ('50000', 50000, 1000000, false, NULL, 80),
  ('75000', 75000, 1500000, false, NULL, 90),
  ('100000', 100000, 2000000, false, NULL, 100),
  ('250000', 250000, 5000000, false, NULL, 110),
  ('500000', 500000, 10000000, false, NULL, 120);

-- The store's settings (one row, a version per save) and every save with what it was before.
CREATE TABLE store_settings (
  id         int PRIMARY KEY CHECK (id = 1),
  value      jsonb NOT NULL DEFAULT '{}',
  v          int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id)
);
INSERT INTO store_settings (id) VALUES (1);
CREATE TABLE store_settings_log (
  id         bigserial PRIMARY KEY,
  v          int NOT NULL,
  before     jsonb NOT NULL,
  after      jsonb NOT NULL,
  actor      uuid REFERENCES users(id),
  reason     text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One order: what was shown and accepted (package, coins, price), who, from where, and how it ended. The provider's
-- payment id is unique per provider, so one payment can never credit two orders.
CREATE TABLE store_orders (
  id            bigserial PRIMARY KEY,
  order_no      text NOT NULL UNIQUE CHECK (order_no ~ '^SC-[0-9A-Z]{10}$'),
  user_id       uuid NOT NULL REFERENCES users(id),
  package_id    bigint NOT NULL REFERENCES store_packages(id),
  package_code  text NOT NULL,
  package_rev   int NOT NULL,
  coins         bigint NOT NULL CHECK (coins > 0),
  bonus_coins   bigint NOT NULL DEFAULT 0 CHECK (bonus_coins >= 0),
  price_kurus   bigint NOT NULL CHECK (price_kurus > 0),
  currency      text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status        text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'pending', 'held', 'credited', 'failed', 'expired', 'refunded', 'chargeback')),
  provider      text NOT NULL CHECK (char_length(provider) <= 30),
  provider_ref  text CHECK (char_length(provider_ref) <= 200),
  payment_id    text CHECK (char_length(payment_id) <= 200),
  sandbox       boolean NOT NULL,
  checkout_url  text CHECK (char_length(checkout_url) <= 2000),
  expires_at    timestamptz NOT NULL,
  idem_key      text NOT NULL CHECK (char_length(idem_key) <= 64),
  ip            text NOT NULL DEFAULT '' CHECK (char_length(ip) <= 64),
  user_agent    text NOT NULL DEFAULT '' CHECK (char_length(user_agent) <= 200),
  lang          text NOT NULL DEFAULT 'tr' CHECK (lang IN ('tr', 'en')),
  consent       jsonb NOT NULL,
  risk_score    int NOT NULL DEFAULT 0,
  risk_flags    text[] NOT NULL DEFAULT '{}',
  hold_reason   text CHECK (char_length(hold_reason) <= 40),
  fail_reason   text CHECK (char_length(fail_reason) <= 200),
  paid_kurus    bigint,
  paid_currency text CHECK (paid_currency ~ '^[A-Z]{3}$'),
  purchase_id   bigint REFERENCES purchases(id),
  refund_kurus  bigint,
  checked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  credited_at   timestamptz,
  closed_at     timestamptz,
  UNIQUE (user_id, idem_key),
  UNIQUE (provider, payment_id)
);
CREATE INDEX store_orders_user ON store_orders (user_id, id DESC);
CREATE INDEX store_orders_open ON store_orders (status, id) WHERE status IN ('created', 'pending', 'held');
CREATE INDEX store_orders_time ON store_orders (created_at);
CREATE INDEX store_orders_ip ON store_orders (ip, created_at);
CREATE UNIQUE INDEX store_orders_purchase ON store_orders (purchase_id) WHERE purchase_id IS NOT NULL;

-- Every change of an order, from where (customer, webhook, verify, reconcile, admin, system). Never changed.
CREATE TABLE store_order_events (
  id          bigserial PRIMARY KEY,
  order_id    bigint NOT NULL REFERENCES store_orders(id),
  source      text NOT NULL CHECK (source IN ('customer', 'webhook', 'verify', 'reconcile', 'admin', 'system')),
  from_status text,
  to_status   text,
  detail      jsonb NOT NULL DEFAULT '{}',
  actor       uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_order_events_order ON store_order_events (order_id, id);

-- Webhooks as they came: one row per provider event id (a copy of the same event is answered without doing
-- anything). A webhook whose signature failed has no trusted id (event_id NULL).
CREATE TABLE store_webhook_events (
  id          bigserial PRIMARY KEY,
  provider    text NOT NULL CHECK (char_length(provider) <= 30),
  event_id    text CHECK (char_length(event_id) <= 200),
  signature_ok boolean NOT NULL,
  outcome     text NOT NULL CHECK (outcome IN ('processed', 'ignored', 'rejected', 'error')),
  order_id    bigint REFERENCES store_orders(id),
  payload_sha text NOT NULL,
  summary     jsonb NOT NULL DEFAULT '{}',
  error       text CHECK (char_length(error) <= 500),
  ip          text NOT NULL DEFAULT '' CHECK (char_length(ip) <= 64),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);
CREATE INDEX store_webhook_events_time ON store_webhook_events (received_at);
CREATE INDEX store_webhook_events_order ON store_webhook_events (order_id) WHERE order_id IS NOT NULL;

-- Web sign-in codes, sent to the account's SimilarClub Sistem chat in the app. Only the hash is kept.
CREATE TABLE store_login_codes (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id),
  challenge  text NOT NULL UNIQUE CHECK (char_length(challenge) <= 64),
  code_hash  text NOT NULL,
  ip         text NOT NULL DEFAULT '' CHECK (char_length(ip) <= 64),
  tries      int NOT NULL DEFAULT 0,
  -- The SimilarClub notice that carried the code: its text is blanked once the code can't be used any more.
  notice_id  bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX store_login_codes_user ON store_login_codes (user_id, created_at);
CREATE INDEX store_login_codes_ip ON store_login_codes (ip, created_at);

-- A refund or chargeback that could not take everything back (coins already spent, gift diamonds already unlocked):
-- staff look into it and write down what they did.
CREATE TABLE store_reviews (
  id                   bigserial PRIMARY KEY,
  order_id             bigint NOT NULL REFERENCES store_orders(id),
  kind                 text NOT NULL CHECK (kind IN ('refund', 'chargeback', 'duplicate_payment', 'mismatch')),
  coins_recovered      bigint NOT NULL DEFAULT 0,
  coins_missing        bigint NOT NULL DEFAULT 0,
  unrecovered_diamonds bigint NOT NULL DEFAULT 0,
  detail               jsonb NOT NULL DEFAULT '{}',
  status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  note                 text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  resolved_by          uuid REFERENCES users(id),
  resolved_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_reviews_open ON store_reviews (id) WHERE status = 'open';

-- Staff actions that move money on an order (release a held order, credit one by hand, refund, chargeback, close):
-- one person asks, a different one approves (two-person rule), and both are on the row.
CREATE TABLE store_actions (
  id           bigserial PRIMARY KEY,
  order_id     bigint NOT NULL REFERENCES store_orders(id),
  kind         text NOT NULL CHECK (kind IN ('release', 'credit', 'refund', 'refund_external', 'chargeback', 'close', 'recover')),
  -- recover: coins taken back later from the buyer's balance, after a refund found them spent (a review's coins_missing).
  amount       bigint CHECK (amount IS NULL OR amount > 0),
  review_id    bigint REFERENCES store_reviews(id),
  reason       text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  evidence     text NOT NULL DEFAULT '' CHECK (char_length(evidence) <= 200),
  requested_by uuid NOT NULL REFERENCES users(id),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'rejected', 'failed', 'withdrawn')),
  decided_by   uuid REFERENCES users(id),
  decided_at   timestamptz,
  note         text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  result       jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX store_actions_one_pending ON store_actions (order_id) WHERE status = 'pending';

-- The mock provider's own side (payments/mock.mjs; test servers only): what a real provider would keep on its servers.
CREATE TABLE store_mock_payments (
  id             text PRIMARY KEY CHECK (char_length(id) <= 64),
  order_ref      text NOT NULL,
  amount_kurus   bigint NOT NULL,
  currency       text NOT NULL,
  status         text NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded', 'chargeback')),
  card_country   text,
  refunded_kurus bigint NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER store_order_events_append_only BEFORE UPDATE OR DELETE ON store_order_events FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER store_order_events_no_truncate BEFORE TRUNCATE ON store_order_events FOR EACH STATEMENT EXECUTE FUNCTION append_only();
CREATE TRIGGER store_settings_log_append_only BEFORE UPDATE OR DELETE ON store_settings_log FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER store_settings_log_no_truncate BEFORE TRUNCATE ON store_settings_log FOR EACH STATEMENT EXECUTE FUNCTION append_only();
