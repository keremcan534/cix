-- Hesap silmede geri dönüş süresi (owners, 24 Dec 2026; account-wait.mjs, docs/HESAP_SILME.md): "Hesabı sil" no longer
-- erases at once. The account waits 7 days, looking deleted to everyone (deleted_at is set, as an erased one's, so every
-- list that leaves deleted accounts out leaves it out too), with erase_at the day it is erased. A sign-in before then
-- brings it back. An erased account has deleted_at and no erase_at.
ALTER TABLE users ADD COLUMN IF NOT EXISTS erase_at timestamptz;
-- What others would still read by its id while it waits (name, photo), put back when it returns.
ALTER TABLE users ADD COLUMN IF NOT EXISTS erase_hold jsonb;
ALTER TABLE users ADD CONSTRAINT users_erase_wait CHECK ((erase_at IS NULL) = (erase_hold IS NULL) AND (erase_at IS NULL OR deleted_at IS NOT NULL));
CREATE INDEX IF NOT EXISTS users_erase_at ON users (erase_at) WHERE erase_at IS NOT NULL;

-- scope 'restore': what a sign-in to a waiting account gets instead of a session when the app asks the person first
-- (one use, a day; only POST /api/auth/restore takes it).
ALTER TABLE sessions DROP CONSTRAINT sessions_scope_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_scope_check CHECK (scope IN ('full', 'appeal', 'store', 'restore'));
