-- Hediye kategorileri and the app's own shop items edited in full (owners, 25 Dec 2026: "şuraya kategori
-- oluşturabilelim, uygulama da görünsün görünmesin seçebilelim, eşyaları kategoriler arasında taşıyabilelim … uygulamanın
-- ürünlerinde … normalde nasıl eşya yapabiliyorsak her şeyini düzenleyelim").

-- 1. The gift sheet's categories (custom-gifts.mjs). The six the app came with (builtin: name NULL is the app's own
-- name, in the phone's language) and the team's (k1, k2 …). `cat` on a gift stays its rules' home (VIP, Rütbe, bond,
-- İlişki) and the shelf an older app shows it on; category_id says which of the team's categories it stands in (NULL:
-- its own cat's). rev is custom_gifts' own, so the catalog's version grows with a category's change too.
CREATE SEQUENCE gift_category_ids;
CREATE TABLE gift_categories (
  id         text PRIMARY KEY CHECK (id ~ '^(hot|couple|family|gameplay|privilege|rank|k[0-9]{1,9})$'),
  builtin    boolean NOT NULL DEFAULT false,
  name       text CHECK (char_length(name) BETWEEN 2 AND 20),
  sort       integer NOT NULL,
  visible    boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  rev        bigint NOT NULL DEFAULT nextval('custom_gift_rev'),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gift_categories_builtin_check CHECK (builtin = (id !~ '^k') AND (NOT builtin OR deleted_at IS NULL) AND (builtin OR name IS NOT NULL)),
  -- The gift sheet opens on Popüler.
  CONSTRAINT gift_categories_hot_check CHECK (id <> 'hot' OR visible)
);
CREATE UNIQUE INDEX gift_categories_name ON gift_categories (lower(name)) WHERE deleted_at IS NULL AND name IS NOT NULL;
-- rev 0: as the app has them, so nothing changed yet and the catalog's version stays where it was.
INSERT INTO gift_categories (id, builtin, sort, rev) VALUES ('hot', true, 0, 0), ('couple', true, 1, 0), ('family', true, 2, 0), ('gameplay', true, 3, 0), ('privilege', true, 4, 0), ('rank', true, 5, 0);
ALTER TABLE custom_gifts ADD COLUMN category_id text REFERENCES gift_categories(id);
CREATE INDEX custom_gifts_category ON custom_gifts (category_id) WHERE category_id IS NOT NULL;

-- 2. The app's own shop items (builtin) take a picture, video, plate, look and icon too; NULL stays "as in the app".
-- 076's unnamed check forbade them: found by what it says, its generated name isn't relied on.
DO $$
DECLARE n text;
BEGIN
  FOR n IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'shop_items'::regclass AND contype = 'c' AND conname ~ '^shop_items_check[0-9]*$'
              AND pg_get_constraintdef(oid) LIKE '%NOT builtin%' AND pg_get_constraintdef(oid) LIKE '%job_status IS NULL%'
  LOOP
    EXECUTE format('ALTER TABLE shop_items DROP CONSTRAINT %I', n);
  END LOOP;
END $$;
ALTER TABLE shop_items DROP CONSTRAINT shop_items_look_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_look_check
  CHECK (CASE WHEN builtin THEN look IS NULL OR kind IN ('bubble', 'wave', 'seat') ELSE (kind IN ('bubble', 'wave', 'seat')) = (look IS NOT NULL) END);
ALTER TABLE shop_items DROP CONSTRAINT shop_items_icon_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_icon_check CHECK (icon_url IS NULL OR kind IN ('entry', 'specialId'));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_motion_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_motion_check CHECK (motion_url IS NULL OR (kind = 'frame' AND art_url IS NOT NULL));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_hole_at_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_hole_at_check CHECK ((hole_x IS NULL) = (hole_y IS NULL) AND (hole_x IS NULL OR kind = 'frame'));
ALTER TABLE shop_items DROP CONSTRAINT shop_items_art_box_check;
ALTER TABLE shop_items ADD CONSTRAINT shop_items_art_box_check CHECK (
  (art_box_l IS NULL) = (art_box_t IS NULL) AND (art_box_l IS NULL) = (art_box_r IS NULL) AND (art_box_l IS NULL) = (art_box_b IS NULL)
  AND (art_box_of IS NULL OR kind = 'frame')
  AND (art_box_l IS NULL OR (art_box_of IS NOT NULL AND art_box_l >= 0 AND art_box_l < art_box_r AND art_box_r <= 1 AND art_box_t >= 0 AND art_box_t < art_box_b AND art_box_b <= 1))
);
-- What only an entry effect, a frame, a bubble or a wave may have, whoever's it is (for every save from now on).
ALTER TABLE shop_items ADD CONSTRAINT shop_items_parts_check CHECK (
  ((video_url IS NULL AND job_status IS NULL AND plate IS NULL) OR kind = 'entry')
  AND (art_url IS NULL OR kind IN ('frame', 'bubble', 'wave'))
  AND (art_url IS NULL OR kind <> 'frame' OR hole IS NOT NULL)
) NOT VALID;
