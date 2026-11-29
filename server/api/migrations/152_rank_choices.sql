-- Rütbe ayrıcalıkları, Faz 2 (rank-privileges.mjs, docs/RUTBE_MOTORU.md): what a person picked for a Rütbe right that
-- has choices, beside their on/off (prefs): { "nameStyle": "gold" }. Kept when the Rütbe ends, so it comes back with
-- it; shown only while their tier opens it. Going back: drop the column.
ALTER TABLE rank_user_preferences ADD COLUMN choices jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(choices) = 'object');
