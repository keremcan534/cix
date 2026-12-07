-- A Sahne room's speakers always ask first (rooms.mjs: POST /api/rooms/update keeps its mic queue on), but POST
-- /api/rooms opened one with the queue off, so its listeners took mics without asking until a setting changed. Open
-- ones get it now: the server sends a listener's next mic tap to the queue at once, and the room's phones see it with
-- the room's next LiveKit metadata write (someone joining: rooms.mjs refreshRoomMetaSoon).
UPDATE rooms SET mic_queue = true WHERE room_type = 'stage' AND NOT mic_queue AND closed_at IS NULL;
