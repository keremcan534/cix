-- Play money lookups (wallet.mjs everHadPlayMoney): whether this database ever held a test coin. Para Çek and agency
-- payouts asked it now and then; Jeton Noktası'na bozdurma (jeton.mjs) asks it on every sale. On a clean database
-- the answer is "no", which without these meant reading all of coin_lots, purchases and the ledger each time; with
-- them each EXISTS reads a partial index that stays empty.
CREATE INDEX IF NOT EXISTS coin_lots_play ON coin_lots (id) WHERE channel = 'test';
CREATE INDEX IF NOT EXISTS purchases_play ON purchases (id) WHERE platform = 'test' OR sandbox;
CREATE INDEX IF NOT EXISTS ledger_play ON ledger (id) WHERE currency = 'coin' AND reason = 'Test yüklemesi';
