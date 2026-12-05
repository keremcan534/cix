-- Yayıncıyı eski ajansına geri al (owners, 5 Dec 2026): a streamer who opened another account and joined another
-- agency, which the agencies proved and the system missed, goes back to the agency she was in, with what she earned
-- there since a given day. The commissions the other agency got from her since then are reversed and computed again
-- for the old agency (agency-admin.mjs POST /api/admin/agency/reclaim). A reversed and recomputed commission keeps its
-- row (reclaimed_at, reclaim_id), and its income event gets a new one: one live commission per income event.
CREATE TABLE agency_reclaims (
  id             bigserial PRIMARY KEY,
  ref            text NOT NULL UNIQUE,
  streamer_id    uuid NOT NULL REFERENCES users(id),
  from_agency_id uuid NOT NULL REFERENCES agencies(id),
  to_agency_id   uuid NOT NULL REFERENCES agencies(id),
  since          timestamptz NOT NULL,
  reason         text NOT NULL,
  moved          int NOT NULL DEFAULT 0,
  diamonds       bigint NOT NULL DEFAULT 0,
  from_amount    numeric(20,4) NOT NULL DEFAULT 0,
  to_amount      numeric(20,4) NOT NULL DEFAULT 0,
  created_by     uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agency_reclaims_streamer ON agency_reclaims(streamer_id, created_at);

ALTER TABLE agency_commissions ADD COLUMN reclaimed_at timestamptz, ADD COLUMN reclaim_id bigint REFERENCES agency_reclaims(id);
ALTER TABLE agency_commissions DROP CONSTRAINT agency_commissions_income_event_id_key;
CREATE UNIQUE INDEX agency_commissions_event_live ON agency_commissions(income_event_id) WHERE reclaimed_at IS NULL;
CREATE INDEX agency_commissions_event ON agency_commissions(income_event_id);

-- Commissions stay unchanged, but for this one mark, set once: the row is otherwise the same before and after.
CREATE FUNCTION agency_commission_reclaim_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.reclaimed_at IS NULL AND NEW.reclaimed_at IS NOT NULL AND NEW.reclaim_id IS NOT NULL
     AND (to_jsonb(NEW) - 'reclaimed_at' - 'reclaim_id') = (to_jsonb(OLD) - 'reclaimed_at' - 'reclaim_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'rows of % are never changed', TG_TABLE_NAME USING ERRCODE = 'P0001';
END $$;
DROP TRIGGER agency_commissions_no_update ON agency_commissions;
CREATE TRIGGER agency_commissions_no_update BEFORE UPDATE ON agency_commissions FOR EACH ROW EXECUTE FUNCTION agency_commission_reclaim_only();
