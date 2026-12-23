-- Kazanç Detayları (diamond-ledger.mjs) reads one person's diamonds by day, week and month, newest first. Without this a
-- period came off ledger_created_at, everyone's rows of the month for one person's, so it slowed with every person who
-- joined (measured: docs/SUNUCU.md, 321). Diamonds only.
CREATE INDEX ledger_diamonds ON ledger (user_id, created_at DESC, id DESC) WHERE currency = 'diamond';
