-- İlişki, Faz 1 (docs/ILISKI_SISTEMI_PLAN.md; relationships.mjs, relationship-rules.mjs): the owners' relationship is an
-- active Çift bond (bonds, kind 'cift') with its two relationship_members rows. Nothing is copied or deleted: the bond
-- keeps its id, its start (accepted_at), its gift and its points.

-- One relationship per person, held by the database: two accepts at once can't give anyone two (spec §4). The rows go
-- with the bond's end (the trigger below), whichever route ends it (end, block, a deleted account).
CREATE TABLE IF NOT EXISTS relationship_members (
  user_id  uuid PRIMARY KEY REFERENCES users(id),
  bond_id  bigint NOT NULL REFERENCES bonds(id),
  since    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS relationship_members_bond ON relationship_members (bond_id);

CREATE OR REPLACE FUNCTION relationship_members_end() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM relationship_members WHERE bond_id = NEW.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS bonds_relationship_end ON bonds;
CREATE TRIGGER bonds_relationship_end AFTER UPDATE OF status ON bonds
  FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status <> 'active') EXECUTE FUNCTION relationship_members_end();

-- A proposal's gift (relationships.mjs): NULL the kind's bond gift as before (bag-cift, Kalbim Seninle in the panel; what
-- an older app sends), 'free' the free proposal (İlk Bağ: no coins held, none paid), else the id of a Çift shelf gift
-- the panel marked as a proposal gift. Its optional note (the contact filter checked it).
ALTER TABLE bonds
  ADD COLUMN IF NOT EXISTS proposal_gift text CHECK (proposal_gift ~ '^[a-z][a-z0-9-]{0,39}$'),
  ADD COLUMN IF NOT EXISTS proposal_note text CHECK (char_length(proposal_note) <= 300),
  -- A relationship made from a bond of before (this migration): both are told once what changed.
  ADD COLUMN IF NOT EXISTS rel_intro_due boolean NOT NULL DEFAULT false;
ALTER TABLE bonds DROP CONSTRAINT IF EXISTS bonds_held_coins_check;
ALTER TABLE bonds ADD CONSTRAINT bonds_held_coins_check CHECK (held_coins > 0 OR (held_coins = 0 AND kind = 'cift' AND proposal_gift = 'free'));
-- Why a bond ended when nobody ended it, two more: 'taken' (a proposal closed because one side started a relationship
-- with someone else; its coins went back), 'upgrade' (a Kardeş/Kanka… bond closed because the two started a relationship).
ALTER TABLE bonds DROP CONSTRAINT IF EXISTS bonds_end_reason_check;
ALTER TABLE bonds ADD CONSTRAINT bonds_end_reason_check CHECK (end_reason IN ('idle', 'gone', 'refund', 'block', 'taken', 'upgrade'));

-- One bond per pair was one open (pending or active) row of any kind. Now: one active and one pending per pair, so a
-- relationship proposal can wait while the two still have a Kanka bond (it closes when they accept, owners' decision 9).
DROP INDEX IF EXISTS bonds_pair_open;
CREATE UNIQUE INDEX IF NOT EXISTS bonds_pair_active ON bonds (pair_lo, pair_hi) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS bonds_pair_pending ON bonds (pair_lo, pair_hi) WHERE status = 'pending';

-- İlişki ayarları (spec §27): each person's own choices; the stricter of the two partners' wins in public.
CREATE TABLE IF NOT EXISTS relationship_prefs (
  user_id         uuid PRIMARY KEY REFERENCES users(id),
  show_profile    boolean NOT NULL DEFAULT true,
  show_ranking    boolean NOT NULL DEFAULT true,
  show_level      boolean NOT NULL DEFAULT true,
  show_days       boolean NOT NULL DEFAULT true,
  share_memories  boolean NOT NULL DEFAULT false,
  mic_effect      boolean NOT NULL DEFAULT true,
  entry_effect    boolean NOT NULL DEFAULT true,
  notify          boolean NOT NULL DEFAULT true,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Hediyeler › "İlişki teklifinde kullanılır" (custom-gifts.mjs): NULL the app's own value (true for bag-cift only).
ALTER TABLE custom_gifts ADD COLUMN IF NOT EXISTS proposal boolean;

-- The relationships of today's Çift bonds (owners' decision 5). Everyone may have had up to 5 Çift bonds (Canlı ayarlar
-- bond_max_cift): the strongest bond first (points, then the oldest) becomes the relationship of both if neither has
-- one yet; the others stay as they are (still Çift in Bağlar, no heart). A function, so a test can run it again.
CREATE OR REPLACE FUNCTION relationship_assign() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT x.id, x.a, x.b, x.accepted_at FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
            WHERE x.kind = 'cift' AND x.status = 'active' AND ua.deleted_at IS NULL AND ub.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id)
            ORDER BY x.gift_coins / 100 + x.talk_points DESC, x.accepted_at, x.id LOOP
    IF NOT EXISTS (SELECT 1 FROM relationship_members m WHERE m.user_id IN (r.a, r.b)) THEN
      INSERT INTO relationship_members (user_id, bond_id, since) VALUES (r.a, r.id, coalesce(r.accepted_at, now())), (r.b, r.id, coalesce(r.accepted_at, now()));
      UPDATE bonds SET rel_intro_due = true WHERE id = r.id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- The nightly drop is over for Çift (spec §7: a level never drops for being quiet): what it took comes back, and the
-- level an older app reads is worked out again with the steps 099 used (Canlı ayarlar may have others; the next write
-- of the bond sets its own). Nobody is told of this level change (level_said follows).
UPDATE bonds SET points_lost = 0,
       level = (SELECT count(*)::int FROM unnest(ARRAY[0, 10, 30, 60, 100, 200, 400, 700, 1200, 2000, 3000, 4500, 6500, 9000, 12000, 16000, 21000, 27000, 35000, 45000]::bigint[]) t
                 WHERE t <= gift_coins / 100 + talk_points)
 WHERE kind = 'cift' AND status = 'active' AND points_lost > 0;
UPDATE bonds SET level_said = level WHERE kind = 'cift' AND status = 'active';
SELECT relationship_assign();
