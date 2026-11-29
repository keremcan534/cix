-- Rütbe Hediyeleri (the owners' Rütbe şartnamesi §15; custom-gifts.mjs, rank-privileges.mjs): an admin's own gift on
-- the Rütbe shelf, sent only by a Rütbe of its tier (`min_rank`, 1–5) and above, still for its coins (the Rütbe makes no
-- gift free; the receiver needs no Rütbe). The app's own gifts never go there. Older apps don't know the shelf and
-- leave such a gift out of their panel. Going back: move the gifts off the shelf, then drop the column and the checks.
ALTER TABLE custom_gifts ADD COLUMN min_rank smallint NOT NULL DEFAULT 0 CHECK (min_rank BETWEEN 0 AND 5);
ALTER TABLE custom_gifts DROP CONSTRAINT custom_gifts_cat_check;
ALTER TABLE custom_gifts ADD CONSTRAINT custom_gifts_cat_check CHECK (cat IN ('hot', 'couple', 'family', 'gameplay', 'privilege', 'rank'));
-- Only an admin's gift is on the Rütbe shelf, and a gift there always has its tier.
ALTER TABLE custom_gifts ADD CONSTRAINT custom_gifts_rank_shelf CHECK (cat IS DISTINCT FROM 'rank' OR (NOT builtin AND min_rank BETWEEN 1 AND 5));
ALTER TABLE custom_gifts ADD CONSTRAINT custom_gifts_rank_only_there CHECK (min_rank = 0 OR cat = 'rank');
