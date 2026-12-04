-- A wholesale made at 0 TL (management's free coins) went to the panel as a purchase of 0.00, which the panel always
-- refuses ('amount pozitif olmalı'), so it sat in finance_sync_failed and was resent unchanged for ever. finance-sync.mjs
-- now sends it as a promotion (campaign toptan_ucretsiz); the ones already refused are rebuilt in that same shape (the
-- panel never accepted their key, so there is nothing there to match) and tried again at once.
UPDATE finance_sync_failed
   SET event = jsonb_build_object(
         'idempotency_key', event->'idempotency_key',
         'occurred_at', event->'occurred_at',
         'type', 'promotion',
         'user_ref', event->'user_ref',
         'coins', event->'coins',
         'campaign_ref', 'toptan_ucretsiz'),
       next_try = now()
 WHERE event->>'type' = 'purchase'
   AND event->>'channel' = 'jeton_noktasi'
   AND event->>'product_ref' = 'toptan'
   -- A CASE is evaluated in order (an AND is not): a value that isn't a number never reaches the cast.
   AND CASE WHEN event->>'amount' ~ '^[0-9]+(\.[0-9]+)?$' THEN (event->>'amount')::numeric = 0 ELSE false END;
