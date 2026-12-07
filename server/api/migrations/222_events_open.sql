-- Etkinlik Merkezi (events.mjs): the events still open (approved and not ended), by room and start. An ended event
-- keeps its 'approved' status, so events_list (status, starts_at) holds every event ever approved, and the reads that
-- only want the open ones walked them all: the sweep's starts and strikes every 30 s, the reminders' list of open
-- events, and the in-room banner of every GET /api/room (roomEventBrief).
-- Measured on 200,000 past events (Dec 2026): each of the sweep's two reads from about 60 ms to under 1 ms, the
-- reminders' from about 150 ms to under 1 ms, a banner over 3,000 past events of its room from 0.8 ms to 0.05 ms.
CREATE INDEX IF NOT EXISTS events_open ON events (room_id, starts_at) WHERE status = 'approved' AND ended_at IS NULL;
