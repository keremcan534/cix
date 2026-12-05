-- Yayıncı cezaları (owners, 5 Dec 2026): as with agencies (215), the centre fines a streamer in proven cases, in
-- diamonds. A streamer's diamonds can't go below zero (users CHECK), so the fine takes the diamonds that may leave
-- now and the rest becomes a debt (users.fine_debt, the owners' "borç sistemi"): while she owes, that many of her
-- diamonds can't leave (wallet.mjs diamondState), and every diamond that unlocks or comes in pays it first
-- (streamer-penalty.mjs settleFineDebt). A cancelled fine drops what is still owed and gives back what was paid.
-- Locked gift diamonds are never taken: they answer that gift's store refund.

CREATE TABLE streamer_penalty_types (
  id         serial PRIMARY KEY,
  name       text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 2 AND 60),
  diamonds   bigint NOT NULL DEFAULT 0 CHECK (diamonds >= 0 AND diamonds <= 10000000000),
  active     boolean NOT NULL DEFAULT true,
  sort       int NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO streamer_penalty_types (name, sort) VALUES
  ('Başka hesapla başka ajansa geçme', 1),
  ('Sahte hediye ya da kazanç oyunu', 2),
  ('Kurallara aykırı yayın ya da içerik', 3),
  ('Yayın saatine ya da görevine uymama', 4),
  ('Ödeme ya da belge sahteciliği', 5),
  ('Diğer', 6);

CREATE TABLE streamer_penalties (
  id            bigserial PRIMARY KEY,
  ref           text NOT NULL UNIQUE,
  user_id       uuid NOT NULL REFERENCES users(id),
  -- Her agency when fined (it is told), for the lists.
  agency_id     uuid REFERENCES agencies(id),
  type_id       int NOT NULL REFERENCES streamer_penalty_types(id),
  type_name     text NOT NULL,
  diamonds      bigint NOT NULL CHECK (diamonds > 0 AND diamonds <= 10000000000),
  -- Taken from her diamonds at once; the rest (diamonds - taken) was added to her debt.
  taken         bigint NOT NULL CHECK (taken >= 0),
  reason        text NOT NULL,
  created_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  cancelled_at  timestamptz,
  cancelled_by  uuid REFERENCES users(id),
  cancel_reason text,
  -- On cancel: the debt dropped and the diamonds given back (together the fine's amount).
  debt_dropped  bigint,
  returned      bigint,
  CHECK (taken <= diamonds)
);
CREATE INDEX streamer_penalties_user ON streamer_penalties(user_id, created_at);

ALTER TABLE users ADD COLUMN fine_debt bigint NOT NULL DEFAULT 0 CHECK (fine_debt >= 0);
CREATE INDEX users_fine_debt ON users(id) WHERE fine_debt > 0;
