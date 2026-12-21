-- Undo of 312_family_rank_points.sql: the week's family points go; the list orders by coins again.
DROP INDEX IF EXISTS family_stats_points;
ALTER TABLE family_stats DROP COLUMN IF EXISTS points;
