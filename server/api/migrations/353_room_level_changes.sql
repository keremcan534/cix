-- Oda seviyeleri (room-levels-admin.mjs, owners 1 Jan 2027): each save of the panel's one screen for what every room
-- level gives: who, why, what changed ([{ path, before, after }]) and, for an undo, the save it took back. The values
-- themselves stay where they were (level_settings 'room', live_settings, room_bgs).
CREATE TABLE room_level_changes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor      uuid REFERENCES users(id) ON DELETE SET NULL,
  reason     text NOT NULL,
  changes    jsonb NOT NULL,
  undo_of    bigint REFERENCES room_level_changes(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
