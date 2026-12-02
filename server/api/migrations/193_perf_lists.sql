-- Hot lists (perf audit, Dec 2026): indexes so each list reads what it shows, not every row ever written.
--
-- Mesajlar (GET /api/conversations): the unread lines one person has from one sender. messages_unread (recipient)
-- made each talk's count walk all of the person's unread lines.
CREATE INDEX IF NOT EXISTS messages_unread_from ON messages (recipient, sender) WHERE read_at IS NULL;

-- Odalar (GET /api/rooms): rooms are paused, not closed, when they rest (room-autoclose.mjs), so the open ones are
-- every room ever opened. The list reads the awake ones, plus my own and the ones I run.
CREATE INDEX IF NOT EXISTS rooms_awake ON rooms (created_at) WHERE closed_at IS NULL AND paused_at IS NULL;
-- room_admins' key starts with the room; the list asks by the person.
CREATE INDEX IF NOT EXISTS room_admins_user ON room_admins (user_id);

-- Keşfet (GET /api/discover): 'new' reads the newest accounts first, 'home' the most recently seen sessions first.
CREATE INDEX IF NOT EXISTS users_newest ON users (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS sessions_seen ON sessions (last_seen_at DESC);
