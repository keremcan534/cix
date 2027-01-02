-- Nerede oynasın (owners, 2 Jan 2027): 'seat' plays a gift's video small over each receiver's photo on their mic (up to
-- four of them; more: once in the middle); NULL plays it in the middle of the screen, as every gift did before. An older
-- app plays it in the middle. fx_hit_ms: when in the video the gift hits (its mark lands on the photo then); NULL: the
-- app's own guess (about three quarters in).
ALTER TABLE custom_gifts ADD COLUMN IF NOT EXISTS fx_place text CHECK (fx_place IN ('seat'));
ALTER TABLE custom_gifts ADD COLUMN IF NOT EXISTS fx_hit_ms integer CHECK (fx_hit_ms BETWEEN 1 AND 60000);
