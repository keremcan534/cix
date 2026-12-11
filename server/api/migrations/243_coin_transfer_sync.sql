-- Jeton Noktası loads go to the finance panel as coin_transfer (finance-sync.mjs) from 12 Dec 2026. Those made before
-- were read and passed over: their receiving rows wait as gaps, so the next sync round sends them once. Without them
-- the panel saw only the receiver's spends and raised "jeton bakiyesi negatif".
INSERT INTO finance_sync_gaps (ledger_id, seen_at)
SELECT id, now() FROM ledger
WHERE currency = 'coin' AND amount > 0 AND counterparty IS NOT NULL AND ref LIKE '%-in' AND jsonb_typeof(detail->'transfer') = 'number'
ON CONFLICT DO NOTHING;
