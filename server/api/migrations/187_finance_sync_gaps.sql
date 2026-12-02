-- Finance Control feed (finance-sync.mjs).
--
-- 1. No time window any more: ledger ids are handed out before commit, so a transaction that stays open can commit
--    a lower id after higher ones were read and the cursor moved past it. Each round now notes the ids below its
--    cursor it could not see yet, and reads them again until they turn up, or until every transaction that was open
--    when they were noted has ended (then the id was rolled back and never comes).
CREATE TABLE IF NOT EXISTS finance_sync_gaps (
  ledger_id bigint PRIMARY KEY,
  seen_at   timestamptz NOT NULL
);

-- 2. A store refund goes to the panel from the purchase itself, also when it took nothing back (all its coins spent,
--    its gifts' diamonds unlocked: no ledger row). refunded_at is the refund transaction's time, the same as its
--    refund rows' created_at, so the event matches one already sent from such a row (the panel's duplicate check
--    compares the whole event). refund_synced_at: handed to the panel.
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS refunded_at timestamptz;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS refund_synced_at timestamptz;

-- Refunds made before: the time of their refund rows, else of the refund's audit row.
UPDATE purchases p SET refunded_at = r.at
  FROM (SELECT (detail->>'purchase')::bigint AS id, min(created_at) AS at
          FROM ledger
         WHERE ref LIKE 'refund:%' AND reason LIKE 'İade%' AND detail->>'purchase' ~ '^[0-9]+$'
         GROUP BY 1) r
 WHERE p.id = r.id AND p.status = 'refunded' AND p.refunded_at IS NULL;
UPDATE purchases p SET refunded_at = a.at
  FROM (SELECT detail->>'purchase' AS id, min(created_at) AS at FROM audit_events WHERE action = 'purchase.refund' GROUP BY 1) a
 WHERE a.id = p.id::text AND p.status = 'refunded' AND p.refunded_at IS NULL;

CREATE INDEX IF NOT EXISTS purchases_refund_unsynced ON purchases (id) WHERE refunded_at IS NOT NULL AND refund_synced_at IS NULL;

-- A refused refund sent from a purchase has no ledger row.
ALTER TABLE finance_sync_failed ALTER COLUMN ledger_id DROP NOT NULL;
