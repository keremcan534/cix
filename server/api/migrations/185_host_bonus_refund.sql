-- Yayıncı haftalık bonusu and store refunds (audit, Dec 2026): the part of a bonus that the week's gifts still under
-- their refund lock paid for is locked with them (diamond_locks, channel 'yayinci_bonus'), and a store refund of one of
-- those gifts takes back what the week no longer reaches (host-bonus.mjs refundHostBonuses). refund_taken: the bonus
-- diamonds refunds took back so far (staff's own take-back stays in reversed_amount).
ALTER TABLE host_bonuses ADD COLUMN refund_taken bigint NOT NULL DEFAULT 0 CHECK (refund_taken >= 0);
