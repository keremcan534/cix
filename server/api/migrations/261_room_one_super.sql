-- One Süper Yönetici per room (owners, 15 Dec 2026: "1 ajans sahibi 1 süper yönetici her zaman toplam yönetici
-- sayısının içinde olmalı"; room-rules.mjs SUPER_CAP, POST /api/rooms/admin refuses a second from now on). A room that
-- has more keeps the one made Süper Yönetici first; the others stay as Yönetici (nobody loses the room, only the
-- rank). "First" is when their current rank began: the last room_admin_add / room_admin_rank that made them super
-- (sanction_audit_logs, as the route writes it); a live account before a deleted one, one without a record last.
-- Admins beyond the new totals are not removed: the room takes no new one until it is under its level's number.
-- Each changed row gets its own audit line (action room_admin_demote_cap, actor_role system), as a hand change would.
-- Going back: nothing to undo; the old ranks are in those lines (detail.super_before).

WITH supers AS (
  SELECT a.room_id, a.user_id,
         (u.deleted_at IS NOT NULL) AS gone,
         (SELECT max(l.id) FROM sanction_audit_logs l
           WHERE l.target_user = a.user_id AND l.detail->>'room' = a.room_id::text
             AND l.action IN ('room_admin_add', 'room_admin_rank') AND l.detail->>'super' = 'true') AS since
    FROM room_admins a JOIN users u ON u.id = a.user_id
   WHERE a.super
),
ranked AS (
  SELECT room_id, user_id,
         row_number() OVER (PARTITION BY room_id ORDER BY gone, since NULLS LAST, user_id) AS n
    FROM supers
),
demoted AS (
  UPDATE room_admins a SET super = false
    FROM ranked r
   WHERE a.room_id = r.room_id AND a.user_id = r.user_id AND r.n > 1
  RETURNING a.room_id, a.user_id
)
INSERT INTO sanction_audit_logs (actor, actor_role, action, target_user, detail)
SELECT NULL, 'system', 'room_admin_demote_cap', d.user_id,
       jsonb_build_object('room', d.room_id, 'super', false, 'super_before', true, 'reason', 'Odada tek Süper Yönetici kuralı (15 Aralık 2026)')
  FROM demoted d;
