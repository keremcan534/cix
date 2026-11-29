-- Cilveli Mod (cilve.mjs): a room's switch, and when its staff last reset someone's count. The counts themselves are
-- not stored: they are read from gift_events (the gifts paid in the room).
CREATE TABLE IF NOT EXISTS room_cilve (
  room_id    uuid PRIMARY KEY REFERENCES rooms(id),
  -- When the mode was switched on (counting starts here); null: off.
  since      timestamptz,
  changed_by uuid NOT NULL REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_cilve_resets (
  room_id  uuid NOT NULL REFERENCES rooms(id),
  user_id  uuid NOT NULL REFERENCES users(id),
  at       timestamptz NOT NULL DEFAULT now(),
  reset_by uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (room_id, user_id)
);
