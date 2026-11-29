-- Elmas bozdurma (owners, 29 Nov 2026): the diamonds a host sells to a Coins Bank reach it as diamonds, not as coins;
-- the bank turns them into coins with Çevir when it wants. Such a transfer has no coins: coins = 0 is allowed for a
-- diamond sale only (older rows keep the coins they gave).
ALTER TABLE coin_transfers DROP CONSTRAINT IF EXISTS coin_transfers_coins_check;
ALTER TABLE coin_transfers ADD CONSTRAINT coin_transfers_coins_check CHECK (coins > 0 OR (kind = 'diamond_sale' AND coins = 0));
