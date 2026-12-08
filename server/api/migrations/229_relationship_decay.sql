-- İlişki puanı düşüşü (owners' table of 6 Dec 2026; relationship-decay.mjs, docs/ILISKI_PUAN_KURALLARI.md).
--
-- Each Türkiye midnight a relationship loses points for each of yesterday's goals the couple didn't reach (Canlı
-- ayarlar › İlişki "kayıp"); the level follows the points down, and points that reach 0 end it (end_reason 'zero').
-- rel_idle_end_days days with nothing done end it too (end_reason 'idle', as a quiet bond: no cooldown).
-- rel_decayed: the last day whose goals were worked out (a night is worked out once).
-- relationship_days.xp_call: the couple's one-on-one calls (one-on-one.mjs), a new source of points.

ALTER TABLE bonds ADD COLUMN IF NOT EXISTS rel_decayed date;
ALTER TABLE bonds ADD COLUMN IF NOT EXISTS rel_idle_warned date;
-- rel_from: the day the rule came to a relationship of before (its days before it are never worked out).
ALTER TABLE bonds ADD COLUMN IF NOT EXISTS rel_from date;
ALTER TABLE bonds DROP CONSTRAINT IF EXISTS bonds_end_reason_check;
ALTER TABLE bonds ADD CONSTRAINT bonds_end_reason_check CHECK (end_reason IN ('idle', 'gone', 'refund', 'block', 'taken', 'upgrade', 'staff', 'zero'));

ALTER TABLE relationship_days ADD COLUMN IF NOT EXISTS xp_call integer NOT NULL DEFAULT 0;

-- Relationships of before start counting tomorrow: the day of the update is never worked out for them.
UPDATE bonds SET rel_from = (now() AT TIME ZONE 'Europe/Istanbul')::date
 WHERE kind = 'cift' AND status = 'active' AND rel_from IS NULL;
