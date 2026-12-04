-- Staff may end a bond from the panel (bond-admin.mjs, Bağlar › kayıtlar): end_reason 'staff', nobody's (ended_by null).
-- Both people are told in SimilarClub Sistem, and it leaves no wait before a new bond (neither of them chose the end).
ALTER TABLE bonds DROP CONSTRAINT IF EXISTS bonds_end_reason_check;
ALTER TABLE bonds ADD CONSTRAINT bonds_end_reason_check CHECK (end_reason IN ('idle', 'gone', 'refund', 'block', 'taken', 'upgrade', 'staff'));
