-- Yüz doğrulaması Android sorunu (17 Dec 2026): which phone, app version and browser opened each check, so a check
-- that never started can be told apart by platform without guessing. Set by POST /api/verify/start from the app's
-- `client` (an older app sends none: NULL). Not personal: "android 1.2.5 com.android.chrome".
ALTER TABLE identity_checks ADD COLUMN IF NOT EXISTS client text CHECK (char_length(client) <= 80);
