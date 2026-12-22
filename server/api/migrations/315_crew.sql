-- Ekip cihazı ve Ekip test hesabı (crew.mjs, docs/EKIP_TEST.md; owners, 22 Dec 2026: "yöneticiler olarak bir cihazda bir
-- hesaptan muaf olmamız gereken durumlar yaşıyoruz … yayıncı hesaplarında yaptığımız değişikliklerin nasıl olduğunu
-- görmekte zorlanıyoruz").
--
-- crew_devices: the phones of the team, by the server's own device record (device_registry; the phone sends no claim).
-- On an open one up to 5 live accounts may be opened (auth.mjs refuseSecondAccount); everything else (bans, the emulator
-- check, one phone per session) is as for anyone. A row is one stretch: given, then taken back.
CREATE TABLE crew_devices (
  id        bigserial PRIMARY KEY,
  device_id bigint NOT NULL REFERENCES device_registry(id),
  note      text NOT NULL CHECK (char_length(note) BETWEEN 3 AND 300),
  given_by  uuid NOT NULL REFERENCES users(id),
  given_at  timestamptz NOT NULL DEFAULT now(),
  ended_by  uuid REFERENCES users(id),
  end_note  text CHECK (end_note IS NULL OR char_length(end_note) BETWEEN 3 AND 300),
  ended_at  timestamptz,
  CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX crew_devices_open ON crew_devices (device_id) WHERE ended_at IS NULL;

-- crew_accounts: the team's test accounts and the role each one tries. The row is never deleted: ended_at only ends the
-- role. What the wall below does lasts as long as the row, so coins and diamonds made while testing never become
-- anyone's money, and the gifts of the test period never come back into a ranking. saved: the account's own values the
-- role changed (gender, verification, VIP), put back when it ends.
CREATE TABLE crew_accounts (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  role       text NOT NULL CHECK (role IN ('member', 'host', 'agency', 'vip')),
  note       text NOT NULL CHECK (char_length(note) BETWEEN 3 AND 300),
  made_by    uuid NOT NULL REFERENCES users(id),
  made_at    timestamptz NOT NULL DEFAULT now(),
  role_at    timestamptz NOT NULL DEFAULT now(),
  ended_by   uuid REFERENCES users(id),
  ended_at   timestamptz,
  saved      jsonb NOT NULL DEFAULT '{}'
);

CREATE FUNCTION crew_accounts_keep() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'crew_accounts rows are kept';
END $$;
CREATE TRIGGER crew_accounts_no_delete BEFORE DELETE ON crew_accounts FOR EACH ROW EXECUTE FUNCTION crew_accounts_keep();

-- The wall: whatever route, job or later feature writes the row, nothing of value passes between a test account and
-- anyone else, and a test account's diamonds never leave the app. index.mjs answers the two codes with a sentence.
--   CW001  one of the two people is a test account and the other is not
--   CW002  money out (or real money in) for a test account
-- AFTER INSERT and named after the foreign keys' own triggers (they run in name order), so the people's rows are
-- already share-locked when it looks: crew.mjs locks the account's row FOR UPDATE to make it a test account, so of the
-- two one always sees the other.
CREATE FUNCTION is_crew(x uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM crew_accounts c WHERE c.user_id = x) $$;

-- crew_pair('column of one person', 'column of the other')
CREATE FUNCTION crew_pair() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  b uuid := (to_jsonb(NEW) ->> TG_ARGV[1])::uuid;
  n integer;
BEGIN
  IF a IS NULL OR b IS NULL OR a = b THEN RETURN NULL; END IF;
  SELECT count(*) INTO n FROM crew_accounts c WHERE c.user_id IN (a, b);
  IF n = 1 THEN RAISE EXCEPTION 'crew wall: % on %', TG_NAME, TG_TABLE_NAME USING ERRCODE = 'CW001'; END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER crew_wall AFTER INSERT ON ledger FOR EACH ROW WHEN (NEW.counterparty IS NOT NULL) EXECUTE FUNCTION crew_pair('user_id', 'counterparty');
CREATE TRIGGER crew_wall AFTER INSERT ON gift_events FOR EACH ROW EXECUTE FUNCTION crew_pair('sender', 'recipient');
CREATE TRIGGER crew_wall AFTER INSERT ON coin_transfers FOR EACH ROW WHEN (NEW.from_user IS NOT NULL) EXECUTE FUNCTION crew_pair('from_user', 'to_user');
CREATE TRIGGER crew_wall AFTER INSERT ON entitlements FOR EACH ROW WHEN (NEW.giver IS NOT NULL) EXECUTE FUNCTION crew_pair('user_id', 'giver');
CREATE TRIGGER crew_wall AFTER INSERT ON bonds FOR EACH ROW EXECUTE FUNCTION crew_pair('a', 'b');
CREATE TRIGGER crew_wall AFTER INSERT ON calls FOR EACH ROW WHEN (NEW.price > 0) EXECUTE FUNCTION crew_pair('caller', 'callee');
CREATE TRIGGER crew_wall AFTER INSERT ON referrals FOR EACH ROW EXECUTE FUNCTION crew_pair('invitee_id', 'inviter_id');
CREATE TRIGGER crew_wall AFTER INSERT ON family_invites FOR EACH ROW EXECUTE FUNCTION crew_pair('user_id', 'invited_by');

-- A family is its leader's side: test families hold test accounts only.
CREATE FUNCTION crew_family() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF is_crew(NEW.user_id) IS DISTINCT FROM (SELECT is_crew(f.leader) FROM families f WHERE f.id = NEW.family_id) THEN
    RAISE EXCEPTION 'crew wall: family' USING ERRCODE = 'CW001';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER crew_wall AFTER INSERT ON family_members FOR EACH ROW EXECUTE FUNCTION crew_family();

-- Two families in a challenge, and two rooms in a PK between rooms: one side's gifts would decide the other's prizes.
CREATE FUNCTION crew_family_pair() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT is_crew(f.leader) FROM families f WHERE f.id = NEW.from_family) IS DISTINCT FROM (SELECT is_crew(f.leader) FROM families f WHERE f.id = NEW.to_family) THEN
    RAISE EXCEPTION 'crew wall: family challenge' USING ERRCODE = 'CW001';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER crew_wall AFTER INSERT ON family_challenges FOR EACH ROW EXECUTE FUNCTION crew_family_pair();
CREATE FUNCTION crew_room_pair() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT is_crew(r.owner) FROM rooms r WHERE r.id = NEW.red_room) IS DISTINCT FROM (SELECT is_crew(r.owner) FROM rooms r WHERE r.id = NEW.blue_room) THEN
    RAISE EXCEPTION 'crew wall: rooms' USING ERRCODE = 'CW001';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER crew_wall AFTER INSERT ON room_cross_pks FOR EACH ROW EXECUTE FUNCTION crew_room_pair();

-- An agency is its owner's side: a test account's agency takes only test accounts, and no test account joins a real one.
-- crew_agency('column of the person'); the agency is agency_id.
CREATE FUNCTION crew_agency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF p IS NOT NULL AND is_crew(p) IS DISTINCT FROM (SELECT coalesce(is_crew(a.owner_id), false) FROM agencies a WHERE a.id = NEW.agency_id) THEN
    RAISE EXCEPTION 'crew wall: agency' USING ERRCODE = 'CW001';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER crew_wall AFTER INSERT ON agency_streamers FOR EACH ROW EXECUTE FUNCTION crew_agency('streamer_id');
CREATE TRIGGER crew_wall AFTER INSERT ON agency_assistants FOR EACH ROW EXECUTE FUNCTION crew_agency('user_id');
CREATE TRIGGER crew_wall AFTER INSERT ON agency_requests FOR EACH ROW EXECUTE FUNCTION crew_agency('user_id');
CREATE TRIGGER crew_wall AFTER INSERT ON bd_assignments FOR EACH ROW EXECUTE FUNCTION crew_agency('bd_id');

-- An agency never changes side: not by a new owner, not under an agency of the other side.
CREATE FUNCTION crew_agency_tree() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mine boolean := coalesce(is_crew(NEW.owner_id), false);
BEGIN
  IF TG_OP = 'UPDATE' AND mine IS DISTINCT FROM coalesce(is_crew(OLD.owner_id), false) THEN
    RAISE EXCEPTION 'crew wall: agency owner' USING ERRCODE = 'CW001';
  END IF;
  IF NEW.parent_id IS NOT NULL AND mine IS DISTINCT FROM (SELECT coalesce(is_crew(p.owner_id), false) FROM agencies p WHERE p.id = NEW.parent_id) THEN
    RAISE EXCEPTION 'crew wall: agency parent' USING ERRCODE = 'CW001';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER crew_wall AFTER INSERT OR UPDATE OF owner_id, parent_id ON agencies FOR EACH ROW EXECUTE FUNCTION crew_agency_tree();

-- Money out: a withdrawal, an agency payout (to the bank, to a Coins Bank or to the owner's own diamonds). Money in: a
-- real store payment or VIP subscription (a sandbox or test one is nobody's money), a Coins Bank's stock.
CREATE FUNCTION crew_money() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p uuid := CASE TG_TABLE_NAME WHEN 'agency_payouts' THEN (SELECT a.owner_id FROM agencies a WHERE a.id = (to_jsonb(NEW) ->> 'agency_id')::uuid) WHEN 'coin_transfers' THEN (to_jsonb(NEW) ->> 'to_user')::uuid WHEN 'users' THEN (to_jsonb(NEW) ->> 'id')::uuid ELSE (to_jsonb(NEW) ->> 'user_id')::uuid END;
BEGIN
  IF is_crew(p) THEN RAISE EXCEPTION 'crew wall: money on %', TG_TABLE_NAME USING ERRCODE = 'CW002'; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER crew_wall AFTER INSERT ON withdrawals FOR EACH ROW EXECUTE FUNCTION crew_money();
CREATE TRIGGER crew_wall AFTER INSERT ON agency_payouts FOR EACH ROW EXECUTE FUNCTION crew_money();
CREATE TRIGGER crew_wall AFTER INSERT ON purchases FOR EACH ROW WHEN (NOT NEW.sandbox AND NEW.platform <> 'test') EXECUTE FUNCTION crew_money();
CREATE TRIGGER crew_wall AFTER INSERT ON vip_subscriptions FOR EACH ROW WHEN (NOT NEW.test) EXECUTE FUNCTION crew_money();
CREATE TRIGGER crew_wall_in AFTER INSERT ON coin_transfers FOR EACH ROW WHEN (NEW.from_user IS NULL) EXECUTE FUNCTION crew_money();
-- A Coins Bank sells coins for money and its sales go to the finance panel: never a test account.
CREATE TRIGGER crew_wall AFTER UPDATE OF role ON users FOR EACH ROW WHEN (NEW.role = 'coins_bank') EXECUTE FUNCTION crew_money();
