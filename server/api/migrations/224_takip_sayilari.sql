-- Social reads of a popular profile (audit, Dec 2026).
--
-- 1. GET /api/user reads the one-way Takipçi and Takip as the totals less the friends (social.mjs), instead of visiting
--    every follower and its account on each open. That holds while no follow row is left with an erased account:
--    eraseAccount deletes them, and from now on a follow racing an erasure waits for it and is refused (social.mjs
--    POST /api/follow, eraseAccount's row lock). Rows such a race may have left before go here; they were personal
--    data the erasure meant to delete anyway. Safe to run again.
DELETE FROM follows WHERE follower IN (SELECT id FROM users WHERE deleted_at IS NOT NULL);
DELETE FROM follows WHERE followee IN (SELECT id FROM users WHERE deleted_at IS NOT NULL);

-- 2. POST /api/report counts a reporter's reports of the last 24 hours (at most 30 new ones a day).
CREATE INDEX IF NOT EXISTS reports_reporter ON reports (reporter, created_at);
