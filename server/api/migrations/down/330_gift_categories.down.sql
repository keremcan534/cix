-- 330_gift_categories: the categories go (a gift stands on its own cat's shelf again) and the app's own shop items look
-- as in the app again. The API of before 330 must already run: this one reads both.
ALTER TABLE custom_gifts DROP COLUMN category_id;
DROP TABLE gift_categories;
DROP SEQUENCE gift_category_ids;
ALTER TABLE shop_items DROP CONSTRAINT shop_items_parts_check;
UPDATE shop_items SET art_url = NULL, motion_url = NULL, hole = NULL, hole_x = NULL, hole_y = NULL, art_box_l = NULL, art_box_t = NULL, art_box_r = NULL,
  art_box_b = NULL, art_box_of = NULL, video_url = NULL, video_v = NULL, video_bytes = NULL, job_status = NULL, plate = NULL, icon_url = NULL,
  look = CASE WHEN kind = 'seat' THEN look END WHERE builtin;
ALTER TABLE shop_items ADD CHECK (NOT builtin OR (art_url IS NULL AND video_url IS NULL AND job_status IS NULL AND plate IS NULL));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_look_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_look_check
  CHECK (CASE WHEN builtin THEN look IS NULL OR kind = 'seat' ELSE (kind IN ('bubble', 'wave', 'seat')) = (look IS NOT NULL) END);
ALTER TABLE shop_items DROP CONSTRAINT shop_items_icon_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_icon_check CHECK (icon_url IS NULL OR (NOT builtin AND kind = 'entry'));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_motion_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_motion_check CHECK (motion_url IS NULL OR (NOT builtin AND kind = 'frame' AND art_url IS NOT NULL));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_hole_at_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_hole_at_check CHECK ((hole_x IS NULL) = (hole_y IS NULL) AND (hole_x IS NULL OR (NOT builtin AND kind = 'frame')));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_art_box_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_art_box_check CHECK (
  (art_box_l IS NULL) = (art_box_t IS NULL) AND (art_box_l IS NULL) = (art_box_r IS NULL) AND (art_box_l IS NULL) = (art_box_b IS NULL)
  AND (art_box_of IS NULL OR (NOT builtin AND kind = 'frame'))
  AND (art_box_l IS NULL OR (art_box_of IS NOT NULL AND art_box_l >= 0 AND art_box_l < art_box_r AND art_box_r <= 1 AND art_box_t >= 0 AND art_box_t < art_box_b AND art_box_b <= 1))
);
