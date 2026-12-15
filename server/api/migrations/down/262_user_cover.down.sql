-- 262_user_cover: the cover pictures go (profiles show the profile photo there again).
ALTER TABLE users DROP COLUMN IF EXISTS cover_url;
