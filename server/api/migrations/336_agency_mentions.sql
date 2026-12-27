-- Ajans sohbet grubu (agency-chat.mjs): the people a line names (@), as the family chat's lines carry (147). They are
-- told by a notification and the line stands out for them. Older rows name nobody; older apps never read the column.
ALTER TABLE agency_messages ADD COLUMN IF NOT EXISTS mentions uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(mentions) <= 10);
