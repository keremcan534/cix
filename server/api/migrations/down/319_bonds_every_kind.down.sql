-- Undo of 319_bonds_every_kind.sql: one active and one pending bond per pair again. It ends nobody's bond and gives no
-- coins back: while two people have two active (or two pending) bonds the old index can't be made and this whole file
-- fails, changing nothing. End those first (panel › Bağ listesi), or keep 319: the server before it runs on it too.
CREATE UNIQUE INDEX IF NOT EXISTS bonds_pair_active ON bonds (pair_lo, pair_hi) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS bonds_pair_pending ON bonds (pair_lo, pair_hi) WHERE status = 'pending';
DROP INDEX IF EXISTS bonds_pair_kind_active;
DROP INDEX IF EXISTS bonds_pair_kind_pending;
