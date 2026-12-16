-- Hareketli profil fotoğrafı (Rütbe: RANK_ANIMATED_AVATAR; rank-media.mjs, docs/RUTBE_MOTORU.md). A short, silent,
-- looping animated WebP the server made from the person's video or GIF. It never replaces the still profile photo
-- (avatar_url, what older apps and everyone show when the right is off): it is shown while avatar_anim_until is ahead,
-- which the server keeps at the end of the person's Rütbe while the right applies, and NULL while it doesn't (their
-- Rütbe ended or was suspended, they turned the right off). avatar_anim_src: the upload it was made from (a retry of the
-- same request answers as done).
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_anim_url text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_anim_until timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_anim_src text;
-- The few who have one: the sweep's list and the storage's "still in use?" look-up.
CREATE INDEX IF NOT EXISTS users_avatar_anim ON users (avatar_anim_url) WHERE avatar_anim_url IS NOT NULL;
