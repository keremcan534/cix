-- Undo of 237_agency_leaves.sql. Never applied by the API; run by hand with the API stopped. Leave requests are lost;
-- fails while a 'leave_fee' ledger line exists (delete or reclassify those first).
BEGIN;
DROP TABLE agency_leaves;
ALTER TABLE agency_ledger DROP CONSTRAINT agency_ledger_kind_check;
ALTER TABLE agency_ledger ADD CONSTRAINT agency_ledger_kind_check CHECK (kind IN ('direct', 'difference', 'transition', 'transfer_fee', 'adjustment', 'reversal', 'assistant', 'level'));
DELETE FROM schema_migrations WHERE name = '237_agency_leaves.sql';
COMMIT;
