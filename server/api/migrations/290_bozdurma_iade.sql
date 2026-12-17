-- Elmas bozdurma iadesi (jeton.mjs reverseDiamondSale, Dec 2026): a Jeton Noktası (or panel staff) gives a host's
-- diamond sale back in full, when it was a mistake and the bank has not paid the host.
--   diamond_sale_reverse  the bank → the host who sold: the same diamonds back, unlocked; reverses = that diamond_sale;
--                         coins 0 (as the sale), value_tl = the sale's TL, note = the reason.
-- coin_transfers stays append-only: the return is a row of its own, at most one per sale (coin_transfers_reverses).
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_kind_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_kind_check
  CHECK (kind IN ('wholesale', 'bank_sale', 'diamond_sale', 'admin_load', 'admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse'));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_reverses_kind;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_reverses_kind
  CHECK ((kind IN ('admin_reverse', 'wholesale_reverse', 'diamond_sale_reverse')) = (reverses IS NOT NULL));
ALTER TABLE coin_transfers DROP CONSTRAINT coin_transfers_coins_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_coins_check
  CHECK (coins > 0 OR (kind IN ('diamond_sale', 'diamond_sale_reverse') AND coins = 0));

-- Sales given back by hand before this (17 Dec 2026, when no row of this kind could be written): the seller's ledger row
-- 'manual-refund:diamond_sale:<sale id>' (and the bank's '…-out') moved the diamonds. Each gets its diamond_sale_reverse
-- row now, so the sale reads as given back and İade et refuses it (only once). Balances are not touched: the ledger rows
-- already moved them. Safe to run again: a sale that already has its return is skipped.
INSERT INTO coin_transfers (kind, from_user, to_user, coins, diamonds, value_tl, note, actor, ip, ref, reverses, created_at)
SELECT 'diamond_sale_reverse', t.to_user, t.from_user, 0, t.diamonds, t.value_tl, 'Elle iade edildi (göç 290 kaydı)',
       coalesce(l.actor, t.to_user), '', l.ref, t.id, l.created_at
  FROM coin_transfers t
  JOIN LATERAL (SELECT x.ref, x.actor, x.created_at FROM ledger x
                 WHERE x.user_id = t.from_user AND x.currency = 'diamond' AND x.ref = 'manual-refund:diamond_sale:' || t.id
                 ORDER BY x.id LIMIT 1) l ON true
 WHERE t.kind = 'diamond_sale' AND t.from_user IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM coin_transfers r WHERE r.reverses = t.id);
