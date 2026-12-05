SET synchronous_commit = off; SET work_mem = '512MB';
-- Etkinlikler (events): ~2.500 in open rooms; reservations pile on the busy rooms' events.
INSERT INTO events (room_id, owner_id, created_by, category, theme, title, description, rules, starts_at, ends_at, capacity, reservation, visibility, status, reviewed_by, reviewed_at,
                    submitted_at, started_at, ended_at, end_reason, created_at, updated_at)
SELECT r.id, o.id, o.id, (ARRAY['eglence','muzik','tanisma','yarisma','ozel-gun','aile','cift','diger'])[1 + k % 8], 'sade', 'Etkinlik ' || k, '', '', t.s, t.s + interval '2 hours',
       CASE WHEN k % 3 = 0 THEN 500 END, true, 'public',
       CASE WHEN t.s > now() AND k % 5 = 0 THEN 'review' WHEN k % 17 = 0 THEN 'rejected' WHEN k % 23 = 0 THEN 'cancelled' ELSE 'approved' END,
       (SELECT id FROM gen.u WHERE n = 9), t.s - interval '2 days', t.s - interval '3 days',
       CASE WHEN t.s + interval '2 hours' < now() AND k % 17 <> 0 AND k % 23 <> 0 THEN t.s END,
       CASE WHEN t.s + interval '2 hours' < now() AND k % 17 <> 0 AND k % 23 <> 0 THEN t.s + interval '2 hours' END,
       CASE WHEN t.s + interval '2 hours' < now() AND k % 17 <> 0 AND k % 23 <> 0 THEN 'time' END, t.s - interval '3 days', t.s - interval '2 days'
  FROM generate_series(1, 2500) k JOIN gen.r r ON r.n = 1 + floor(300 * power((gen.h(k) % 10000) / 10000.0, 2))::int JOIN gen.u o ON o.n = r.owner_n
  CROSS JOIN LATERAL (SELECT now() - interval '200 days' + k * interval '83 minutes' AS s) t
 ORDER BY t.s;
INSERT INTO event_reservations (event_id, user_id, status, created_at, updated_at, remind)
SELECT e.id, u.id, CASE WHEN e.ended_at IS NOT NULL THEN (CASE WHEN k % 3 = 0 THEN 'missed' ELSE 'attended' END) ELSE 'confirmed' END, e.starts_at - interval '1 day', e.starts_at - interval '1 day', true
  FROM events e JOIN gen.r r ON r.id = e.room_id
  CROSS JOIN LATERAL generate_series(1, CASE WHEN r.n <= 10 THEN 400 ELSE 10 + gen.h(e.id) % 40 END) k
  JOIN gen.u u ON u.n = gen.pick((gen.h(e.id * 10007 + k) % 1000000) / 1000000.0, 1.5)
 WHERE e.status = 'approved' ON CONFLICT DO NOTHING;
INSERT INTO event_participants (event_id, user_id, joined_at) SELECT event_id, user_id, created_at + interval '1 day' FROM event_reservations WHERE status = 'attended';
INSERT INTO event_log (event_id, actor, action, detail, created_at) SELECT id, owner_id, 'create', '{}'::jsonb, created_at FROM events UNION ALL SELECT id, reviewed_by, 'approve', '{}'::jsonb, reviewed_at FROM events WHERE status = 'approved' ORDER BY 5;
INSERT INTO event_reminders_sent (event_id, user_id, kind, starts_at, sent_at)
SELECT r.event_id, r.user_id, 'hour', e.starts_at, e.starts_at - interval '1 hour' FROM event_reservations r JOIN events e ON e.id = r.event_id WHERE e.starts_at < now();
-- Simple room events, polls and votes.
INSERT INTO room_events (room_id, creator, title, description, when_text, kind, created_at)
SELECT r.id, o.id, 'Sohbet akşamı', '', 'Bu akşam 21.00', 'Sohbet', now() - (k % 300) * interval '1 day'
  FROM generate_series(1, 3000) k JOIN gen.r r ON r.n = 1 + gen.h(k) % 300 JOIN gen.u o ON o.n = r.owner_n ORDER BY 7;
INSERT INTO room_event_going (event_id, user_id, created_at)
SELECT e.id, u.id, e.created_at + interval '1 hour' FROM room_events e CROSS JOIN LATERAL generate_series(1, 1 + gen.h(e.id) % 20) k JOIN gen.u u ON u.n = gen.pick((gen.h(e.id * 31 + k) % 1000000) / 1000000.0, 1.5)
ON CONFLICT DO NOTHING;
INSERT INTO room_polls (room_id, creator, question, options, live, ends_at, closed_at, closed_by, created_at)
SELECT r.id, o.id, 'Hangi şarkı çalsın?', ARRAY['Pop','Arabesk','Rock'], true, t.c + interval '10 minutes', t.c + interval '10 minutes', o.id, t.c
  FROM generate_series(1, 3000) k JOIN gen.r r ON r.n = 1 + floor(300 * power((gen.h(k) % 10000) / 10000.0, 2))::int JOIN gen.u o ON o.n = r.owner_n
  CROSS JOIN LATERAL (SELECT now() - interval '200 days' + k * interval '95 minutes' AS c) t ORDER BY t.c;
INSERT INTO room_poll_votes (poll_id, user_id, option, created_at)
SELECT p.id, u.id, gen.h(p.id + k) % 3, p.created_at + interval '1 minute' FROM room_polls p JOIN gen.r r ON r.id = p.room_id
  CROSS JOIN LATERAL generate_series(1, CASE WHEN r.n <= 10 THEN 300 ELSE 15 END) k JOIN gen.u u ON u.n = gen.pick((gen.h(p.id * 7919 + k) % 1000000) / 1000000.0, 1.5)
ON CONFLICT DO NOTHING;
-- PKs in busy rooms (~10k over the last 120 days) and the gifts sent during them.
INSERT INTO room_pks (room_id, mode, status, started_by, ref, duration_min, participants, red, blue, start_at, end_at, created_at, notice_at)
SELECT r.id, 'solo', 'done', o.id, gen.ref('pk' || k), 30, ARRAY[o.id], ARRAY[o.id], '{}', t.s, t.s + interval '30 minutes', t.s, t.s + interval '31 minutes'
  FROM generate_series(1, 10000) k JOIN gen.r r ON r.n = 1 + floor(100 * power((gen.h(k) % 10000) / 10000.0, 1.5))::int JOIN gen.u o ON o.n = r.owner_n
  CROSS JOIN LATERAL (SELECT now() - interval '120 days' + (gen.h(k * 3) % 10368000) * interval '1 second' AS s) t
 ORDER BY t.s;
INSERT INTO room_pk_gifts (pk_id, gift_event, sender, recipient, team, points, created_at)
SELECT p.id, g.id, g.sender, g.recipient, 'red', g.total, g.created_at
  FROM room_pks p CROSS JOIN LATERAL (SELECT id, sender, recipient, total, created_at FROM gift_events WHERE room = 'oda-' || p.room_id AND created_at >= p.start_at AND created_at < p.end_at AND total > 0) g
ON CONFLICT DO NOTHING;
-- Oda roketi: daily fuel in busy rooms, launches and prizes.
INSERT INTO room_rockets (room_id, day, fuel, launched, updated_at)
SELECT r.id, d::date, 100000 + gen.h(r.n * 1000 + extract(doy FROM d)::int) % 5000000, least(5, gen.h(r.n + extract(doy FROM d)::int) % 4), d + interval '23 hours'
  FROM gen.r r CROSS JOIN generate_series(current_date - 120, current_date, interval '1 day') d WHERE r.open AND r.n <= 150;
INSERT INTO room_rocket_fuel (room_id, day, level, user_id, coins, first_at)
SELECT k.room_id, k.day, 1, u.id, 1000 + gen.h(j) % 50000, k.day + interval '12 hours'
  FROM room_rockets k JOIN gen.r r ON r.id = k.room_id CROSS JOIN LATERAL generate_series(1, CASE WHEN r.n <= 10 THEN 40 ELSE 4 END) j
  JOIN gen.u u ON u.n = gen.pick((gen.h(r.n * 100003 + (k.day - date '2026-01-01') * 101 + j) % 1000000) / 1000000.0, 2)
ON CONFLICT DO NOTHING;
INSERT INTO room_rocket_launches (room_id, day, level, goal, prizes, launched_at, paid_at, winners)
SELECT room_id, day, 1, 100000, '[]'::jsonb, day + interval '20 hours', day + interval '20 hours 1 minute', 5 FROM room_rockets WHERE launched > 0 ORDER BY day;
INSERT INTO room_rocket_wins (launch_id, slot, user_id, prize, ref, outcome)
SELECT l.id, f.s, f.user_id, '{"coins": 1000}'::jsonb, 'rocket:' || l.id || ':' || f.s, 'paid'
  FROM room_rocket_launches l CROSS JOIN LATERAL (SELECT user_id, row_number() OVER (ORDER BY coins DESC) AS s FROM room_rocket_fuel f WHERE f.room_id = l.room_id AND f.day = l.day LIMIT 5) f;
-- Paid room animations, mic invites, notices to followers.
INSERT INTO room_animations (room, sender, animation_id, price, ref, created_at)
SELECT 'oda-' || r.id, u.id, 'anim' || (1 + k % 6), 500 + (k % 5) * 500, gen.ref('ra' || k), now() - interval '300 days' + k * interval '864 seconds'
  FROM generate_series(1, 30000) k JOIN gen.r r ON r.n = 1 + floor(300 * power((gen.h(k) % 10000) / 10000.0, 2))::int JOIN gen.u u ON u.n = gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 2.5) ORDER BY 6;
INSERT INTO room_mic_invites (room_id, from_user, to_user, seat, status, created_at, expires_at, answered_at)
SELECT r.id, o.id, u.id, 1 + k % 8, (ARRAY['accepted','declined','expired','accepted'])[1 + k % 4], t.c, t.c + interval '1 minute', t.c + interval '20 seconds'
  FROM generate_series(1, 30000) k JOIN gen.r r ON r.n = 1 + floor(300 * power((gen.h(k) % 10000) / 10000.0, 2))::int JOIN gen.u o ON o.n = r.owner_n
  JOIN gen.u u ON u.n = gen.pick((gen.h(k * 5) % 1000000) / 1000000.0, 2)
  CROSS JOIN LATERAL (SELECT now() - interval '100 days' + k * interval '288 seconds' AS c) t WHERE o.n <> u.n ORDER BY t.c;
INSERT INTO room_open_notices (owner_id, room_id, recipients, created_at)
SELECT o.id, r.id, 100 + gen.h(k) % 30000, now() - interval '200 days' + k * interval '864 seconds' FROM generate_series(1, 20000) k JOIN gen.r r ON r.n = 1 + floor(300 * power((gen.h(k) % 10000) / 10000.0, 1.5))::int JOIN gen.u o ON o.n = r.owner_n ORDER BY 4;
INSERT INTO room_follower_invites (owner_id, room_id, sent_by, recipients, created_at)
SELECT o.id, r.id, o.id, 100 + gen.h(k) % 30000, now() - interval '200 days' + k * interval '1728 seconds' FROM generate_series(1, 10000) k JOIN gen.r r ON r.n = 1 + floor(300 * power((gen.h(k) % 10000) / 10000.0, 1.5))::int JOIN gen.u o ON o.n = r.owner_n ORDER BY 5;

-- Koruma: a guardian for each pair a Koruma Kartı was sent between; points are the gifts since.
INSERT INTO guards (guardian, ward, points, started_at, first_day, gift_day, decayed_on, ended_at)
SELECT g.sender, g.recipient, coalesce((SELECT sum(x.total) FROM gift_events x WHERE x.sender = g.sender AND x.recipient = g.recipient AND x.created_at >= g.first), 0),
       g.first, (g.first AT TIME ZONE 'Europe/Istanbul')::date, (g.last AT TIME ZONE 'Europe/Istanbul')::date, NULL, NULL
  FROM (SELECT sender, recipient, min(created_at) AS first, max(created_at) AS last FROM gift_events WHERE gift_id = 'koruma' GROUP BY 1, 2) g;
-- Profil izleri: Kaka Şakası leaves a mark (6 hours), Temizlik Suyu clears it.
INSERT INTO profile_marks (user_id, from_user, kind, gift_id, gift_event_id, created_at, expires_at, cleared_at, cleared_by, clear_event_id, cleared_how)
SELECT g.recipient, g.sender, 'kaka', 'k1', g.id, g.created_at, g.created_at + interval '6 hours',
       CASE WHEN g.id % 4 = 0 AND g.created_at < now() - interval '6 hours' THEN g.created_at + interval '1 hour' END,
       CASE WHEN g.id % 4 = 0 AND g.created_at < now() - interval '6 hours' THEN g.recipient END, NULL,
       CASE WHEN g.id % 4 = 0 AND g.created_at < now() - interval '6 hours' THEN 'self' END
  FROM gift_events g WHERE g.gift_id = 'k1' ORDER BY g.id;

-- Levels and VIP.
INSERT INTO level_rewards (system, level, sku, days, created_at) VALUES ('wealth', 5, 'fr-neon', 7, now() - interval '300 days'), ('wealth', 10, 'en-sparkle', 30, now() - interval '300 days'), ('charm', 5, 'bb-candy', 7, now() - interval '300 days'), ('vip', 1, 'fr-ocean', 30, now() - interval '300 days');
INSERT INTO level_reward_claims (rule_id, user_id, given, at)
SELECT r.id, u.id, true, u.created_at + interval '20 days' FROM level_rewards r CROSS JOIN gen.u u WHERE NOT u.deleted AND gen.h(u.n * 7 + r.id) % 100 < 6 ON CONFLICT DO NOTHING;
INSERT INTO level_drops (user_id, system, from_level, to_level, points_before, points_after, idle_days, created_at)
SELECT u.id, (ARRAY['vip','wealth','charm'])[1 + k % 3], 5, 4, 100000, 80000, 30, now() - (k % 200) * interval '1 day'
  FROM generate_series(1, 20000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 1.5) WHERE NOT u.deleted;
INSERT INTO level_offsets (user_id, system, points) SELECT DISTINCT user_id, system, 20000 FROM level_drops WHERE system IN ('wealth','charm') ON CONFLICT DO NOTHING;
INSERT INTO vip_evaluations (user_id, period_start, eval_at, level_start, level_end, period_points, keep_points, result, level_after, misses, created_at)
SELECT x.id, m - interval '1 month', m, 3, 3, 100000, 68750, (ARRAY['kept','kept','upgraded','dropped','first'])[1 + gen.h(hashtext(x.id::text) + extract(month FROM m)::int) % 5], 3, 0, m
  FROM users x JOIN gen.u u ON u.id = x.id CROSS JOIN generate_series(date_trunc('month', now() - interval '10 months'), date_trunc('month', now()), interval '1 month') m
 WHERE x.svip_xp >= 25000 AND m > u.created_at + interval '1 month';
INSERT INTO vip_subscriptions (user_id, platform, product_id, store_ref, order_id, expires_at, auto_renewing, state, test, checked_at, created_at, updated_at)
SELECT x.id, 'android', 'vip_30d', 'tok-' || u.n, 'GPA.' || u.n, x.vip_sub_until, true, CASE WHEN x.vip_sub_until > now() THEN 'active' ELSE 'revoked' END, false, now() - interval '1 day', x.vip_sub_until - interval '30 days', now() - interval '1 day'
  FROM users x JOIN gen.u u ON u.id = x.id WHERE x.vip_sub_until IS NOT NULL;
-- Rütbe privileges used per day, events, room welcomes.
INSERT INTO rank_privilege_usage (user_id, privilege, period, used, updated_at)
SELECT u.id, (ARRAY['RANK_ROOM_WELCOME','RANK_KICK','RANK_HIDE_ENTRY'])[1 + k % 3], to_char(current_date - (k % 60), 'YYYY-MM-DD'), 1 + k % 5, now() - (k % 60) * interval '1 day'
  FROM generate_series(1, 60000) k JOIN gen.u u ON u.n = 601 + k % 50 + CASE WHEN k % 3 = 0 THEN 0 ELSE 0 END
ON CONFLICT DO NOTHING;
INSERT INTO rank_privilege_usage_events (user_id, privilege, period, op_id, amount, created_at)
SELECT user_id, privilege, period, 'op:' || md5(user_id::text || privilege || period), used, updated_at FROM rank_privilege_usage;
INSERT INTO rank_room_welcomes (owner_id, author_id, text, enabled, updated_at)
SELECT o.id, f.id, 'Hoş geldin patron!', true, now() - interval '10 days' FROM gen.r r JOIN gen.u o ON o.n = r.owner_n JOIN gen.u f ON f.n = 601 + r.n % 50 WHERE r.open ON CONFLICT DO NOTHING;
INSERT INTO rank_room_welcome_seen (owner_id, user_id, seen_at)
SELECT w.owner_id, u.id, now() - interval '1 day' FROM rank_room_welcomes w CROSS JOIN LATERAL generate_series(1, 150) k JOIN gen.u u ON u.n = gen.pick((gen.h(hashtext(w.owner_id::text) + k) % 1000000) / 1000000.0, 1.5)
ON CONFLICT DO NOTHING;

-- Çantam: gifts in the bag (call tasks fill it), sends from it.
INSERT INTO backpack_moves (user_id, gift_id, delta, source, ref, gift_event, created_at)
SELECT u.id, 'g' || (1 + k % 5), 1 + k % 3, 'call_task', 'task:' || k, NULL, now() - (k % 200) * interval '1 day'
  FROM generate_series(1, 60000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 2) ORDER BY 7;
INSERT INTO backpack_items (user_id, gift_id, count, updated_at)
SELECT user_id, gift_id, sum(delta), max(created_at) FROM backpack_moves GROUP BY 1, 2;
-- Automatic chat: streamers' templates, daily quotas, and one auto_sends row per automatic message.
INSERT INTO auto_templates (user_id, no, body, updated_at) SELECT u.id, k, 'Merhaba, odama beklerim 💕 (' || k || ')', now() - interval '30 days' FROM gen.u u CROSS JOIN generate_series(1, 10) k WHERE u.n BETWEEN 101 AND 600;
INSERT INTO auto_quota (user_id, day, kind, used)
SELECT u.id, d::date, (ARRAY['auto','quick'])[1 + gen.h(u.n + extract(doy FROM d)::int) % 2], 5 + gen.h(u.n * 7 + extract(doy FROM d)::int) % 200
  FROM gen.u u CROSS JOIN generate_series(current_date - 200, current_date, interval '1 day') d WHERE u.n BETWEEN 101 AND 600 AND gen.h(u.n * 1000 + extract(doy FROM d)::int) % 100 < 70
ON CONFLICT DO NOTHING;
INSERT INTO auto_sends (kind, sender, recipient, message_id, template_no, created_at, replied_at)
SELECT 'streamer', m.sender, m.recipient, m.id, m.template_no, m.created_at, CASE WHEN m.read_at IS NOT NULL AND m.id % 5 = 0 THEN m.read_at + interval '10 minutes' END
  FROM messages m WHERE m.source = 'auto_streamer' ORDER BY m.id;
INSERT INTO auto_sends (kind, sender, recipient, message_id, template_no, created_at)
SELECT 'opener', m.sender, m.recipient, m.id, NULL, m.created_at FROM messages m WHERE m.source = 'auto_opener' ORDER BY m.id;

-- Support, audit, identity checks, contact refusals, private albums.
INSERT INTO support_tickets (user_id, category, feedback, body, photos, status, ref, created_at, updated_at, closed_at, closed_by, ai)
SELECT u.id, (ARRAY['odeme','hesap','oda','diger'])[1 + k % 4], k % 10 = 0, 'Jeton yükledim ama hesabıma geçmedi, yardım eder misiniz?', '{}',
       CASE WHEN t.c > now() - interval '2 days' THEN 'open' WHEN k % 5 = 0 THEN 'answered' ELSE 'closed' END, gen.ref('st' || k), t.c, t.c + interval '1 day',
       CASE WHEN NOT (t.c > now() - interval '2 days') AND k % 5 <> 0 THEN t.c + interval '2 days' END, CASE WHEN NOT (t.c > now() - interval '2 days') AND k % 5 <> 0 THEN (SELECT id FROM gen.u WHERE n = 10) END, k % 3 = 0
  FROM generate_series(1, 30000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 3) % 1000000) / 1000000.0, 1.8)
  CROSS JOIN LATERAL (SELECT u.created_at + (now() - u.created_at) * sqrt((gen.h(k * 5) % 10000) / 10000.0) AS c) t WHERE NOT u.deleted ORDER BY t.c;
INSERT INTO support_messages (ticket_id, author, staff, body, created_at, ai)
SELECT t.id, t.user_id, false, t.body, t.created_at, false FROM support_tickets t
UNION ALL SELECT t.id, (SELECT id FROM gen.u WHERE n = 10), true, 'Merhaba, talebini inceledik.', t.created_at + interval '5 hours', false FROM support_tickets t WHERE t.status <> 'open'
ORDER BY 5;
INSERT INTO audit_events (actor, action, target, detail, ip, created_at)
SELECT CASE WHEN k % 3 = 0 THEN u.id ELSE (SELECT id FROM gen.u WHERE n = 4 + k % 5) END,
       (ARRAY['login','email_linked','profile_update','admin.user_view','admin.coins_load','admin.ban','gift.update','live_settings.save'])[1 + k % 8], u.id, '{}'::jsonb, '85.1.' || (k % 250) || '.1',
       now() - interval '390 days' + k * interval '168 seconds'
  FROM generate_series(1, 200000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 7) % 1000000) / 1000000.0, 1.5) ORDER BY 6;
INSERT INTO identity_checks (user_id, kind, status, provider, session_id, consent_version, consent_at, provider_status, created_at, decided_at, gender_estimate)
SELECT u.id, CASE WHEN u.n <= 600 THEN 'id' ELSE 'face' END, CASE WHEN x.woman_verified_at IS NOT NULL THEN 'approved' WHEN gen.h(u.n) % 3 = 0 THEN 'declined' ELSE 'expired' END, 'didit',
       'sess-' || u.n, 'v1', u.created_at + interval '1 day', 'Approved', u.created_at + interval '1 day', u.created_at + interval '1 day 1 hour', 'female'
  FROM gen.u u JOIN users x ON x.id = u.id WHERE u.gender = 'Kadın' AND NOT u.deleted AND (x.woman_verified_at IS NOT NULL OR gen.h(u.n * 3) % 4 = 0);
INSERT INTO contact_refusals (user_id, category, place, created_at)
SELECT u.id, (ARRAY['phone','instagram','telegram','link'])[1 + k % 4], (ARRAY['chat','room.title','moment','profile.bio'])[1 + k % 4], now() - (gen.h(k) % 180) * interval '1 day'
  FROM generate_series(1, 50000) k JOIN gen.u u ON u.n = gen.pick((gen.h(k * 11) % 1000000) / 1000000.0, 1.6) ORDER BY 4;
INSERT INTO private_album_photos (user_id, url, created_at)
SELECT u.id, '/media/album/' || u.id || '-' || k || '.jpg', u.created_at + k * interval '1 day' FROM gen.u u CROSS JOIN generate_series(1, 20) k WHERE u.n BETWEEN 101 AND 600 AND k <= 5 + u.n % 16;
INSERT INTO private_album_unlocks (viewer, owner, coins, ref, created_at)
SELECT v.id, o.id, 500, gen.ref('pa' || k), now() - (gen.h(k) % 300) * interval '1 day'
  FROM generate_series(1, 30000) k JOIN gen.u o ON o.n = 101 + floor(500 * power((gen.h(k * 3) % 10000) / 10000.0, 2))::int JOIN gen.u v ON v.n = gen.pick((gen.h(k * 5) % 1000000) / 1000000.0, 2)
 WHERE NOT v.deleted ON CONFLICT DO NOTHING;
INSERT INTO music_tracks (owner, title, url, seconds, size, created_at, artist)
SELECT u.id, 'Şarkı ' || k, '/media/music/' || k || '.mp3', 180 + k % 120, 3000000, now() - (k % 300) * interval '1 day', 'Sanatçı' FROM generate_series(1, 3000) k JOIN gen.u u ON u.n = 101 + k % 300;
INSERT INTO server_load (at, cpu, mem, tx_bytes, rx_bytes, voice, speakers, rooms, cores, mem_gb)
SELECT m, 40 + 30 * random(), 50 + 10 * random(), 1000000000, 800000000, 3000, 900, 200, 1, 6 FROM generate_series(date_trunc('minute', now() - interval '40 days'), date_trunc('minute', now() - interval '1 minute'), interval '1 minute') m;
INSERT INTO media_minutes (day, kind, seconds) SELECT d::date, k, 1000000 FROM generate_series(current_date - 390, current_date, interval '1 day') d CROSS JOIN unnest(ARRAY['room','speaker','call_voice','call_video']) k;
INSERT INTO otp_sends (target, ip, sent_at, channel) SELECT '+905' || lpad((k * 7919 % 1000000000)::text, 9, '0'), '85.1.1.' || (k % 250), now() - (k % 86400) * interval '1 second', 'sms' FROM generate_series(1, 20000) k;
INSERT INTO data_exports (user_id, last_at) SELECT u.id, now() - (u.n % 300) * interval '1 day' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 97) % 100 = 0;
INSERT INTO call_history_cleared (user_id, before_id, cleared_at) SELECT u.id, 1000 + u.n, now() - interval '5 days' FROM gen.u u WHERE NOT u.deleted AND gen.h(u.n * 89) % 200 = 0;
