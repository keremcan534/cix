-- Telefondaki şarkının geçici kopyası (music.mjs; owners, 26 Dec 2026: "kendi telefonunda zaten olan şarkıyı alıp yüklüyoruz …
-- bize yer maliyeti çıkartmadan hallet"): the person's list is shortcuts on their own phone. A song's file comes to the
-- storage only when its turn in a room comes near, and leaves it, with its row here, soon after nobody needs it.
--  * passing_at: null for a track kept in a library (older apps, Dans Pisti); else when a room last needed this copy;
--  * arrived: false until the phone has sent the file of a passing copy (checked before it goes on a room's list).
ALTER TABLE music_tracks ADD COLUMN passing_at timestamptz;
ALTER TABLE music_tracks ADD COLUMN arrived boolean NOT NULL DEFAULT true;
CREATE INDEX music_tracks_passing ON music_tracks (passing_at) WHERE passing_at IS NOT NULL;
