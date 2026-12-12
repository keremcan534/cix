-- Ödeme güvenliği (Dec 2026, finance-guard.mjs, docs/PARA_DENETIMI.md › Ödeme güvenliği): money must not leave the
-- platform because of a wrong setting, a wrong rate or a bug. Nothing here changes a balance or an existing row.

-- 1. Finans kaydı: every financial setting change, payout and safety decision, chained. Each row carries the hash of
-- the one before it and its own (sha256 over its fields and that hash), written by the trigger under one lock, so the
-- ids follow the chain. Rows are never changed or deleted (append_only, 006). A row changed or removed by hand, even
-- with the triggers off, breaks the chain: money-check.mjs `financelog` finds it within the hour.
CREATE SEQUENCE finance_log_id_seq;
CREATE TABLE finance_log (
  id         bigint PRIMARY KEY,
  created_at timestamptz NOT NULL,
  actor      uuid REFERENCES users(id),
  action     text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 60),
  target     text CHECK (char_length(target) <= 120),
  before     jsonb,
  after      jsonb,
  detail     jsonb NOT NULL DEFAULT '{}',
  ip         text NOT NULL DEFAULT '' CHECK (char_length(ip) <= 64),
  prev_hash  text NOT NULL,
  hash       text NOT NULL UNIQUE
);
ALTER SEQUENCE finance_log_id_seq OWNED BY finance_log.id;
CREATE INDEX finance_log_action ON finance_log(action, id DESC);

-- The text a row's hash is taken over. jsonb's text form is canonical (keys sorted), so it reads back the same.
CREATE FUNCTION finance_log_text(r finance_log) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT concat_ws('|', r.id::text, to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), coalesce(r.actor::text, '-'), r.action,
                   coalesce(r.target, '-'), coalesce(r.before::text, 'null'), coalesce(r.after::text, 'null'), r.detail::text, r.ip, r.prev_hash)
$$;
CREATE FUNCTION finance_log_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  last_hash text;
BEGIN
  -- One writer at a time until its transaction ends: the next one reads this row as the chain's last.
  PERFORM pg_advisory_xact_lock(7243100917);
  SELECT hash INTO last_hash FROM finance_log ORDER BY id DESC LIMIT 1;
  NEW.id := nextval('finance_log_id_seq');
  NEW.created_at := clock_timestamp();
  NEW.prev_hash := coalesce(last_hash, repeat('0', 64));
  NEW.hash := encode(sha256(convert_to(finance_log_text(NEW), 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER finance_log_chain BEFORE INSERT ON finance_log FOR EACH ROW EXECUTE FUNCTION finance_log_chain();
CREATE TRIGGER finance_log_append_only BEFORE UPDATE OR DELETE ON finance_log FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER finance_log_no_truncate BEFORE TRUNCATE ON finance_log FOR EACH STATEMENT EXECUTE FUNCTION append_only();

-- 2. Acil durdurma (circuit breaker): while the newest row is open, no money leaves (withdrawals started or paid,
-- agency payouts approved or paid, diamonds sold to a Jeton Noktası, agency earnings sent to one). Opened by the money
-- checks, a failed payout verification, a burst of reviews or by staff; closed only by a super admin with a note.
CREATE TABLE payout_breaker (
  id         bigserial PRIMARY KEY,
  open       boolean NOT NULL,
  source     text NOT NULL CHECK (source IN ('money_check', 'verify', 'anomaly', 'manual')),
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  detail     jsonb NOT NULL DEFAULT '{}',
  actor      uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER payout_breaker_append_only BEFORE UPDATE OR DELETE ON payout_breaker FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER payout_breaker_no_truncate BEFORE TRUNCATE ON payout_breaker FOR EACH STATEMENT EXECUTE FUNCTION append_only();

-- 3. Hesap bazlı ödeme limitleri: one account's own limits (lower than the platform's), a block, or a review of its
-- cash-outs, newest row in force wins (`until` passed: the row before it). Staff set them; a failed verification
-- blocks on its own, an unusual rise in diamonds asks for review for a week (source).
CREATE TABLE payout_limits (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id),
  per_request bigint CHECK (per_request IS NULL OR per_request >= 0),
  daily       bigint CHECK (daily IS NULL OR daily >= 0),
  weekly      bigint CHECK (weekly IS NULL OR weekly >= 0),
  blocked     boolean NOT NULL DEFAULT false,
  review      boolean NOT NULL DEFAULT false,
  until       timestamptz,
  source      text NOT NULL CHECK (source IN ('staff', 'verify', 'anomaly')),
  note        text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 300),
  set_by      uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payout_limits_user ON payout_limits(user_id, id DESC);
CREATE TRIGGER payout_limits_append_only BEFORE UPDATE OR DELETE ON payout_limits FOR EACH ROW EXECUTE FUNCTION append_only();

-- 4. İnceleme: a payout the server found unusual waits for staff. review: the reasons ([{ code, text }]); a different
-- staff member reviews it (released_*: by hand, or by starting it with a note), and with the two-person rule someone
-- else pays it.
-- per_usd: the diamond's value the request was priced at (its usd), so the money checks can work it out again.
ALTER TABLE withdrawals ADD COLUMN per_usd integer CHECK (per_usd IS NULL OR per_usd > 0);
ALTER TABLE withdrawals ADD COLUMN review jsonb;
ALTER TABLE withdrawals ADD COLUMN review_at timestamptz;
ALTER TABLE withdrawals ADD COLUMN released_at timestamptz;
ALTER TABLE withdrawals ADD COLUMN released_by uuid REFERENCES users(id);
ALTER TABLE withdrawals ADD COLUMN release_note text;
CREATE INDEX withdrawals_review ON withdrawals(id) WHERE review IS NOT NULL AND released_at IS NULL AND status = 'pending';
ALTER TABLE agency_payouts ADD COLUMN review jsonb;
ALTER TABLE agency_payouts ADD COLUMN review_at timestamptz;
ALTER TABLE agency_payouts ADD COLUMN released_at timestamptz;
ALTER TABLE agency_payouts ADD COLUMN released_by uuid REFERENCES users(id);
ALTER TABLE agency_payouts ADD COLUMN release_note text;

-- 5. Çift onay: a change to a critical finance setting (live-registry.mjs CRITICAL) waits here until a second staff
-- member approves it. Never deleted; once decided it doesn't change again, and what it proposes never changes.
CREATE TABLE live_settings_proposals (
  id          bigserial PRIMARY KEY,
  changes     jsonb NOT NULL,
  reason      text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 300),
  rollback_of uuid,
  base_v      bigint NOT NULL,
  proposed_by uuid NOT NULL REFERENCES users(id),
  -- The proposer's accounts (panel.mjs ownAccounts): their panel account and the app accounts that are theirs. None of
  -- them may approve it.
  proposer_accounts uuid[] NOT NULL DEFAULT '{}',
  ip          text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'stale')),
  decided_by  uuid REFERENCES users(id),
  decided_at  timestamptz,
  note        text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  batch       uuid
);
CREATE INDEX live_settings_proposals_open ON live_settings_proposals(id) WHERE status = 'pending';
CREATE FUNCTION live_settings_proposal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'live_settings_proposals kayıtları silinemez'; END IF;
  IF OLD.status <> 'pending' THEN RAISE EXCEPTION 'sonuçlanmış öneri değiştirilemez'; END IF;
  IF NEW.changes IS DISTINCT FROM OLD.changes OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.proposed_by IS DISTINCT FROM OLD.proposed_by
     OR NEW.base_v IS DISTINCT FROM OLD.base_v OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.rollback_of IS DISTINCT FROM OLD.rollback_of
     OR NEW.proposer_accounts IS DISTINCT FROM OLD.proposer_accounts THEN
    RAISE EXCEPTION 'önerinin içeriği değiştirilemez';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER live_settings_proposal_guard BEFORE UPDATE OR DELETE ON live_settings_proposals FOR EACH ROW EXECUTE FUNCTION live_settings_proposal_guard();

-- 6. Geçmiş denetimi: each run over the whole history (finance-guard.mjs audit), with what it found. It reports only:
-- no checked row is ever changed or deleted by it.
CREATE TABLE finance_audits (
  id          bigserial PRIMARY KEY,
  actor       uuid REFERENCES users(id),
  started_at  timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now(),
  ms          integer NOT NULL,
  count       integer NOT NULL,
  problems    jsonb NOT NULL,
  error       text
);
CREATE TRIGGER finance_audits_append_only BEFORE UPDATE OR DELETE ON finance_audits FOR EACH ROW EXECUTE FUNCTION append_only();

-- 7. Where the stricter money checks start (money-check.mjs wdmath, paymath, commissions): rows paid before this
-- migration were worked out with floats and may be a kuruş off, and commissions of the first agency rules followed
-- other shares; the history audit reports those, the live watch (and the breaker) only the rows after them.
CREATE TABLE finance_guard_state (
  id                 integer PRIMARY KEY CHECK (id = 1),
  math_withdrawal_id bigint NOT NULL,
  math_payout_id     bigint NOT NULL,
  math_commission_id bigint NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
INSERT INTO finance_guard_state (id, math_withdrawal_id, math_payout_id, math_commission_id)
SELECT 1, coalesce((SELECT max(id) FROM withdrawals), 0), coalesce((SELECT max(id) FROM agency_payouts), 0), coalesce((SELECT max(id) FROM agency_commissions), 0);
