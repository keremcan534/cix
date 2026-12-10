-- Ajanstan ayrılma (owners, 10 Dec 2026): a streamer asks to leave her agency; the agency lets her go free, names a fee
-- (awaiting_payment until she pays it), or the request times out. One open request per streamer; ref makes a retry safe.
CREATE TABLE agency_leaves (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  streamer_id   uuid NOT NULL REFERENCES users(id),
  agency_id     uuid NOT NULL REFERENCES agencies(id),
  note          text,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'awaiting_payment', 'completed', 'withdrawn', 'cancelled')),
  outcome       text CHECK (outcome IN ('free', 'paid', 'timeout', 'admin_free')),
  fee           bigint,
  fee_set_by    uuid REFERENCES users(id),
  fee_set_at    timestamptz,
  paid_at       timestamptz,
  decided_by    uuid REFERENCES users(id),
  decided_at    timestamptz,
  decision_note text,
  reminded_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  ref           text UNIQUE,
  CONSTRAINT agency_leaves_fee_positive CHECK (status <> 'awaiting_payment' OR fee >= 1)
);
CREATE UNIQUE INDEX agency_leaves_one_open ON agency_leaves(streamer_id) WHERE status IN ('pending', 'awaiting_payment');
CREATE INDEX agency_leaves_agency ON agency_leaves(agency_id, status, created_at);
CREATE INDEX agency_leaves_streamer ON agency_leaves(streamer_id, created_at DESC);

-- The fee a streamer pays to leave is a ledger line of the agency.
ALTER TABLE agency_ledger DROP CONSTRAINT agency_ledger_kind_check;
ALTER TABLE agency_ledger ADD CONSTRAINT agency_ledger_kind_check CHECK (kind IN ('direct', 'difference', 'transition', 'transfer_fee', 'adjustment', 'reversal', 'assistant', 'level', 'leave_fee'));
