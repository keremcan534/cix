-- 296_report_evidence: the screenshots stay in the storage (report/…); the reports read as before.
DROP TABLE IF EXISTS report_chats;
DROP TABLE IF EXISTS report_room_lines;
DROP TABLE IF EXISTS report_photos;
ALTER TABLE reports DROP COLUMN IF EXISTS room_id;
