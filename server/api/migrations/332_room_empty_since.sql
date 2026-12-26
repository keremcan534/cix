-- Boş oda (room-autoclose.mjs; owners, 26 Dec 2026: "odadan son katılımcı çıktığında odanın kapanabilmesi için bir
-- zaman"): since when nobody is in the room's voice room (null: someone in it, not known, resting, or the rule is off).
-- After Canlı ayarlar › room_empty_minutes the room rests (paused_at), as one without its staff does.
ALTER TABLE rooms ADD COLUMN empty_since timestamptz;
