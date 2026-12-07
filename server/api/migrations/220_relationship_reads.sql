-- İlişki (152, 153): two reads that went through a whole table, a table that grows every day the feature runs.
--
-- A store refund (jeton.mjs refundPurchase → relationship-xp.mjs reverseGiftXp) looks up each refunded gift's İDP event
-- by its key alone, while every account on the purchase's trail is locked. The unique key (bond_id, source_key) starts
-- with the bond, so each lookup read the whole table: about 0.6 s at 2.4 million rows, two minutes for a purchase spent
-- as 200 gifts, with the buyer and every one of those hosts locked. Only gift events are looked up this way.
CREATE INDEX IF NOT EXISTS relationship_xp_events_gift ON relationship_xp_events (source_key) WHERE source = 'gift';

-- Çift Sıralaması's minute tick (relationship-ranks.mjs periodSums) sums this week, this month and the last 7 days. The
-- primary key starts with the bond, so each sum read every day ever written: about 0.7 s at 1.8 million rows (5,000
-- couples, one year), three times a minute. A day is never updated, so the index keeps the rows' updates HOT.
CREATE INDEX IF NOT EXISTS relationship_days_day ON relationship_days (day);
