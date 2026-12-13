-- Ajans rol hediyeleri (role-gifts.mjs, docs/CANTA.md): items the staff tie to an agency role in the finance panel
-- (Seviye ve görev ödülleri › Ajans rolleri). Everyone holding the role has them in Çantam for good, free (entitlements
-- source 'role'); whoever loses the role, or the rule taken off, has them taken back ('rol bitti'), unless another role
-- of theirs gives the same item. Roles: an approved or suspended agency's owner; its team (staff_assignments with an
-- agency); its assistants (agency_assistants).
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('buy', 'bridge', 'migrate', 'admin', 'event', 'task', 'level', 'rocket', 'role'));
-- 212's list with the role's end added.
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_revoked_why_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_revoked_why_check CHECK (revoked_why IN ('iade', 'hesap silindi', 'destek', 'kaldırıldı', 'rol bitti'));

CREATE TABLE role_gifts (
  id         bigserial PRIMARY KEY,
  role       text NOT NULL CHECK (role IN ('agency_owner', 'agency_staff', 'agency_assistant')),
  sku        text NOT NULL CHECK (sku ~ '^[a-z0-9-]{2,40}$'),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX role_gifts_one ON role_gifts (role, sku) WHERE deleted_at IS NULL;

-- Whose bag is to be squared with their roles (role-gifts.mjs sweep, every few seconds). The triggers below fill it on
-- every change of a role, whatever the code path; the panel's add and delete fill it with the role's holders.
CREATE TABLE role_gift_queue (
  user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION role_gift_enqueue(uid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO role_gift_queue (user_id) SELECT uid WHERE uid IS NOT NULL
  ON CONFLICT (user_id) DO UPDATE SET queued_at = now();
$$;

-- An agency made, approved, suspended, closed or handed to another owner: its owner (old and new), team and assistants.
CREATE FUNCTION role_gift_agency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM role_gift_enqueue(NEW.owner_id);
  IF TG_OP = 'UPDATE' AND OLD.owner_id IS DISTINCT FROM NEW.owner_id THEN PERFORM role_gift_enqueue(OLD.owner_id); END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM role_gift_enqueue(s.user_id) FROM staff_assignments s WHERE s.agency_id = NEW.id AND s.revoked_at IS NULL;
    PERFORM role_gift_enqueue(a.user_id) FROM agency_assistants a WHERE a.agency_id = NEW.id AND a.ended_at IS NULL AND a.accepted_at IS NOT NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER role_gift_agency AFTER INSERT OR UPDATE OF owner_id, status ON agencies
  FOR EACH ROW EXECUTE FUNCTION role_gift_agency();

CREATE FUNCTION role_gift_staff() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.agency_id IS NOT NULL THEN PERFORM role_gift_enqueue(NEW.user_id); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER role_gift_staff AFTER INSERT OR UPDATE OF revoked_at, agency_id ON staff_assignments
  FOR EACH ROW EXECUTE FUNCTION role_gift_staff();

CREATE FUNCTION role_gift_assistant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM role_gift_enqueue(NEW.user_id);
  RETURN NULL;
END $$;
CREATE TRIGGER role_gift_assistant AFTER INSERT OR UPDATE OF ended_at, accepted_at ON agency_assistants
  FOR EACH ROW EXECUTE FUNCTION role_gift_assistant();

-- The owners' first rules (13 Dec 2026): their two agency-owner frames and the assistant frame, made in Yönetim › Mağaza
-- off the shelf and free (AjansSahibi1, AjansSahibi2; Asistan for the team and the assistants). Only where those items
-- are there as such (the live server); from here on the panel keeps the list.
INSERT INTO role_gifts (role, sku)
SELECT r.role, s.id FROM (VALUES ('agency_owner', 'sf208'), ('agency_owner', 'sf209'), ('agency_staff', 'sf205'), ('agency_assistant', 'sf205')) AS r(role, sku)
  JOIN shop_items s ON s.id = r.sku AND s.kind = 'frame' AND NOT s.builtin AND s.deleted_at IS NULL
 WHERE (s.id, s.name) IN (('sf208', 'AjansSahibi1'), ('sf209', 'AjansSahibi2'), ('sf205', 'Asistan'));

-- Everyone in a role now: the sweep gives them their items once the API is up.
INSERT INTO role_gift_queue (user_id)
SELECT owner_id FROM agencies WHERE status IN ('approved', 'suspended') AND owner_id IS NOT NULL
UNION SELECT user_id FROM staff_assignments WHERE agency_id IS NOT NULL AND revoked_at IS NULL
UNION SELECT user_id FROM agency_assistants WHERE ended_at IS NULL AND accepted_at IS NOT NULL
ON CONFLICT DO NOTHING;
