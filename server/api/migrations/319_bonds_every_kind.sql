-- Sınırsız bağ (bonds.mjs, owners 23 Dec 2026): two people had one active and one pending bond, of any kind (151). Now
-- one of each kind: Kardeş, Kanka, Abla… with the same person at the same time, each its own bond with its own coins,
-- points and end. A relationship (Çift) still stands alone between the two (bonds.mjs POST /api/bonds/request).
CREATE UNIQUE INDEX IF NOT EXISTS bonds_pair_kind_active ON bonds (pair_lo, pair_hi, kind) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS bonds_pair_kind_pending ON bonds (pair_lo, pair_hi, kind) WHERE status = 'pending';
DROP INDEX IF EXISTS bonds_pair_active;
DROP INDEX IF EXISTS bonds_pair_pending;
