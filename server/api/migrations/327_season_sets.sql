-- Sezonluk (owner, 24 Dec 2026: "her sene aynı şeyleri göndermeyeceğiz"): a season's items belong to one year's set
-- (calendar_items.year: the year of the occurrence they are sold in, calendar-rules.mjs occurrenceOf). This year's set
-- is sold this year; last year's stays where it was, found and copied from the panel, never sold by itself again.
-- 'roombg': a paid room background (room-bgs.mjs) may be linked too.
ALTER TABLE calendar_items DROP CONSTRAINT calendar_items_item_kind_check;
ALTER TABLE calendar_items ADD CONSTRAINT calendar_items_item_kind_check CHECK (item_kind IN ('gift', 'shop', 'roombg'));

ALTER TABLE calendar_items ADD COLUMN year int;

-- What is linked now goes into the set of the occurrence it was linked for: the first one that hasn't ended. A
-- published event's, up to 60 days after its end, is still the one that just ran (Yılbaşı 2027's items stay 2027's).
UPDATE calendar_items i SET year = coalesce(
  (SELECT min(o.year) FROM calendar_events e
     CROSS JOIN LATERAL generate_series(extract(year FROM now() AT TIME ZONE 'Europe/Istanbul')::int - 1, extract(year FROM now() AT TIME ZONE 'Europe/Istanbul')::int + 2) AS y
     CROSS JOIN LATERAL (SELECT y AS year, coalesce(
         -- A verified record is that year's day, whatever the model.
         (SELECT d.starts_on + d.days FROM calendar_dates d WHERE d.event_id = e.id AND d.year = y AND d.verified),
         CASE e.model
           WHEN 'fixed' THEN make_date(y, (e.rule->>'month')::int, (e.rule->>'day')::int) + coalesce((e.rule->>'days')::int, 1)
           -- The day after its last day; a range that crosses the new year ends the year after.
           WHEN 'range' THEN (make_date(y + CASE WHEN ((e.rule#>>'{to,month}')::int, (e.rule#>>'{to,day}')::int) < ((e.rule#>>'{from,month}')::int, (e.rule#>>'{from,day}')::int) THEN 1 ELSE 0 END,
                               (e.rule#>>'{to,month}')::int, 1) + (e.rule#>>'{to,day}')::int)
           -- Somewhere in its month: the month's end is close enough to tell the year.
           WHEN 'nth' THEN (make_date(y, (e.rule->>'month')::int, 1) + interval '1 month')::date
           WHEN 'once' THEN CASE WHEN left(e.rule->>'start', 4)::int = y THEN (e.rule->>'start')::date + coalesce((e.rule->>'days')::int, 1) END
         END) AS ends) AS o
    WHERE e.id = i.event_id AND o.ends IS NOT NULL
      AND o.ends + greatest(e.after_days, coalesce(e.sale_after, 0)) + CASE WHEN e.status = 'draft' THEN 0 ELSE 60 END > (now() AT TIME ZONE 'Europe/Istanbul')::date),
  (SELECT left(e.rule->>'start', 4)::int FROM calendar_events e WHERE e.id = i.event_id AND e.model = 'once'),
  extract(year FROM now() AT TIME ZONE 'Europe/Istanbul')::int);

ALTER TABLE calendar_items ALTER COLUMN year SET NOT NULL;
ALTER TABLE calendar_items ADD CONSTRAINT calendar_items_year_check CHECK (year BETWEEN 2020 AND 2100);
ALTER TABLE calendar_items DROP CONSTRAINT calendar_items_pkey;
ALTER TABLE calendar_items ADD PRIMARY KEY (event_id, year, item_kind, item_id);
