-- A timed account ban closed its owner's room for good (closed_at), so the room was lost when the ban ended. Now it only
-- rests (sanctions.mjs takeEffect; owners, 1 Jan 2027). The rooms lost that way come back resting: their owner, or an
-- admin, opens them again with everything in them. A room counts as closed by the ban when it closed within a minute of
-- the ban's start (the ban ends the owner's sessions, so they can't have closed it themselves then). Left closed: the
-- room of a deleted account or of one banned for good now, and of an owner who has opened another room since (one open
-- room per owner).
UPDATE rooms r SET closed_at = NULL, paused_at = now(), no_staff_since = NULL, empty_since = NULL
 WHERE r.closed_at IS NOT NULL
   AND EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = r.owner AND s.sanction_type = 'account_ban' AND NOT s.is_permanent
                  AND r.closed_at >= s.start_at AND r.closed_at < s.start_at + interval '1 minute')
   AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = r.owner AND s.sanction_type = 'account_ban' AND s.is_permanent AND s.status = 'active')
   AND NOT EXISTS (SELECT 1 FROM rooms x WHERE x.owner = r.owner AND x.id <> r.id AND (x.closed_at IS NULL OR x.created_at >= r.closed_at))
   AND EXISTS (SELECT 1 FROM users u WHERE u.id = r.owner AND u.deleted_at IS NULL);
