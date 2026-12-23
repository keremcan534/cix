-- Doğrulamasız yayıncının kazancı (owners, 24 Dec 2026; earning-rule.mjs, docs/YAYINCI_KURALLARI.md): from Canlı ayarlar ›
-- woman_earn_from an unverified "Kadın" account's gifts and paid messages are not written: no diamonds, no agency
-- commission, never given back later. What was not written is kept here, one row an earning, for her own screen, the
-- agency's and the panel's lists and the money checks (money-check.mjs: an earning has either its diamond row or a row here).
CREATE TABLE IF NOT EXISTS unpaid_earnings (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id),
  payer      uuid REFERENCES users (id),
  amount     bigint NOT NULL CHECK (amount > 0),
  -- The ref its diamond row would have had, without "-in".
  ref        text NOT NULL,
  -- The agency income's source_ref (income_events) it would have been: recordIncome and the missing income job skip it.
  income_ref text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ref)
);
CREATE INDEX IF NOT EXISTS unpaid_earnings_user ON unpaid_earnings (user_id, created_at);
DROP TRIGGER IF EXISTS unpaid_earnings_append_only ON unpaid_earnings;
CREATE TRIGGER unpaid_earnings_append_only BEFORE UPDATE OR DELETE ON unpaid_earnings FOR EACH ROW EXECUTE FUNCTION append_only();
DROP TRIGGER IF EXISTS unpaid_earnings_no_truncate ON unpaid_earnings;
CREATE TRIGGER unpaid_earnings_no_truncate BEFORE TRUNCATE ON unpaid_earnings FOR EACH STATEMENT EXECUTE FUNCTION append_only();

-- The account's gender when staff decided its check. A staff approval made a man's account a verified woman as well
-- (verify.mjs syncWoman took any approval by staff); now only one given to a "Kadın" account does.
ALTER TABLE identity_checks ADD COLUMN IF NOT EXISTS decided_gender text CHECK (decided_gender IN ('Kadın', 'Erkek'));
UPDATE identity_checks i
   SET decided_gender = coalesce((SELECT CASE WHEN a.detail->'before'->>'gender' IN ('Kadın', 'Erkek') THEN a.detail->'before'->>'gender' END
                                    FROM audit_events a WHERE a.target = i.user_id AND a.action = 'verify.decide' AND a.detail->>'check' = i.id::text
                                   ORDER BY a.id DESC LIMIT 1), u.gender)
  FROM users u
 WHERE u.id = i.user_id AND i.kind = 'face' AND i.decided_by IS NOT NULL AND i.decided_gender IS NULL AND u.gender IN ('Kadın', 'Erkek');
-- The men it marked: no check of theirs showed a woman.
UPDATE users u SET woman_verified_at = NULL
 WHERE u.gender = 'Erkek' AND u.woman_verified_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM crew_accounts ca WHERE ca.user_id = u.id)
   AND NOT EXISTS (SELECT 1 FROM identity_checks i WHERE i.user_id = u.id AND i.status = 'approved' AND NOT 'withdrawn' = ANY(i.reasons)
                      AND ((i.kind = 'face' AND (i.gender_estimate = 'female' OR i.decided_gender = 'Kadın')) OR (i.kind = 'id' AND i.doc_sex = 'F')));
