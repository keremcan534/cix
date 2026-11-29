-- Dinamik oda sıralaması (room-rank.mjs, room-rank-rules.mjs; owners, 29 Nov 2026).
-- room_rank: each open room's last score and its parts, for the room list and the panel (computed every minute).
-- room_rank_pins: the rooms staff pinned to a place in the list, by their owner (a room opened again keeps its pin).
-- room_returns: when someone was last in an owner's room and when they last came back, for "Tekrar gelen".
CREATE TABLE IF NOT EXISTS room_rank (
  room_id     uuid PRIMARY KEY REFERENCES rooms(id),
  score       int NOT NULL,
  parts       jsonb NOT NULL,
  counts      jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_rank_pins (
  owner      uuid PRIMARY KEY REFERENCES users(id),
  position   int NOT NULL CHECK (position BETWEEN 1 AND 100),
  until      timestamptz,
  note       text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_returns (
  owner       uuid NOT NULL REFERENCES users(id),
  user_id     uuid NOT NULL REFERENCES users(id),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  returned_at timestamptz,
  PRIMARY KEY (owner, user_id)
);
CREATE INDEX IF NOT EXISTS room_returns_seen ON room_returns (last_seen);
