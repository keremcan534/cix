-- Hot-path sums that grew with history (audit Dec 2026).
--
-- 1. Cömertlik and Yankı running totals (wealth-points.mjs levelPointsOf). GET /api/me, profiles and the level gates
--    summed the account's whole ledger on every call. points_tally keeps what was counted up to one ledger id of the
--    account; a read adds only the account's newer rows. Derived data: dropping a row (or the whole table) only
--    makes the next read count from the start again. A row counted under another rule (TALLY_RULE) or before a
--    refund marked one of the account's coin lots (refunded) is counted again from the start.
CREATE TABLE points_tally (
  user_id  uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  upto     bigint NOT NULL,
  wealth   bigint NOT NULL,
  charm    bigint NOT NULL,
  refunded int NOT NULL,
  rule     int NOT NULL
);
-- The refund marker read on every points read: refunds are rare, so this index stays tiny.
CREATE INDEX coin_lots_refunded ON coin_lots (user_id) WHERE refunded_by IS NOT NULL;

-- 2. The hourly money check (alerts.mjs, money-check.mjs) reads only what changed since its last clean run.
--    The previous row of an account in one currency (chain) and its last balance (balance), without walking back
--    through the other currency's rows.
CREATE INDEX ledger_user_currency ON ledger (user_id, currency, id);
-- The event tables by the time they were written or last changed.
CREATE INDEX paid_events_time ON paid_events (created_at);
CREATE INDEX private_album_unlocks_time ON private_album_unlocks (created_at);
CREATE INDEX message_holds_changed ON message_holds ((coalesce(settled_at, delivered_at)));
CREATE INDEX game_wallet_tx_changed ON game_wallet_tx (updated_at);
-- window_from: the next hourly run checks rows written from here on (NULL: from money_check_from's ledger id, all of
-- it); full_at: the last full run of the watched part, made once a day (MONEY_CHECK_FULL_H).
ALTER TABLE money_check_from ADD COLUMN window_from timestamptz, ADD COLUMN full_at timestamptz;
