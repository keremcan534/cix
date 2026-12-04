-- Sahne packs (emoji.mjs): animations only someone on a mic sends. The app's own 'sahne' is one; the admins add others (a
-- sold one, say) and move animations between them. NULL: an ordinary pack (the app's own say it themselves).
ALTER TABLE emoji_packs ADD COLUMN IF NOT EXISTS stage boolean;
-- How long an uploaded Lottie animation plays (a Sahne one stays on the mic that long); NULL: not known, or a picture.
ALTER TABLE emoji_stickers ADD COLUMN IF NOT EXISTS art_ms integer CHECK (art_ms BETWEEN 1 AND 60000);
