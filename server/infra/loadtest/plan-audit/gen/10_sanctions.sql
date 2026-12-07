SET synchronous_commit = off; SET work_mem = '512MB';
-- Reports (~60k): hot chatters and streamers reported far more often.
INSERT INTO reports (reporter, target_type, target_id, reason, note, status, created_at, handled_by, handled_at)
SELECT a.id, CASE WHEN gen.h(k) % 10 < 7 THEN 'user' WHEN gen.h(k) % 10 < 8 THEN 'room' WHEN gen.h(k) % 10 < 9 THEN 'message' ELSE 'moment' END,
       CASE WHEN gen.h(k) % 10 < 7 THEN b.id::text WHEN gen.h(k) % 10 < 8 THEN gen.uid('r', 1 + gen.h(k * 3) % 300)::text ELSE (1 + gen.h(k * 5) % 100000)::text END,
       (ARRAY['Hakaret','Spam','Taciz','Uygunsuz içerik','Dolandırıcılık','Sahte hesap'])[1 + gen.h(k * 7) % 6], '',
       CASE WHEN t.at > now() - interval '3 days' THEN 'open' WHEN gen.h(k * 11) % 3 = 0 THEN 'actioned' ELSE 'dismissed' END, t.at,
       CASE WHEN t.at <= now() - interval '3 days' THEN (SELECT id FROM gen.u WHERE n = 9 + gen.h(k) % 20) END,
       CASE WHEN t.at <= now() - interval '3 days' THEN t.at + interval '1 day' END
  FROM generate_series(1, 60000) k
  CROSS JOIN LATERAL (SELECT gen.pick((gen.h(k * 13) % 1000000) / 1000000.0, 1.8) AS an,
                             CASE WHEN gen.h(k * 17) % 100 < 30 THEN 111 + gen.h(k * 19) % 10 WHEN gen.h(k * 17) % 100 < 50 THEN 131 + gen.h(k * 19) % 470 ELSE gen.pick((gen.h(k * 23) % 1000000) / 1000000.0, 2) END AS bn) p
  JOIN gen.u a ON a.n = p.an JOIN gen.u b ON b.n = p.bn
  CROSS JOIN LATERAL (SELECT greatest(a.created_at, b.created_at) + (now() - greatest(a.created_at, b.created_at)) * sqrt((gen.h(k * 29) % 10000) / 10000.0) AS at) t
 WHERE a.n <> b.n
 ORDER BY t.at
ON CONFLICT DO NOTHING;

-- Sanctions (~100k): mostly ended (expired or lifted), a few thousand live, a third room-level (busy rooms most).
CREATE UNLOGGED TABLE gen.sanc AS
SELECT row_number() OVER (ORDER BY t.at) AS id, x.*, t.at FROM (
  SELECT k, p.un, CASE WHEN p.x < 30 THEN 'mute_room_text' WHEN p.x < 38 THEN 'mute_room_voice' WHEN p.x < 58 THEN 'mute_global_text' WHEN p.x < 63 THEN 'mute_global_voice'
                       WHEN p.x < 73 THEN 'mute_all' WHEN p.x < 95 THEN 'account_ban' ELSE 'device_ban' END AS stype,
         1 + floor(300 * power((gen.h(k * 31) % 10000) / 10000.0, 2.5))::int AS room_n,
         (ARRAY['insult','threat','harassment','spam','fraud','advertising','fake_account','inappropriate','hate','disruption','contact_sharing','ban_evasion'])[1 + gen.h(k * 37) % 12] AS reason,
         (ARRAY[60, 1440, 10080, 43200, 0])[1 + gen.h(k * 41) % 5] AS minutes
    FROM generate_series(1, 100000) k
    CROSS JOIN LATERAL (SELECT CASE WHEN gen.h(k * 43) % 100 < 15 THEN 111 + gen.h(k * 47) % 490 ELSE gen.pick((gen.h(k * 53) % 1000000) / 1000000.0, 1.7) END AS un, gen.h(k * 59) % 100 AS x) p
) x JOIN gen.u u ON u.n = x.un
CROSS JOIN LATERAL (SELECT u.created_at + (now() - u.created_at) * sqrt((gen.h(x.k * 61) % 10000) / 10000.0) AS at) t;
INSERT INTO user_sanctions (id, user_id, sanction_type, scope, room_id, reason_code, reason_description, internal_note, start_at, expires_at, is_permanent, status, created_by, created_role, source,
                            policy_step, approved_by, approved_at, revoked_by, revoked_at, revocation_reason, created_at, needs_super)
SELECT s.id, u.id, s.stype,
       CASE WHEN s.stype IN ('mute_room_text','mute_room_voice') THEN 'room' WHEN s.stype = 'account_ban' THEN 'account' WHEN s.stype = 'device_ban' THEN 'device' ELSE 'global' END,
       CASE WHEN s.stype IN ('mute_room_text','mute_room_voice') THEN gen.uid('r', s.room_n) END,
       s.reason, 'Kural ihlali', '', s.at,
       CASE WHEN s.minutes = 0 AND s.stype IN ('account_ban','device_ban') THEN NULL ELSE s.at + greatest(s.minutes, 60) * interval '1 minute' END,
       s.minutes = 0 AND s.stype IN ('account_ban','device_ban'),
       CASE WHEN gen.h(s.id * 3) % 12 = 0 THEN 'lifted' ELSE 'active' END,
       CASE WHEN s.stype IN ('mute_room_text','mute_room_voice') THEN o.id ELSE (SELECT id FROM gen.u WHERE n = 9 + s.id % 20) END,
       CASE WHEN s.stype IN ('mute_room_text','mute_room_voice') THEN 'room_owner' ELSE (ARRAY['moderator','moderator','admin','system'])[1 + s.id % 4] END,
       (ARRAY['manual','manual','policy','report','auto'])[1 + gen.h(s.id * 5) % 5], NULL, NULL, NULL,
       CASE WHEN gen.h(s.id * 3) % 12 = 0 THEN (SELECT id FROM gen.u WHERE n = 4) END,
       CASE WHEN gen.h(s.id * 3) % 12 = 0 THEN s.at + interval '30 minutes' END,
       CASE WHEN gen.h(s.id * 3) % 12 = 0 THEN 'İtiraz kabul edildi' END,
       s.at, false
  FROM gen.sanc s JOIN gen.u u ON u.n = s.un JOIN gen.r r ON r.n = s.room_n JOIN gen.u o ON o.n = r.owner_n
 ORDER BY s.id;
SELECT setval('user_sanctions_id_seq', (SELECT max(id) FROM user_sanctions));
INSERT INTO user_mute_records (sanction_id, include_dm, include_calls) SELECT id, id % 3 = 0, id % 5 = 0 FROM user_sanctions WHERE sanction_type IN ('mute_global_text','mute_global_voice','mute_all');
INSERT INTO account_bans (sanction_id, sessions_ended) SELECT id, id % 4 FROM user_sanctions WHERE sanction_type = 'account_ban';
INSERT INTO device_bans (sanction_id, device_registry_id, related_user_id, sessions_ended)
SELECT s.id, u.n, s.user_id, 1 FROM user_sanctions s JOIN gen.u u ON u.id = s.user_id WHERE s.sanction_type = 'device_ban';
INSERT INTO sanction_audit_logs (actor, actor_role, action, sanction_id, target_user, device_id, result, detail, created_at)
SELECT s.created_by, s.created_role, 'sanction_create', s.id, s.user_id, NULL, 'ok',
       CASE WHEN s.room_id IS NOT NULL THEN jsonb_build_object('room', s.room_id::text) ELSE '{}'::jsonb END, s.created_at
  FROM user_sanctions s ORDER BY s.id;
INSERT INTO sanction_audit_logs (actor, actor_role, action, sanction_id, target_user, result, detail, created_at)
SELECT s.revoked_by, 'admin', 'sanction_lift', s.id, s.user_id, 'ok', '{}'::jsonb, s.revoked_at FROM user_sanctions s WHERE s.revoked_at IS NOT NULL ORDER BY s.revoked_at;
INSERT INTO moderation_evidence (sanction_id, kind, content, added_by, created_at)
SELECT s.id, 'note', 'Şikâyet incelendi', s.created_by, s.created_at FROM user_sanctions s WHERE s.id % 3 = 0;
INSERT INTO sanction_appeals (sanction_id, user_id, body, status, reviewed_by, decision_note, decided_at, created_at)
SELECT s.id, s.user_id, 'Haksız yere ceza aldım, lütfen tekrar inceleyin.', CASE WHEN s.created_at > now() - interval '2 days' THEN 'open' WHEN s.status = 'lifted' THEN 'lifted' ELSE 'upheld' END,
       CASE WHEN s.created_at <= now() - interval '2 days' THEN (SELECT id FROM gen.u WHERE n = 4) END, NULL,
       CASE WHEN s.created_at <= now() - interval '2 days' THEN s.created_at + interval '1 day' END, s.created_at + interval '1 hour'
  FROM user_sanctions s WHERE s.sanction_type IN ('account_ban','mute_all') AND s.id % 4 = 0;
-- Sessions of banned accounts that may appeal.
INSERT INTO sessions (token_hash, user_id, created_at, expires_at, device, last_seen_at, device_id, scope)
SELECT gen.hex64('appeal' || s.id), s.user_id, s.created_at, s.created_at + interval '1 day', '', s.created_at, NULL, 'appeal'
  FROM user_sanctions s WHERE s.sanction_type = 'account_ban' AND s.id % 10 = 0;
