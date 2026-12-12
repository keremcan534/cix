-- Oyun kuruşu, 12 Dec 2026: TingU's balance has two decimals (a win can be 0,01 of a bet; never rounded). A coin stays
-- whole everywhere else: what is below one coin waits in users.game_cents (hundredths of a coin) and only TingU's
-- games see it (balance = coins + game_cents / 100). A win's whole coins go in as normal coins and the rest here; a
-- bet takes from here first and its whole coins the usual way (game-providers.mjs); a bet given back puts what it took
-- back, a whole coin it makes here as a normal coin (ledger ref gp:<provider>:<txId>:k).
ALTER TABLE users ADD COLUMN IF NOT EXISTS game_cents integer NOT NULL DEFAULT 0 CHECK (game_cents BETWEEN 0 AND 99);
-- What the wallet rows pruned after 180 days did to game_cents (game-providers.mjs prune), so the check still adds up.
ALTER TABLE users ADD COLUMN IF NOT EXISTS game_cents_base integer NOT NULL DEFAULT 0;

-- A TingU call's exact amount in hundredths (null for the standard wallet, whose amounts are whole) and what it did
-- to game_cents. Each account's game_cents is game_cents_base + the sum of its rows' cent_leg (money-check.mjs gamecents).
ALTER TABLE game_wallet_tx ADD COLUMN IF NOT EXISTS cents bigint CHECK (cents IS NULL OR cents >= 0);
ALTER TABLE game_wallet_tx ADD COLUMN IF NOT EXISTS cent_leg integer NOT NULL DEFAULT 0;
