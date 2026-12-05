-- Aile gücü (the gift coins members sent since they joined) without summing everyone's whole gift history: the
-- minute's count did that for every family every minute, and each family screen (and each join, under the family's
-- lock) for its own members. Dec 2026 audit, 4M gift rows: 4 s of one core every minute, 1 s to open a family of heavy
-- gifters, growing with every gift (gift_events is never pruned).
--
-- Each member's gifts from joined_at up to power_settled_to are kept here; only the ones after it are summed when
-- read (a week and a day at most). The minute's count (family-admin.mjs, families.mjs settlePower) moves every member
-- forward once a week, a day after the week ended, so no gift still being written can fall behind it. NULL: nothing
-- stored yet, every gift since joined_at is summed. Leaving deletes the row, so joining again starts from nothing, as
-- before. Only additions: the first count after the deploy stores today's members once, in small batches.
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS power_settled bigint NOT NULL DEFAULT 0;
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS power_settled_to timestamptz;
