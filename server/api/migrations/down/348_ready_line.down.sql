-- Undo of 348_ready_line.sql: the lines stay in their chats as ordinary messages (someone may have quoted one).
UPDATE messages SET source = 'manual' WHERE source = 'ready';
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_source_check;
ALTER TABLE messages ADD CONSTRAINT messages_source_check CHECK (source IN ('manual', 'auto_streamer', 'auto_opener', 'quick_reply', 'follow', 'call'));

CREATE OR REPLACE FUNCTION chat_days_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source IN ('follow', 'call') THEN
    RETURN NULL;
  END IF;
  INSERT INTO chat_days (lo, hi, day, n)
  VALUES (LEAST(NEW.sender, NEW.recipient), GREATEST(NEW.sender, NEW.recipient), (NEW.created_at AT TIME ZONE 'Europe/Istanbul')::date, 1)
  ON CONFLICT (lo, hi, day) DO UPDATE SET n = chat_days.n + 1;
  RETURN NULL;
END $$;
DELETE FROM schema_migrations WHERE name = '348_ready_line.sql';
