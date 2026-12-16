-- Undoes 283_payoneer.sql. A withdrawal asked to Payoneer blocks it (the old method check would fail): settle those first.
DROP TABLE payoneer_payouts;
DROP TABLE payoneer_payees;
ALTER TABLE withdrawals DROP CONSTRAINT withdrawals_method_check;
ALTER TABLE withdrawals ADD CONSTRAINT withdrawals_method_check CHECK (method IN ('iban', 'other'));
