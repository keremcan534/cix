-- Finance Control feed (finance-sync.mjs), the additions of 2 Dec 2026.
--
-- 1. A store refund says what it took back and what it was. refund_coins: the coins the refund really took (every lot
--    of the purchase, wherever they went, and those held for a bond or a paid message), sent as the refund event's
--    coins_recovered. refund_kind 'chargeback': Google said so (voidedReason 7); the event goes as a chargeback. Both
--    are written with refunded_at, in the refund's transaction, so every row that sends the refund (its coin row, its
--    diamond rows, the purchase) builds the same event. Refunds made before stay NULL: their events, some already
--    sent, are built as they always were.
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS refund_coins bigint CHECK (refund_coins IS NULL OR refund_coins >= 0);
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS refund_kind text CHECK (refund_kind IS NULL OR refund_kind IN ('refund', 'chargeback'));

-- 2. What the store charged, when its answer says (the App Store's transaction: price in milliunits and currency).
--    NULL: the store didn't say (Google Play's purchase answer has no price); the panel gets the list price (price_tl).
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS store_price numeric(14, 3) CHECK (store_price IS NULL OR store_price >= 0);
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS store_currency text CHECK (store_currency IS NULL OR store_currency ~ '^[A-Z]{3}$');

-- 3. Money events that are no ledger row: a withdrawal or an agency payout marked paid, a store subscription's paid
--    period and its refund. Written in the decision's own transaction, so an event exists exactly when the decision
--    committed; the feed sends the rows not sent yet (no cursor: a row committed late is simply read next round) and
--    marks them. `event` is the panel event as built then (json keeps it byte for byte: the panel compares a key's
--    content). Rows are kept: a refund looks up whether its sale went.
CREATE TABLE IF NOT EXISTS finance_outbox (
  id         bigserial PRIMARY KEY,
  key        text NOT NULL UNIQUE CHECK (char_length(key) <= 200),
  event      json NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz
);
CREATE INDEX IF NOT EXISTS finance_outbox_unsent ON finance_outbox (id) WHERE sent_at IS NULL;
