-- Aile, Faz 2 (docs/AILE_SISTEMI_PLAN.md; family-chat.mjs, family-rooms.mjs, family-assistant.mjs): the family chat
-- grows answers, pins, deletes, photos, voice notes, shared rooms, mentions and announcements; Aile Asistanı writes its
-- own lines; a manager may mute someone in the family chat; each person keeps where they read up to and how the
-- family may notify them; members link their rooms to the family. Only additions: older rows and older apps keep working.

-- A line Aile Asistanı (or the system) writes has no author; every other line keeps one.
ALTER TABLE family_messages ALTER COLUMN author DROP NOT NULL;
-- text, image (a photo), voice (a voice note), room (a shared room), announcement (pinned for everyone), gift (the
-- line a gift from the chat writes, gifts.mjs), assistant (Aile Asistanı), system.
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text'
  CHECK (kind IN ('text', 'image', 'voice', 'room', 'announcement', 'gift', 'assistant', 'system'));
ALTER TABLE family_messages ADD CONSTRAINT family_messages_author_kind CHECK ((author IS NULL) = (kind IN ('assistant', 'system')));
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS reply_to bigint REFERENCES family_messages(id);
-- The photo or voice note (media.mjs kinds familychat, familyvoice) and a voice note's length.
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS media_url text CHECK (media_url IS NULL OR char_length(media_url) <= 500);
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS media_ms int CHECK (media_ms IS NULL OR media_ms BETWEEN 0 AND 600000);
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES rooms(id);
-- The members a line names (@): they are told even when the chat is quiet for them.
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS mentions uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(mentions) <= 10);
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS pinned_by uuid REFERENCES users(id);
-- Deleted lines stay stored (moderation, staff); members read "Bu mesaj silindi".
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id);
-- What Aile Asistanı was telling (welcome, rank, leader, level, weekly, anniversary, disband).
ALTER TABLE family_messages ADD COLUMN IF NOT EXISTS about text CHECK (about IS NULL OR about ~ '^[a-z_]{2,20}$');
CREATE INDEX IF NOT EXISTS family_messages_pins ON family_messages (family_id, pinned_at DESC) WHERE pinned_at IS NOT NULL AND deleted_at IS NULL;
-- The lines a gift wrote are gifts (older ones stay text).
UPDATE family_messages SET kind = 'gift' WHERE kind = 'text' AND body LIKE 'Hediye gönderdi: %';

-- Where each person read their family's chat up to (the unread count).
CREATE TABLE IF NOT EXISTS family_reads (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  family_id  bigint NOT NULL REFERENCES families(id),
  last_read  bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A manager mutes someone in the family chat for a while (Canlı ayarlar › Aile yetkileri › family_perm_chat).
CREATE TABLE IF NOT EXISTS family_mutes (
  family_id  bigint NOT NULL REFERENCES families(id),
  user_id    uuid NOT NULL REFERENCES users(id),
  until      timestamptz NOT NULL,
  muted_by   uuid NOT NULL REFERENCES users(id),
  reason     text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, user_id)
);

-- How the family may notify me, and whether my profile shows my family. One row a person (one family a person).
CREATE TABLE IF NOT EXISTS family_prefs (
  user_id         uuid PRIMARY KEY REFERENCES users(id),
  -- all: every chat line; mentions: only lines that name me; off: none from the chat.
  chat            text NOT NULL DEFAULT 'mentions' CHECK (chat IN ('all', 'mentions', 'off')),
  announcements   boolean NOT NULL DEFAULT true,
  assistant       boolean NOT NULL DEFAULT true,
  show_on_profile boolean NOT NULL DEFAULT true,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- A member's room linked to the family: genel (anyone may come in), uyeler (only the family's members, and the room's
-- own staff), etkinlik (the family's event room). A room is linked to one family at most.
CREATE TABLE IF NOT EXISTS family_rooms (
  room_id   uuid PRIMARY KEY REFERENCES rooms(id),
  family_id bigint NOT NULL REFERENCES families(id),
  kind      text NOT NULL DEFAULT 'genel' CHECK (kind IN ('genel', 'uyeler', 'etkinlik')),
  linked_by uuid NOT NULL REFERENCES users(id),
  linked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_rooms_of ON family_rooms (family_id);

-- Aile Asistanı's memory per family: the level it last announced, the week it last summed up, the day it last
-- looked for an anniversary.
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS level int NOT NULL DEFAULT 0;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS week date;
ALTER TABLE family_stats ADD COLUMN IF NOT EXISTS day date;
