-- Ajans cezaları (owners, 5 Dec 2026): the centre fines an agency in proven cases (luring another agency's streamer,
-- fake accounts, …), in diamonds. A fine is an 'adjustment' row of the agency's ledger with a minus amount, marked with
-- its penalty (penalty_id): older apps show it as a Düzeltme with its note. It counts at once, whatever the period: the
-- agency's balance can go below zero, and it can withdraw again once its earnings have covered it (agency.mjs payouts/
-- request). A cancelled fine gets a plus row of the same penalty; nothing is deleted.

-- The kinds of fine staff pick from (Ajans merkezi › Defter ve kurallar › Ceza türleri): a default amount (0: typed
-- each time) and the violation points it also writes (agency_violations: the reliability score).
CREATE TABLE agency_penalty_types (
  id         serial PRIMARY KEY,
  name       text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 2 AND 60),
  diamonds   bigint NOT NULL DEFAULT 0 CHECK (diamonds >= 0 AND diamonds <= 10000000000),
  points     int NOT NULL DEFAULT 0 CHECK (points BETWEEN 0 AND 100),
  active     boolean NOT NULL DEFAULT true,
  sort       int NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO agency_penalty_types (name, sort) VALUES
  ('Yayıncı ayartma / başka ajanstan çekme', 1),
  ('Sahte ya da çoklu hesap kullandırma', 2),
  ('Sahte hediye ya da kazanç oyunu', 3),
  ('Kurallara aykırı yayın ya da içerik', 4),
  ('Ödeme ya da belge sahteciliği', 5),
  ('Diğer', 6);

CREATE TABLE agency_penalties (
  id            bigserial PRIMARY KEY,
  ref           text NOT NULL UNIQUE,
  agency_id     uuid NOT NULL REFERENCES agencies(id),
  type_id       int NOT NULL REFERENCES agency_penalty_types(id),
  type_name     text NOT NULL,
  diamonds      bigint NOT NULL CHECK (diamonds > 0 AND diamonds <= 10000000000),
  points        int NOT NULL DEFAULT 0,
  reason        text NOT NULL,
  violation_id  bigint REFERENCES agency_violations(id),
  created_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  cancelled_at  timestamptz,
  cancelled_by  uuid REFERENCES users(id),
  cancel_reason text
);
CREATE INDEX agency_penalties_agency ON agency_penalties(agency_id, created_at);

ALTER TABLE agency_ledger ADD COLUMN penalty_id bigint REFERENCES agency_penalties(id);
CREATE INDEX agency_ledger_penalty ON agency_ledger(agency_id) WHERE penalty_id IS NOT NULL;
