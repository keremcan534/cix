-- "Şimdi müsaitim, arayabilirsin" (owners, 31 Dec 2026): the free line a man sends the streamer whose call was cut
-- because he had no coins, once he has topped up (one-on-one.mjs POST /api/calls/ready). Its own source, so nothing
-- that reads people's messages (reply rewards, automatic messages, "who wrote to whom") takes it for a typed one, and
-- it doesn't raise the chat's warmth (chat_days). Not 'call': the apps in use draw every 'call' line as a missed call.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_source_check;
ALTER TABLE messages ADD CONSTRAINT messages_source_check CHECK (source IN ('manual', 'auto_streamer', 'auto_opener', 'quick_reply', 'follow', 'call', 'ready'));

CREATE OR REPLACE FUNCTION chat_days_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source IN ('follow', 'call', 'ready') THEN
    RETURN NULL;
  END IF;
  INSERT INTO chat_days (lo, hi, day, n)
  VALUES (LEAST(NEW.sender, NEW.recipient), GREATEST(NEW.sender, NEW.recipient), (NEW.created_at AT TIME ZONE 'Europe/Istanbul')::date, 1)
  ON CONFLICT (lo, hi, day) DO UPDATE SET n = chat_days.n + 1;
  RETURN NULL;
END $$;
