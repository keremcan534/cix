-- Asistanlık teklifi and çıkarma isteği are answered in SimilarClub Sistem from now on (agency-asks.mjs; owners, 24 Dec
-- 2026): the ones still waiting for an answer get their message too, or the new app would show them nowhere.
INSERT INTO team_notices (kind, title, body, link, target, category, ref, data)
SELECT 'notice', 'Asistanlık teklifi',
       g.name || ' seni asistan yapmak istiyor: getirdiğin yayıncıların kazancından ajans komisyonunun %' || s.streamer_pct || '''i. Onayla ya da reddet.',
       '/(tabs)/profil', x.user_id, 'agency_assistant', 'asistan:' || x.id || ':teklif', jsonb_build_object('ask', 'offer', 'id', x.id, 'agency', g.name)
  FROM agency_assistants x JOIN agencies g ON g.id = x.agency_id
  JOIN LATERAL (SELECT streamer_pct FROM agency_assistant_shares s WHERE s.assistant_id = x.id ORDER BY s.effective_from DESC, s.id DESC LIMIT 1) s ON true
 WHERE x.accepted_at IS NULL AND x.ended_at IS NULL
ON CONFLICT (target, ref) WHERE ref IS NOT NULL DO NOTHING;
INSERT INTO team_notices (kind, title, body, link, target, category, ref, data)
SELECT 'notice', 'Asistanlıktan çıkarma isteği', g.name || ' seni asistanlıktan çıkarmak istiyor. Onayla, reddet ya da itiraz et.',
       '/(tabs)/profil', r.user_id, 'agency_assistant', 'asistan-cikarma:' || r.id || ':istek', jsonb_build_object('ask', 'removal', 'id', r.id, 'agency', g.name)
  FROM agency_assistant_removals r JOIN agencies g ON g.id = r.agency_id JOIN agency_assistants x ON x.id = r.assistant_id
 WHERE r.status = 'pending' AND x.ended_at IS NULL
ON CONFLICT (target, ref) WHERE ref IS NOT NULL DO NOTHING;
