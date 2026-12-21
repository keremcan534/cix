-- Undo of 311_agency_payout_pay_to.sql: the payout details typed with an agency payout request are dropped.
ALTER TABLE agency_payouts
  DROP CONSTRAINT IF EXISTS agency_payouts_pay_to_whole,
  DROP COLUMN IF EXISTS holder_matches_id,
  DROP COLUMN IF EXISTS pay_account,
  DROP COLUMN IF EXISTS pay_holder,
  DROP COLUMN IF EXISTS pay_method;
