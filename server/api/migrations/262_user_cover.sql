-- Kapak resmi (social.mjs PATCH /api/me coverUrl, docs/SUNUCU.md): the wide picture at the top of a profile,
-- set apart from the profile photo. NULL: none set, and the profile shows the profile photo there, as before.
ALTER TABLE users ADD COLUMN IF NOT EXISTS cover_url text;
