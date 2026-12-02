-- Withdrawals (withdraw.mjs): staff lock a request before they send the bank transfer (Ödemeye başla). From then on
-- the host can no longer cancel it (and take the diamonds back while the money is on its way), another staffer can't
-- start it too, and only then can it be marked paid. The status stays 'pending' (older APKs know only the four).
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS processing_at timestamptz;
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS processing_by uuid REFERENCES users(id);
