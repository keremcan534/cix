-- Tek cihaz, once for the sessions from before the rule (owners, 14 Dec 2026: "farklı telefonlarla aynı kullanıcı
-- ile girince odaya girmeden diğer telefondan düşürmüyor"). The rule (252, single-device.mjs) ends the other phones
-- at a sign-in; an account that was already open on two phones before it went live signed in nowhere again, so both
-- sessions stayed good and the older phone only dropped when the other entered the same room (LiveKit). Here every
-- account keeps only its newest app session (the latest sign-in, as the rule would have left it); the others end as
-- a sign-in elsewhere ends them: their next call gets 401 signed_in_elsewhere and the app shows "Başka bir cihazdan
-- giriş yapıldı" (an older app: "Oturumun sona erdi"). The restart that runs this closes every live line, so an open
-- phone finds out within seconds. Web store and appeal sessions are left alone, as by the rule.
WITH ranked AS (
  SELECT token_hash, row_number() OVER (PARTITION BY user_id ORDER BY created_at DESC, token_hash DESC) AS n
    FROM sessions
   WHERE scope = 'full' AND expires_at > now()
)
UPDATE sessions s SET expires_at = now(), replaced_at = now()
  FROM ranked r
 WHERE r.token_hash = s.token_hash AND r.n > 1;
