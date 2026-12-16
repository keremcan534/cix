-- VIP / Rütbe rights that worked on their own become choices (owners, 16 Dec 2026), each on at first so nothing changes
-- until the person turns it off (older apps have no switch and keep today's behaviour):
--   silent_visit  "Sessiz ziyaret": with the right, a profile I open keeps no visit and tells nobody.
--   vip_icon      the VIP level's icon on my photo's corner (others' apps draw it from my VIP level).
--   vip_frame     the VIP level's colored ring around my photo (an item frame I wear is my own choice in Çantam).
--   discover_boost  "Ana Sayfa'da öne çıkma" (Yankı): my Yankı level lifts me among the people online in Keşfet.
ALTER TABLE privacy_settings
  ADD COLUMN IF NOT EXISTS silent_visit boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS vip_icon boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS vip_frame boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS discover_boost boolean NOT NULL DEFAULT true;
