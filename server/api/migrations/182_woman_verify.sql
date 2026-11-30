-- Kadın yüz doğrulaması (owners, 30 Nov 2026; woman-rule.mjs, verify.mjs, docs/YUZ_DOGRULAMA.md): from Canlı ayarlar ›
-- woman_verify_from a "Kadın" account counts as a woman only after its face check passed.

-- When the account's face check showed a woman (or staff approved it as one). Kept when the photo changes; cleared when
-- consent is withdrawn, staff reset the face check, or the account is erased.
ALTER TABLE users ADD COLUMN IF NOT EXISTS woman_verified_at timestamptz;
-- A face check of the account is open or with staff: until it is decided she keeps counting as a woman.
ALTER TABLE users ADD COLUMN IF NOT EXISTS woman_check_open boolean NOT NULL DEFAULT false;
-- Staff refused the account as a woman: its later face checks always go to staff, never pass on the AI alone.
ALTER TABLE users ADD COLUMN IF NOT EXISTS woman_staff_only boolean NOT NULL DEFAULT false;

-- What the gender estimate said on a face check ('female', 'male', 'none': no face or no answer); null: not asked.
ALTER TABLE identity_checks ADD COLUMN IF NOT EXISTS gender_estimate text CHECK (gender_estimate IN ('female', 'male', 'none'));
-- The account whose earlier check has the same face (Didit's duplicated session), for staff.
ALTER TABLE identity_checks ADD COLUMN IF NOT EXISTS dup_user_id uuid REFERENCES users (id) ON DELETE SET NULL;

-- Women whose ID check (document sex F) was approved already count as verified.
UPDATE users u SET woman_verified_at = i.decided_at
  FROM (SELECT DISTINCT ON (user_id) user_id, coalesce(decided_at, created_at) AS decided_at FROM identity_checks
         WHERE kind = 'id' AND status = 'approved' AND doc_sex = 'F' ORDER BY user_id, id DESC) i
 WHERE u.id = i.user_id AND u.gender = 'Kadın' AND u.woman_verified_at IS NULL;
-- Accounts with a face check open or in review now.
UPDATE users u SET woman_check_open = true
 WHERE EXISTS (SELECT 1 FROM identity_checks i WHERE i.user_id = u.id AND i.kind = 'face' AND i.status IN ('pending', 'review'));
