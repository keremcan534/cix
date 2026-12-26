-- Şikâyet edilen satırlar (owners, 25 Dec 2026: "kişi satırı seçsin … bomboş kayıt bir işe yaramıyor"; social.mjs POST
-- /api/report, admin.mjs GET /api/admin/reports): the reporter picks which room lines and direct messages the report
-- is about. picked: chosen by the reporter (the rest only went along with it).
ALTER TABLE report_room_lines ADD COLUMN IF NOT EXISTS picked boolean NOT NULL DEFAULT false;
ALTER TABLE report_chats ADD COLUMN IF NOT EXISTS picked boolean NOT NULL DEFAULT false;

-- Who wrote a copied message (messages.source): 'auto_streamer' and 'auto_opener' are the system's own, sent in the
-- person's name (auto-chat.mjs), and say nothing about them. The copies made so far learn it from their message; one
-- whose message is gone stays null (unknown).
ALTER TABLE report_chats ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE report_messages ADD COLUMN IF NOT EXISTS source text;
UPDATE report_chats x SET source = m.source FROM messages m WHERE m.id = x.message_id AND x.source IS NULL;
UPDATE report_messages x SET source = m.source FROM messages m WHERE m.id = x.message_id AND x.source IS NULL;
