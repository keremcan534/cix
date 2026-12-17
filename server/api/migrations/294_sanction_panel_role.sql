-- Yaptırımda rol sırası (owners, 17 Dec 2026; sanctions.mjs STAFF_RANK): the finance panel role a sanction was given
-- with. Every panel user acts here as an admin account (panel.mjs panelActorId), so created_role can't tell a Süper
-- yönetici from an Operasyon yöneticisi; this can. NULL for the app's own accounts, room staff and the system.
ALTER TABLE user_sanctions ADD COLUMN IF NOT EXISTS created_panel_role text CHECK (char_length(created_panel_role) <= 40);

-- Sanctions panel users gave before this: the role their own panel.request row named (panel.mjs auditPanel, written
-- for each POST /api/admin/sanctions with the panel user and their role), the one nearest in time. One with no such
-- row stays NULL and counts as an Operasyon yöneticisi's (sanctions.mjs givenRank). Safe to run again.
UPDATE user_sanctions s SET created_panel_role = (
  SELECT e.detail->'panelUser'->>'role' FROM audit_events e
   WHERE e.actor = s.created_by AND e.action = 'panel.request' AND e.detail->>'path' = '/api/admin/sanctions' AND e.detail->>'status' = '200'
     AND e.created_at BETWEEN s.created_at - interval '5 minutes' AND s.created_at + interval '5 minutes'
     AND char_length(e.detail->'panelUser'->>'role') BETWEEN 1 AND 40
   ORDER BY abs(extract(epoch FROM e.created_at - s.created_at)) LIMIT 1)
 WHERE s.created_panel_role IS NULL AND s.created_by::text LIKE 'fc000000-0000-4000-800_-%';
