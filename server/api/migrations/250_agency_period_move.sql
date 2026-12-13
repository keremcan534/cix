-- Komisyon dönemi değişince (owners, 13 Dec 2026: Aylık → Haftalık) an agency's earnings still in an open period move
-- to the period of the new kind they fall in (agency-lib.mjs alignOpenPeriods). The ledger stays append-only for its
-- amounts: only the period of a row in no payout, whose period is not closed, may change, and not with anything else.
CREATE OR REPLACE FUNCTION agency_ledger_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.agency_id, NEW.kind, NEW.amount, NEW.rate, NEW.commission_id, NEW.transfer_id, NEW.reverses, NEW.created_at)
     IS DISTINCT FROM (OLD.agency_id, OLD.kind, OLD.amount, OLD.rate, OLD.commission_id, OLD.transfer_id, OLD.reverses, OLD.created_at)
     OR (NEW.period IS DISTINCT FROM OLD.period
         AND (OLD.payout_id IS NOT NULL OR NEW.payout_id IS NOT NULL
              OR EXISTS (SELECT 1 FROM agency_periods p WHERE p.period = OLD.period))) THEN
    RAISE EXCEPTION 'agency_ledger amounts are never changed; write a reversal or an adjustment' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
