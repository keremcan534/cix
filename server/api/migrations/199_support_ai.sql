-- Destek: an AI answer to a general question (support-ai.mjs; off until Canlı ayarlar support_ai_on). `ai`: the app
-- that opened the ticket told the person about it and they didn't ask for staff only; `human_at`: the ticket went to
-- staff (the person asked, or the model or a rule said so), so the AI never writes on it again.
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS ai boolean NOT NULL DEFAULT false;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS human_at timestamptz;

-- A line the AI wrote has no author.
ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS ai boolean NOT NULL DEFAULT false;
ALTER TABLE support_messages ALTER COLUMN author DROP NOT NULL;
ALTER TABLE support_messages ADD CONSTRAINT support_messages_author CHECK (author IS NOT NULL OR (ai AND staff));

-- What the AI may cost: one row, in nano-dollars (1 token of input = 100). A call's worst price is added before it
-- is made and put right after it, so calls at once can't pass the limits. Never reset by itself.
CREATE TABLE IF NOT EXISTS support_ai_budget (
  id         smallint PRIMARY KEY CHECK (id = 1),
  spent_nano bigint NOT NULL DEFAULT 0 CHECK (spent_nano >= 0),
  day        date,
  day_nano   bigint NOT NULL DEFAULT 0 CHECK (day_nano >= 0)
);
INSERT INTO support_ai_budget (id) VALUES (1) ON CONFLICT DO NOTHING;

-- Each call and its cost (no text). reserved_nano: held before it; cost_nano: what it cost (NULL: still running, or
-- no answer came back: the reserve stays counted).
CREATE TABLE IF NOT EXISTS support_ai_calls (
  id            bigserial PRIMARY KEY,
  ticket_id     bigint REFERENCES support_tickets(id) ON DELETE SET NULL,
  reserved_nano bigint NOT NULL CHECK (reserved_nano > 0),
  cost_nano     bigint CHECK (cost_nano >= 0),
  tokens_in     int,
  tokens_out    int,
  -- answer, staff (the model gave it to staff), refused (a rule threw the reply away), late (someone wrote meanwhile),
  -- error (the API refused the call, nothing billed), unknown (no answer came back: counted as spent).
  outcome       text,
  detail        text CHECK (char_length(detail) <= 120),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_ai_calls_at ON support_ai_calls (created_at);
CREATE INDEX IF NOT EXISTS support_ai_calls_ticket ON support_ai_calls (ticket_id);
