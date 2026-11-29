-- Aile Faz 5 (özgün ekosistem): Aile Hazinesi (union points open cosmetic chests), Birlik Anıtı (a month's five
-- stages built by what members do together, never by coins), and the collection (the family's and each member's).
-- Only additions. Numbers 170–171 are Aile's (150–159 are the rank and relationship sessions').

-- The collection's pieces (Yönetim › Aileler › Koleksiyon). art: one of the app's 3D icons or an emoji (the owners'
-- own art replaces them later); colors: the piece's two-colour gradient. scope: the family's or a member's.
-- source/requirement: where it comes from (a family level, a personal level, the week's first three, a challenge won,
-- an Anıt stage, a chest tier, staff). days: how long it lasts once given (NULL: for good). keeps: a member's piece
-- stays after they leave the family that gave it.
CREATE TABLE IF NOT EXISTS family_items (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z0-9_-]{2,32}$'),
  kind        text NOT NULL CHECK (kind IN ('badge', 'frame', 'chat_theme', 'medal', 'title', 'cover', 'room_theme', 'entry', 'emoji')),
  scope       text NOT NULL CHECK (scope IN ('family', 'member')),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 40),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 160),
  art         text NOT NULL DEFAULT 'trophy' CHECK (char_length(art) BETWEEN 1 AND 32),
  colors      text[] NOT NULL DEFAULT ARRAY['#F6BD60', '#FF5FA2'],
  source      text NOT NULL CHECK (source IN ('level', 'member_level', 'week', 'challenge', 'monument', 'chest', 'staff')),
  requirement int NOT NULL DEFAULT 0 CHECK (requirement BETWEEN 0 AND 100),
  days        int CHECK (days IS NULL OR days BETWEEN 1 AND 365),
  keeps       boolean NOT NULL DEFAULT false,
  active      boolean NOT NULL DEFAULT true,
  sort        int NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users(id)
);

-- What a family owns, and what each member owns (family_id: the family they earned it in).
CREATE TABLE IF NOT EXISTS family_owned (
  id         bigserial PRIMARY KEY,
  family_id  bigint NOT NULL REFERENCES families(id),
  item       text NOT NULL REFERENCES family_items(id),
  source_key text NOT NULL DEFAULT '',
  since      timestamptz NOT NULL DEFAULT now(),
  until      timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id),
  UNIQUE (family_id, item)
);
CREATE TABLE IF NOT EXISTS family_member_owned (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id),
  family_id  bigint NOT NULL REFERENCES families(id),
  item       text NOT NULL REFERENCES family_items(id),
  source_key text NOT NULL DEFAULT '',
  since      timestamptz NOT NULL DEFAULT now(),
  until      timestamptz,
  revoked_at timestamptz,
  UNIQUE (user_id, item)
);
-- What is worn: { kind: item } for the family (its badge, frame, chat theme) and for a member (title, medal).
ALTER TABLE families ADD COLUMN IF NOT EXISTS equipped jsonb NOT NULL DEFAULT '{}';
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS equipped jsonb NOT NULL DEFAULT '{}';

-- Aile Hazinesi: each chest opened (its union points, what it gave, who opened it).
CREATE TABLE IF NOT EXISTS family_chest_opens (
  id        bigserial PRIMARY KEY,
  family_id bigint NOT NULL REFERENCES families(id),
  tier      int NOT NULL CHECK (tier BETWEEN 1 AND 4),
  abp       int NOT NULL CHECK (abp >= 0),
  item      text REFERENCES family_items(id),
  opened_by uuid NOT NULL REFERENCES users(id),
  opened_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_chest_opens_family ON family_chest_opens (family_id, id DESC);

-- Birlik Anıtı: a month's points and the stage reached (0–5), with when each stage was reached.
CREATE TABLE IF NOT EXISTS family_monuments (
  family_id  bigint NOT NULL REFERENCES families(id),
  season     date NOT NULL,
  points     bigint NOT NULL DEFAULT 0,
  stage      int NOT NULL DEFAULT 0 CHECK (stage BETWEEN 0 AND 5),
  reached    jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, season)
);
-- The stages a member has seen celebrated (the app plays the celebration once).
CREATE TABLE IF NOT EXISTS family_monument_seen (
  user_id uuid NOT NULL REFERENCES users(id),
  season  date NOT NULL,
  stage   int NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, season, stage)
);

-- The first pieces (the spec's sources; staff add, change or switch them off in the panel).
INSERT INTO family_items (id, kind, scope, name, description, art, colors, source, requirement, days, keeps, sort) VALUES
  ('rozet-birlik', 'badge', 'family', 'Birlik Rozeti', 'Lv.2 ailelerin rozeti', 'group', ARRAY['#7C5CFF', '#FF5FA2'], 'level', 2, NULL, false, 10),
  ('cerceve-gul', 'frame', 'family', 'Gül Çerçeve', 'Lv.3 ailelerin arma çerçevesi', 'heart', ARRAY['#FF5FA2', '#D8175E'], 'level', 3, NULL, false, 20),
  ('tema-gece', 'chat_theme', 'family', 'Gece Sohbeti', 'Lv.4 ailelerin sohbet teması', 'chat', ARRAY['#1F0A2A', '#3B0D3A'], 'level', 4, NULL, false, 30),
  ('cerceve-altin', 'frame', 'family', 'Altın Çerçeve', 'Lv.6 ailelerin arma çerçevesi', 'crown', ARRAY['#F6BD60', '#E07A1F'], 'level', 6, NULL, false, 40),
  ('tema-safak', 'chat_theme', 'family', 'Şafak', 'Lv.8 ailelerin sohbet teması', 'bolt', ARRAY['#FF8A5B', '#7C5CFF'], 'level', 8, NULL, false, 50),
  ('rozet-hanedan', 'badge', 'family', 'Hanedan Rozeti', 'Similar Hanedanı ailelerin rozeti', 'crown', ARRAY['#F6BD60', '#7C5CFF'], 'level', 10, NULL, false, 60),
  ('haftanin-ailesi', 'badge', 'family', 'Haftanın Ailesi', 'Haftayı ilk üçte bitiren aileye 7 gün', 'trophy', ARRAY['#F6BD60', '#FF5FA2'], 'week', 3, 7, false, 70),
  ('mucadele-galibi', 'medal', 'family', 'Mücadele Galibi', 'Aile Mücadelesi kazanan aileye', 'swords', ARRAY['#22C55E', '#16A34A'], 'challenge', 0, NULL, false, 80),
  ('anit-temel', 'badge', 'family', 'Temel Taşı', 'Birlik Anıtı’nın ilk aşaması (30 gün)', 'tent', ARRAY['#94A3B8', '#64748B'], 'monument', 1, 30, false, 90),
  ('anit-kule', 'chat_theme', 'family', 'Işık Kulesi', 'Birlik Anıtı’nın dördüncü aşaması (30 gün)', 'bolt', ARRAY['#3DD6C6', '#2A7FFF'], 'monument', 4, 30, false, 100),
  ('anit-tamam', 'medal', 'family', 'Birlik Anıtı', 'Anıtı tamamlayan ailenin madalyası', 'trophy', ARRAY['#F6BD60', '#3DD6C6'], 'monument', 5, NULL, false, 110),
  ('sandik-bronz', 'frame', 'family', 'Bronz Çerçeve', 'Bronz sandıktan', 'gift', ARRAY['#D08A4E', '#8B5A2B'], 'chest', 1, NULL, false, 120),
  ('sandik-gumus', 'chat_theme', 'family', 'Gümüş Sohbet', 'Gümüş sandıktan', 'diamond', ARRAY['#C0C7D2', '#64748B'], 'chest', 2, NULL, false, 130),
  ('sandik-altin', 'badge', 'family', 'Altın Kalp', 'Altın sandıktan', 'heart', ARRAY['#F6BD60', '#FF5FA2'], 'chest', 3, NULL, false, 140),
  ('sandik-elmas', 'frame', 'family', 'Elmas Çerçeve', 'Elmas sandıktan', 'diamond', ARRAY['#3DD6C6', '#7C5CFF'], 'chest', 4, NULL, false, 150),
  ('unvan-sadik', 'title', 'member', 'Sadık Üye', 'Kişisel Lv.3', 'heart', ARRAY['#FF5FA2', '#7C5CFF'], 'member_level', 3, NULL, true, 200),
  ('unvan-muhafiz', 'title', 'member', 'Aile Muhafızı', 'Kişisel Lv.7', 'crown', ARRAY['#F6BD60', '#E07A1F'], 'member_level', 7, NULL, true, 210),
  ('madalya-efsane', 'medal', 'member', 'Aile Efsanesi', 'Kişisel Lv.10', 'trophy', ARRAY['#F6BD60', '#7C5CFF'], 'member_level', 10, NULL, true, 220)
ON CONFLICT (id) DO NOTHING;
