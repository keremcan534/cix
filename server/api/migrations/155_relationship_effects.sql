-- İlişki, Faz 5 (docs/ILISKI_SISTEMI_PLAN.md): Bizim Hikâyemiz's chapter cards, and İlişki Hediyeleri.
--
-- A chapter of Bizim Hikâyemiz is a card in Anılarımız (kind 'story', once per chapter: its ref 'sys:story:N').
-- A gift staff mark as an İlişki Hediyesi can carry a Kalp Seviyesi it needs and go only to the sender's partner
-- (custom_gifts; the app's own gifts are rows there too once staff edit them).

ALTER TABLE relationship_memories DROP CONSTRAINT IF EXISTS relationship_memories_kind_check;
ALTER TABLE relationship_memories
  ADD CONSTRAINT relationship_memories_kind_check CHECK (kind IN ('text', 'start', 'level', 'anniversary', 'award', 'story'));

-- İlişki Hediyesi (spec §23): the Kalp Seviyesi a gift needs, sent only to the partner; null: none (an app's gift: as
-- in the app, which has none).
ALTER TABLE custom_gifts ADD COLUMN IF NOT EXISTS rel_level smallint CHECK (rel_level BETWEEN 0 AND 10);
