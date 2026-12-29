-- Etkinliği anında paylaş (owners, 29 Dec 2026): the room event an Anlar post carries (moments.mjs). NULL: an ordinary
-- post. The post keeps only the writer's note; the event is read as it is now.
ALTER TABLE moments ADD COLUMN IF NOT EXISTS event_id bigint REFERENCES events(id);
-- One standing post per event and person: a second tap, or a second phone, can't post it twice.
CREATE UNIQUE INDEX IF NOT EXISTS moments_one_event ON moments (author, event_id) WHERE event_id IS NOT NULL AND deleted_at IS NULL;
