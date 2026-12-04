-- A room's Moderasyon geçmişi (room-modlog.mjs, GET /api/room/modlog): the room's lines of the moderation log, newest
-- first, a page at a time. Every room action writes its room into detail.room; without this index a busy room's page
-- would read the whole log.
CREATE INDEX sanction_audit_room ON sanction_audit_logs ((detail->>'room'), id DESC) WHERE (detail->>'room') IS NOT NULL;
