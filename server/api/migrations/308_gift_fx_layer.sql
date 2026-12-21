-- Hediye videosunun katmanı (owners, 21 Dec 2026: an Oda roketi party gift plays over the room's background, under its
-- mics and chat): 'back' plays there; NULL plays over everything, as every gift did before. On an app's own gift NULL
-- is "as in the app" (over everything). An older app ignores it.
ALTER TABLE custom_gifts ADD COLUMN IF NOT EXISTS fx_layer text CHECK (fx_layer IN ('back'));
