-- 328_season_sets: each event keeps its latest year's set only; the room backgrounds' links go.
DELETE FROM calendar_items WHERE item_kind = 'roombg';
DELETE FROM calendar_items i WHERE i.year < (SELECT max(x.year) FROM calendar_items x WHERE x.event_id = i.event_id);
ALTER TABLE calendar_items DROP CONSTRAINT calendar_items_pkey;
ALTER TABLE calendar_items ADD PRIMARY KEY (event_id, item_kind, item_id);
ALTER TABLE calendar_items DROP COLUMN year;
ALTER TABLE calendar_items DROP CONSTRAINT calendar_items_item_kind_check;
ALTER TABLE calendar_items ADD CONSTRAINT calendar_items_item_kind_check CHECK (item_kind IN ('gift', 'shop'));
