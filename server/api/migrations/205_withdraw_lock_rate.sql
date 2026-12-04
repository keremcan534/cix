-- Withdrawals (withdraw.mjs): the payout rate is fixed when staff start paying (Ödemeye başla). The panel shows the
-- TL to send at that rate, and Ödendi writes that rate and TL (pay_usd_try, pay_tl), so a Canlı ayarlar › Ödeme kuru
-- change between the bank transfer and Ödendi no longer records (and books in finance) a TL nobody sent. Requests
-- started before this column have none: they are paid at the rate in effect, as before.
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS processing_usd_try numeric(8, 2) CHECK (processing_usd_try IS NULL OR processing_usd_try > 0);
-- The summary (GET /api/admin/withdrawals/summary) counts decided requests by the day they were decided.
CREATE INDEX IF NOT EXISTS withdrawals_decided ON withdrawals (decided_at) WHERE decided_at IS NOT NULL;
