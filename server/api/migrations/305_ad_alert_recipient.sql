-- Reklam uyarıları › Kime (owners, 20 Dec 2026: "kime yazdıklarını da görelim"; ad-reports.mjs): whom the direct message
-- was written to. NULL for a room line (room_id says where) and for an old warning whose message is gone.
ALTER TABLE ad_alerts ADD COLUMN IF NOT EXISTS recipient uuid REFERENCES users(id);
-- A reported direct message: only the one it was sent to can report it.
UPDATE ad_alerts SET recipient = reporter WHERE place = 'dm' AND recipient IS NULL AND reporter IS NOT NULL;
-- An invitation made its warning right after the message was stored: the sender's last message with that text before it.
UPDATE ad_alerts a SET recipient = (
    SELECT m.recipient FROM messages m
     WHERE m.sender = a.sender AND left(m.body, 500) = a.body
       AND m.created_at BETWEEN a.created_at - interval '5 minutes' AND a.created_at + interval '1 second'
     ORDER BY m.id DESC LIMIT 1)
 WHERE a.place = 'dm' AND a.hit_source = 'invite' AND a.recipient IS NULL;
