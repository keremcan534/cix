-- Görüntülü mikrofonlar "Yakında" (owners, 11 Dec 2026): Canlı ayarlar › Odalar room_video_on starts at 0, so the rooms
-- on a Video layout (`video-…`, camera seats) go back to the classic mic grid; nobody can pick one again until the
-- switch is on (rooms.mjs), and no camera is granted meanwhile (sanctions.mjs roomRights).
UPDATE rooms SET layout_id = NULL WHERE layout_id LIKE 'video-%';
