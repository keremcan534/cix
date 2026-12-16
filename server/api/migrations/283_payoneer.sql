-- Payoneer ile ödeme (payoneer.mjs, owners 16 Dec 2026: "payoneer ile ödeme yapma bizim onlara sistemi kuralım").
-- A person links a Payoneer account once (Payoneer's registration link); staff then send a withdrawal or an approved
-- agency payout to it through Payoneer Mass Payout, and Payoneer's answer marks it paid.

-- Para çekme to a linked Payoneer account: method 'payoneer' (account = 'Payoneer · <payee id>').
ALTER TABLE withdrawals DROP CONSTRAINT withdrawals_method_check;
ALTER TABLE withdrawals ADD CONSTRAINT withdrawals_method_check CHECK (method IN ('iban', 'other', 'payoneer'));

-- One link per person and Payoneer environment (sandbox: Payoneer's test environment, live: real money). payee_id is
-- ours, random, what Payoneer knows the person by; never the account's own id. status as Payoneer last said:
-- pending (link made, registration not finished or not approved yet), active, inactive, declined.
CREATE TABLE payoneer_payees (
  user_id     uuid NOT NULL REFERENCES users(id),
  env         text NOT NULL CHECK (env IN ('sandbox', 'live')),
  payee_id    text NOT NULL UNIQUE CHECK (payee_id ~ '^[A-Za-z0-9]{8,40}$'),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'inactive', 'declined')),
  status_text text CHECK (char_length(status_text) <= 200),
  links       integer NOT NULL DEFAULT 0,
  link_at     timestamptz,
  checked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, env)
);
CREATE INDEX payoneer_payees_pending ON payoneer_payees(checked_at NULLS FIRST) WHERE status = 'pending';

-- Each transfer sent through Payoneer for a withdrawal or an agency payout. client_ref is what Payoneer knows it by
-- (unique there too, so a retry of the same attempt can never pay twice); a new attempt after a failure gets a new
-- one. status: sending (asked, the answer not known yet), pending (Payoneer took it), paid (Payoneer transferred it),
-- failed / cancelled (no money left). sandbox: sent to Payoneer's test environment (never marks the request paid).
CREATE TABLE payoneer_payouts (
  id               bigserial PRIMARY KEY,
  kind             text NOT NULL CHECK (kind IN ('withdrawal', 'agency')),
  withdrawal_id    bigint REFERENCES withdrawals(id),
  agency_payout_id bigint REFERENCES agency_payouts(id),
  attempt          integer NOT NULL CHECK (attempt >= 1),
  client_ref       text NOT NULL UNIQUE CHECK (client_ref ~ '^[A-Za-z0-9-]{6,50}$'),
  user_id          uuid NOT NULL REFERENCES users(id),
  payee_id         text NOT NULL,
  sandbox          boolean NOT NULL,
  amount           numeric(14,2) NOT NULL CHECK (amount > 0),
  currency         text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status           text NOT NULL CHECK (status IN ('sending', 'pending', 'paid', 'failed', 'cancelled')),
  payoneer_status  text CHECK (char_length(payoneer_status) <= 200),
  reason           text CHECK (char_length(reason) <= 300),
  sent_by          uuid NOT NULL REFERENCES users(id),
  sent_panel       jsonb,
  sent_at          timestamptz NOT NULL DEFAULT now(),
  checked_at       timestamptz,
  done_at          timestamptz,
  CHECK ((kind = 'withdrawal') = (withdrawal_id IS NOT NULL) AND (kind = 'agency') = (agency_payout_id IS NOT NULL)),
  UNIQUE (withdrawal_id, attempt),
  UNIQUE (agency_payout_id, attempt)
);
-- One transfer on its way (or done) per request: a second send waits for the first to fail.
CREATE UNIQUE INDEX payoneer_payouts_one_wd ON payoneer_payouts(withdrawal_id) WHERE status IN ('sending', 'pending', 'paid');
CREATE UNIQUE INDEX payoneer_payouts_one_ap ON payoneer_payouts(agency_payout_id) WHERE status IN ('sending', 'pending', 'paid');
CREATE INDEX payoneer_payouts_open ON payoneer_payouts(checked_at NULLS FIRST) WHERE status IN ('sending', 'pending');
CREATE INDEX payoneer_payouts_recent ON payoneer_payouts(id DESC);
