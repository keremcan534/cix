-- Undo of 250_agency_period_move.sql: the period of a ledger row is fixed again (the rows already moved stay where
-- they are; their amounts never changed).
CREATE OR REPLACE FUNCTION agency_ledger_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.agency_id, NEW.kind, NEW.amount, NEW.rate, NEW.commission_id, NEW.transfer_id, NEW.reverses, NEW.period, NEW.created_at)
     IS DISTINCT FROM (OLD.agency_id, OLD.kind, OLD.amount, OLD.rate, OLD.commission_id, OLD.transfer_id, OLD.reverses, OLD.period, OLD.created_at) THEN
    RAISE EXCEPTION 'agency_ledger amounts are never changed; write a reversal or an adjustment' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
