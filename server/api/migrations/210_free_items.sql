-- Ücretsiz eşya ve hediye (owners, 4 Dec 2026: "ücretli veya ücretsiz her şeyi yapabilmeliyiz"): the panel may set a
-- price of 0 on a shop item, a seat color and a gift. A free buy or send writes no ledger row (nothing moves), so the
-- rows that record it may now carry 0. Only the lower bound changes; the upper bounds stay as they were.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conrelid::regclass::text AS tbl, con.conname
      FROM pg_constraint con
     WHERE con.contype = 'c'
       AND con.conrelid IN ('gift_events'::regclass, 'custom_gifts'::regclass, 'shop_items'::regclass, 'room_seat_colors'::regclass)
       AND pg_get_constraintdef(con.oid) ~ '\m(price|unit_price|total)\M'
       AND pg_get_constraintdef(con.oid) !~ '\m(kind|look|icon|motion|place)\M'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE gift_events ADD CONSTRAINT gift_events_unit_price_check CHECK (unit_price >= 0);
ALTER TABLE gift_events ADD CONSTRAINT gift_events_total_check CHECK (total >= 0);
ALTER TABLE custom_gifts ADD CONSTRAINT custom_gifts_price_check CHECK (price BETWEEN 0 AND 1000000);
ALTER TABLE shop_items ADD CONSTRAINT shop_items_price_check CHECK (price BETWEEN 0 AND 10000000);
ALTER TABLE room_seat_colors ADD CONSTRAINT room_seat_colors_price_check CHECK (price >= 0);
