-- Koruma puanı (owners, 8 Dec 2026; docs/KORUMA.md): a gift no longer adds its coins as points. As İlişki's İDP
-- (relationship-xp.mjs), the day's coins from the guardian to the ward make the day's points: coins / 250, rounded
-- (2 999 → 12). Canlı ayarlar › Koruma sets the 250 (guard_coins_per_point); guards.mjs writes it to guard_rate,
-- which the trigger reads. A day under 6 points costs 8 at the next midnight, and a Koruma whose points reach 0 ends
-- (guards.mjs runGuardDecay). The Yankı-bound threshold limit is gone (a fixed limit, Canlı ayarlar).

-- The coins sent on gift_day and the points they made, so a later gift of the same day only adds what the day's
-- total now rounds to on top.
ALTER TABLE guards
  ADD COLUMN day_coins bigint NOT NULL DEFAULT 0 CHECK (day_coins >= 0),
  ADD COLUMN day_points bigint NOT NULL DEFAULT 0 CHECK (day_points >= 0);

CREATE TABLE guard_rate (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  coins_per_point integer NOT NULL CHECK (coins_per_point > 0)
);
INSERT INTO guard_rate (coins_per_point) VALUES (250);

-- The points of before were coins: the same scale now (rounded); a pair left with none ends.
UPDATE guards SET points = round(points / 250.0)::bigint WHERE ended_at IS NULL;
UPDATE guards SET ended_at = now() WHERE ended_at IS NULL AND points = 0;
-- A threshold set in coins becomes points too.
UPDATE guard_settings SET threshold = round(threshold / 250.0)::bigint;

CREATE OR REPLACE FUNCTION guard_points() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Europe/Istanbul')::date;
  rate integer := coalesce((SELECT coins_per_point FROM guard_rate), 250);
  g record;
  coins bigint;
  pts bigint;
BEGIN
  FOR g IN SELECT id, gift_day, day_coins, day_points FROM guards
            WHERE guardian = NEW.sender AND ward = NEW.recipient AND ended_at IS NULL FOR UPDATE LOOP
    coins := CASE WHEN g.gift_day = today THEN g.day_coins ELSE 0 END + NEW.total;
    pts := round(coins::numeric / rate)::bigint;
    UPDATE guards SET points = greatest(points + pts - CASE WHEN g.gift_day = today THEN g.day_points ELSE 0 END, 0),
                      day_coins = coins, day_points = pts, gift_day = today
     WHERE id = g.id;
  END LOOP;
  RETURN NULL;
END $$;
