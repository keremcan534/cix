-- Undo of 323_account_delete_wait.sql. The accounts still waiting come back as they were (their name and photo from
-- erase_hold): the code before it knows no waiting account and would keep them half deleted for good.
UPDATE users SET deleted_at = NULL, name = erase_hold->>'name', avatar_url = erase_hold->>'avatar_url', avatar_anim_url = erase_hold->>'avatar_anim_url' WHERE erase_at IS NOT NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_erase_wait;
DROP INDEX IF EXISTS users_erase_at;
ALTER TABLE users DROP COLUMN IF EXISTS erase_at, DROP COLUMN IF EXISTS erase_hold;
DELETE FROM sessions WHERE scope = 'restore';
ALTER TABLE sessions DROP CONSTRAINT sessions_scope_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_scope_check CHECK (scope IN ('full', 'appeal', 'store'));
