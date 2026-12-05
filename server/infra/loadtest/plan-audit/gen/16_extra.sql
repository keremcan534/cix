SET synchronous_commit = off; SET work_mem = '256MB';
-- Smaller tables the API reads with ids: family guard, peers, ranks, assistants, cross-room PKs, transfers, queues.
INSERT INTO family_suspicions (family_id, user_id, kind, detail, first_at, last_at, status, decided_by, decided_at)
SELECT m.fam_n, u.id, (ARRAY['shared_device','join_hop','gift_ring','reward_hop'])[1 + k % 4], '{}'::jsonb, now() - (k % 90) * interval '1 day', now() - (k % 30) * interval '1 day',
       (ARRAY['open','held','cleared','reversed','cleared'])[1 + gen.h(k) % 5], CASE WHEN gen.h(k) % 5 IN (2, 3, 4) THEN (SELECT id FROM gen.u WHERE n = 9) END, CASE WHEN gen.h(k) % 5 IN (2, 3, 4) THEN now() - interval '1 day' END
  FROM generate_series(1, 3000) k JOIN gen.fm m ON m.fam_n = 1 + floor(400 * power((gen.h(k * 3) % 10000) / 10000.0, 2))::int AND m.pos = gen.h(k * 5) % 2 + 1 JOIN gen.u u ON u.n = m.user_n
ON CONFLICT DO NOTHING;
INSERT INTO family_day_peers (user_id, day, peer)
SELECT c.user_id, c.day, p.id FROM family_checkins c JOIN gen.u cu ON cu.id = c.user_id
  JOIN gen.fm m ON m.user_n = cu.n JOIN gen.fam f ON f.n = m.fam_n
  JOIN gen.fm m2 ON m2.fam_n = m.fam_n AND m2.pos = (m.pos + 1 + gen.h(cu.n + (c.day - date '2026-01-01')) % greatest(f.size - 1, 1)) % f.size
  JOIN gen.u p ON p.n = m2.user_n
 WHERE c.day > current_date - 70 AND p.id <> c.user_id
ON CONFLICT DO NOTHING;
INSERT INTO relationship_rank_marks (board, day, bond_id, rank)
SELECT 'week', d::date, x.bond_id, x.rk FROM generate_series(current_date - 60, current_date, interval '1 day') d
  CROSS JOIN LATERAL (SELECT bond_id, row_number() OVER (ORDER BY gen.h(bond_id + (d::date - date '2026-01-01'))) AS rk FROM (SELECT DISTINCT bond_id FROM relationship_members) b) x WHERE x.rk <= 50;
INSERT INTO relationship_anniversaries (bond_id, days, reached_at)
SELECT DISTINCT m.bond_id, k, m.since + k * interval '1 day' FROM relationship_members m CROSS JOIN unnest(ARRAY[7, 30, 100, 365]) k WHERE m.since + k * interval '1 day' < now();
INSERT INTO agency_assistants (agency_id, user_id, code, assigned_by, assigned_at, accepted_at)
SELECT a.id, u.id, 'AS' || lpad(k::text, 5, '0'), a.owner_id, a.created_at + interval '5 days', a.created_at + interval '6 days'
  FROM generate_series(1, 200) k JOIN agencies a ON a.code = 'AG' || lpad((1 + (k - 1) % 100)::text, 4, '0') JOIN gen.u u ON u.n = 3000 + k * 17
 WHERE a.status = 'approved';
INSERT INTO agency_assistant_shares (assistant_id, streamer_pct, effective_from, initial, set_by)
SELECT id, 20, assigned_at, true, assigned_by FROM agency_assistants;
INSERT INTO room_cross_pks (red_room, blue_room, status, duration_min, invited_by, ref, invite_expires_at, answered_by, answered_at, start_at, end_at, ended_at, created_at)
SELECT r1.id, r2.id, (ARRAY['done','done','done','declined','expired','cancelled'])[1 + k % 6], 30, o1.id, gen.ref('xpk' || k), t.c + interval '1 minute', o2.id, t.c + interval '30 seconds',
       t.c + interval '1 minute', t.c + interval '31 minutes', t.c + interval '31 minutes', t.c
  FROM generate_series(1, 600) k JOIN gen.r r1 ON r1.n = 1 + k % 50 JOIN gen.r r2 ON r2.n = 51 + (k * 7) % 150
  JOIN gen.u o1 ON o1.n = r1.owner_n JOIN gen.u o2 ON o2.n = r2.owner_n
  CROSS JOIN LATERAL (SELECT now() - interval '100 days' + k * interval '4 hours' AS c) t ORDER BY t.c;
INSERT INTO room_cross_pk_gifts (pk_id, gift_event, side, sender, recipient, points, created_at)
SELECT p.id, g.id, 'red', g.sender, g.recipient, g.total, g.created_at
  FROM room_cross_pks p CROSS JOIN LATERAL (SELECT id, sender, recipient, total, created_at FROM gift_events WHERE room = 'oda-' || p.red_room AND created_at >= p.start_at AND created_at < p.end_at AND total > 0) g
 WHERE p.status = 'done';
INSERT INTO agency_transfers (kind, streamer_id, agency_id, from_agency_id, to_agency_id, status, needs, approvals, mode, reason, ref, requested_by, created_at, decided_by, decided_at)
SELECT 'streamer_move', s.streamer_id, NULL, s.agency_id, (SELECT id FROM agencies WHERE code = 'AG0001'), CASE WHEN k % 10 = 0 THEN 'pending' WHEN k % 3 = 0 THEN 'rejected' ELSE 'completed' END,
       ARRAY['from','to'], '{}'::jsonb, 'free', 'Ajans değişikliği talebi', gen.ref('tr' || k), s.streamer_id, now() - (k % 100) * interval '1 day',
       CASE WHEN k % 10 <> 0 THEN (SELECT id FROM gen.u WHERE n = 4) END, CASE WHEN k % 10 <> 0 THEN now() - (k % 100) * interval '1 day' + interval '2 days' END
  FROM (SELECT streamer_id, agency_id, row_number() OVER (ORDER BY id) AS k FROM agency_streamers WHERE ended_at IS NULL) s WHERE s.k <= 500
ON CONFLICT DO NOTHING;
INSERT INTO match_queue (user_id, mode, gender, joined_at, seen_at)
SELECT u.id, CASE WHEN k % 3 = 0 THEN 'video' ELSE 'voice' END, u.gender, now() - interval '20 seconds', now() - interval '3 seconds'
  FROM generate_series(1, 60) k JOIN gen.u u ON u.n = 5000 + k * 101 WHERE NOT u.deleted;
INSERT INTO rank_suspensions (user_id, reason, actor, created_at, lifted_at, lifted_by, lift_reason)
SELECT u.id, 'Rütbe ayrıcalığı kötüye kullanıldı', (SELECT id FROM gen.u WHERE n = 4), now() - (k % 100) * interval '1 day',
       CASE WHEN k % 3 <> 0 THEN now() - (k % 100) * interval '1 day' + interval '7 days' END, CASE WHEN k % 3 <> 0 THEN (SELECT id FROM gen.u WHERE n = 4) END, CASE WHEN k % 3 <> 0 THEN 'Süre doldu' END
  FROM generate_series(1, 200) k JOIN gen.u u ON u.n = 601 + k % 50 + (k / 50) * 0
 WHERE k % 3 <> 0 OR k <= 50;
INSERT INTO family_transfers (family_id, from_user, to_user, created_at, expires_at, answered_at, outcome)
SELECT f.id, f.leader, u.id, now() - (k % 100) * interval '1 day', now() - (k % 100) * interval '1 day' + interval '3 days', now() - (k % 100) * interval '1 day' + interval '1 day', (ARRAY['accepted','declined','expired'])[1 + k % 3]
  FROM generate_series(1, 300) k JOIN families f ON f.id = k JOIN gen.fm m ON m.fam_n = k AND m.pos = 1 JOIN gen.u u ON u.n = m.user_n;
INSERT INTO otp_codes (challenge_hash, channel, target, code_hash, ip, attempts, sent_at, expires_at)
SELECT gen.hex64('otp' || k), 'sms', '+905' || lpad((k * 7919 % 1000000000)::text, 9, '0'), md5('c' || k), '85.1.1.1', 0, now() - (k % 600) * interval '1 second', now() - (k % 600) * interval '1 second' + interval '5 minutes'
  FROM generate_series(1, 2000) k;
INSERT INTO room_music_queue (room_id, track_id, added_by, created_at, pos)
SELECT r.id, t.id, o.id, now() - interval '1 hour', k FROM gen.r r JOIN gen.u o ON o.n = r.owner_n CROSS JOIN generate_series(1, 10) k JOIN music_tracks t ON t.id = 1 + (r.n * 10 + k) % 3000 WHERE r.open AND r.n <= 150;
INSERT INTO event_reminder_optout (user_id, created_at) SELECT u.id, now() - interval '30 days' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 101) % 200 = 0;
INSERT INTO family_invite_links (code, family_id, created_by, created_at, expires_at, uses, revoked_at)
SELECT translate(upper(substr(md5('fl' || k), 1, 8)), '01IO', '2345'), f.id, f.leader, now() - (k % 60) * interval '1 day', now() - (k % 60) * interval '1 day' + interval '7 days', k % 20, NULL
  FROM generate_series(1, 5000) k JOIN families f ON f.id = 1 + k % 2000 ON CONFLICT DO NOTHING;
INSERT INTO report_messages (report_id, message_id, sender, recipient, body, sent_at, copied_at)
SELECT r.id, m.id, m.sender, m.recipient, m.body, m.created_at, r.created_at
  FROM reports r CROSS JOIN LATERAL (SELECT id, sender, recipient, body, created_at FROM messages WHERE id = 1 + (r.id * 7919) % 1900000) m WHERE r.target_type = 'message';
INSERT INTO vip_extensions (user_id, period_start, eval_before, eval_after, days, price, ref, created_at)
SELECT u.id, date_trunc('month', now() - interval '1 month'), date_trunc('month', now()), date_trunc('month', now()) + interval '7 days', 7, 50000, gen.ref('vx' || u.n), date_trunc('month', now()) - interval '2 days'
  FROM gen.u u WHERE u.kind = 'bigfan' AND u.n % 2 = 0;
INSERT INTO admin_permissions (user_id, permission, granted_by, created_at)
SELECT u.id, p, (SELECT id FROM gen.u WHERE n = 4), now() - interval '200 days' FROM gen.u u CROSS JOIN unnest(ARRAY['sanction.mute','sanction.ban','sanction.device_ban']) p WHERE u.n BETWEEN 9 AND 28;
INSERT INTO room_seat_colors (room_id, color, buyer, price, ref, created_at, ends_at)
SELECT r.id, (ARRAY['lila','gumus','pembe','kirmizi'])[1 + r.n % 4], o.id, 2000, gen.ref('sc' || r.n), now() - interval '20 days', now() + interval '10 days'
  FROM gen.r r JOIN gen.u o ON o.n = r.owner_n WHERE r.open AND r.n % 2 = 0;
INSERT INTO room_cilve (room_id, since, changed_by, changed_at) SELECT r.id, now() - interval '1 hour', o.id, now() - interval '1 hour' FROM gen.r r JOIN gen.u o ON o.n = r.owner_n WHERE r.open AND r.n <= 30;
INSERT INTO room_dance (room_id, coins, last_at) SELECT r.id, 10000 + r.n * 100, now() - interval '10 minutes' FROM gen.r r WHERE r.open AND r.n <= 60;
INSERT INTO room_xp_pending (event_id, owner, xp, created_at)
SELECT g.id, o.id, g.total, g.created_at FROM gift_events g JOIN gen.r r ON g.room = 'oda-' || r.id JOIN gen.u o ON o.n = r.owner_n WHERE g.id > (SELECT max(id) - 300 FROM gift_events) AND g.total > 0 AND r.open;
INSERT INTO agency_perf_runs (as_of, window_from, effective_from, settings, cadence_key, dry_run, note, created_at)
SELECT w, w - interval '30 days', w + interval '1 day', '{}'::jsonb, 'weekly:' || w::date, false, '', w FROM generate_series(date_trunc('week', now() - interval '10 weeks'), date_trunc('week', now() - interval '1 week'), interval '1 week') w;
INSERT INTO agency_perf_scores (run_id, agency_id, parent_id, metrics, normalized, score, rank, current_tier, assigned_tier, change)
SELECT r.id, a.id, a.parent_id, '{}'::jsonb, '{}'::jsonb, 50 + gen.h(hashtext(a.id::text) + r.id::int) % 50, row_number() OVER (PARTITION BY r.id ORDER BY a.code), 'silver', 'silver', 'same'
  FROM agency_perf_runs r CROSS JOIN agencies a WHERE a.status = 'approved';
INSERT INTO family_member_owned (user_id, family_id, item, source_key, since)
SELECT u.id, m.fam_n, 'unvan-sadik', 'level:3', now() - interval '20 days' FROM gen.fm m JOIN gen.u u ON u.n = m.user_n WHERE m.fam_n <= 220 AND m.pos % 4 = 0;
INSERT INTO family_owned (family_id, item, source_key, since) SELECT f.n, 'rozet-birlik', 'level:2', now() - interval '60 days' FROM gen.fam f WHERE f.n <= 2000;
INSERT INTO family_badges (family_id, kind, key, title, created_at) SELECT f.n, 'week', 'w' || (f.n % 30), 'Haftanın ailesi', now() - interval '30 days' FROM gen.fam f WHERE f.n <= 200;
INSERT INTO family_monument_seen (user_id, season, stage, seen_at) SELECT u.id, date_trunc('month', now())::date, 1, now() - interval '2 days' FROM gen.fm m JOIN gen.u u ON u.n = m.user_n WHERE m.fam_n <= 500;
INSERT INTO family_chest_opens (family_id, tier, abp, item, opened_by, opened_at) SELECT f.id, 1 + k % 4, 1000, NULL, f.leader, now() - (k % 60) * interval '1 day' FROM generate_series(1, 4000) k JOIN families f ON f.id = 1 + k % 500;
INSERT INTO family_chest_claims (user_id, week, chest, family_id, coins, ref, created_at)
SELECT u.id, date_trunc('week', now() - (k % 8) * interval '7 days')::date, 'bronz', m.fam_n, 100, gen.ref('fc' || u.n || '-' || k), now() - (k % 8) * interval '7 days'
  FROM gen.fm m JOIN gen.u u ON u.n = m.user_n CROSS JOIN generate_series(0, 3) k WHERE m.fam_n <= 220 ON CONFLICT DO NOTHING;
