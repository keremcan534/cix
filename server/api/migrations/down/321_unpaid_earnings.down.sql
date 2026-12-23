-- Undo of 321_unpaid_earnings.sql. Only with woman_earn_from empty and before it ever began: the code before it looks for
-- a diamond row for every gift, so each earning that was not written would read as a money error.
DROP TABLE IF EXISTS unpaid_earnings;
ALTER TABLE identity_checks DROP COLUMN IF EXISTS decided_gender;
