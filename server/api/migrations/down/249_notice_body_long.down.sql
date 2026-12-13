ALTER TABLE team_notices DROP CONSTRAINT IF EXISTS team_notices_body_check;
ALTER TABLE team_notices ADD CONSTRAINT team_notices_body_check CHECK (char_length(body) <= 1000) NOT VALID;
