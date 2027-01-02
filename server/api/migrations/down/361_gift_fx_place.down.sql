-- 360_gift_fx_place: every gift's video plays in the middle again.
ALTER TABLE custom_gifts DROP COLUMN IF EXISTS fx_hit_ms;
ALTER TABLE custom_gifts DROP COLUMN IF EXISTS fx_place;
