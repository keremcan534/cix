SET synchronous_commit = off; SET work_mem = '256MB';
-- Sign-in identities: Google for many, e-mail for some (phone sign-ups have users.phone).
INSERT INTO auth_identities (provider, subject, user_id, email, created_at, last_used_at)
SELECT 'google', (100000000000000000000 + u.n::numeric * 7919)::text, u.id, 'user' || u.n || '@gmail.com', u.created_at, u.created_at + (now() - u.created_at) * 0.9
  FROM gen.u u JOIN users x ON x.id = u.id
 WHERE NOT u.deleted AND (x.phone IS NULL OR gen.h(u.n * 3) % 10 = 0) AND gen.h(u.n * 5) % 100 < 80;
INSERT INTO auth_identities (provider, subject, user_id, email, created_at, last_used_at)
SELECT 'email', 'user' || u.n || '@mail.com', u.id, 'user' || u.n || '@mail.com', u.created_at, u.created_at + (now() - u.created_at) * 0.8
  FROM gen.u u JOIN users x ON x.id = u.id
 WHERE NOT u.deleted AND x.phone IS NULL AND NOT EXISTS (SELECT 1 FROM auth_identities a WHERE a.user_id = u.id);

-- Devices: device n is user n's first phone; 200001.. are second phones; 30 phones (users 1001..1030) are shared by many accounts.
INSERT INTO device_registry (id, platform, install_hash, hardware_hash, keychain_hash, model, os_version, app_version, device_verification_status, risk_status, registration_status, first_seen_at, last_seen_at)
SELECT d.id, d.platform, gen.hex64('inst' || d.id),
       CASE WHEN d.platform = 'android' THEN md5('hw' || (CASE WHEN d.id > 200000 THEN d.id ELSE d.id END)) END,
       CASE WHEN d.platform = 'ios' THEN md5('kc' || d.id) END,
       CASE WHEN d.platform = 'ios' THEN 'iPhone ' || (11 + d.id % 6) ELSE (ARRAY['Samsung SM-A546E','Xiaomi Redmi Note 12','Samsung SM-S918B','Oppo A78','Huawei P30','Xiaomi 13T','Samsung SM-A155F','Realme C55'])[1 + (d.id % 8)::int] END,
       CASE WHEN d.platform = 'ios' THEN '17.' || d.id % 5 ELSE (11 + d.id % 4)::text END,
       '1.' || (20 + d.id % 15) || '.0',
       CASE WHEN d.id % 4 = 0 THEN 'verified' ELSE 'unverified' END,
       CASE WHEN d.id BETWEEN 1001 AND 1030 THEN 'shared' WHEN d.id % 97 = 0 THEN 'reinstalled' ELSE 'normal' END,
       'active', d.t0, d.t0 + (now() - d.t0) * 0.95
  FROM (SELECT n AS id, CASE WHEN gen.h(n * 11) % 100 < 85 THEN 'android' WHEN gen.h(n * 11) % 100 < 99 THEN 'ios' ELSE 'web' END AS platform, u.created_at AS t0
          FROM gen.u u
        UNION ALL
        SELECT 200000 + k, CASE WHEN k % 6 = 0 THEN 'ios' ELSE 'android' END, now() - (k % 300) * interval '1 day'
          FROM generate_series(1, 30000) k) d;
SELECT setval('device_registry_id_seq', 230000);

INSERT INTO device_accounts (device_id, user_id, first_seen_at, last_seen_at)
SELECT u.n, u.id, u.created_at, u.created_at + (now() - u.created_at) * 0.9 FROM gen.u u;
-- Second phones: 30.000 accounts (streamers and active users more often).
INSERT INTO device_accounts (device_id, user_id, first_seen_at, last_seen_at)
SELECT 200000 + k, u.id, now() - (k % 300) * interval '1 day', now() - (k % 30) * interval '1 day'
  FROM generate_series(1, 30000) k
  JOIN gen.u u ON u.n = CASE WHEN k <= 2000 THEN 101 + k % 550 ELSE gen.pick((gen.h(k) & 1048575) / 1048576.0, 2) END
ON CONFLICT DO NOTHING;
-- Shared phones: device 1001..1030 each used by 20..200 other accounts (multi-account farms).
INSERT INTO device_accounts (device_id, user_id, first_seen_at, last_seen_at)
SELECT d, u.id, u.created_at, u.created_at + interval '1 hour'
  FROM generate_series(1001, 1030) d
  CROSS JOIN LATERAL generate_series(1, 20 + (d - 1001) * 6) j
  JOIN gen.u u ON u.n = 1001 + (gen.h(d * 1000 + j) & 1048575) % 199000
ON CONFLICT DO NOTHING;

-- Sessions (30-day tokens; expired ones stay until sign-out): ~1.4 per account, many for heavy accounts.
INSERT INTO sessions (token_hash, user_id, created_at, expires_at, device, last_seen_at, device_id, scope)
SELECT gen.hex64('s' || u.n || '-' || k), u.id, t.c, t.c + interval '30 days',
       left(dr.model, 60), least(now(), t.c + (least(now(), t.c + interval '30 days') - t.c) * 0.7), dr.id, 'full'
  FROM gen.u u
  CROSS JOIN LATERAL generate_series(1, CASE WHEN u.deleted THEN 0
                                             WHEN u.n <= 650 THEN 8 + gen.h(u.n) % 25
                                             WHEN gen.h(u.n * 17) % 100 < 18 THEN 0
                                             WHEN gen.h(u.n * 17) % 100 < 70 THEN 1
                                             WHEN gen.h(u.n * 17) % 100 < 90 THEN 2 ELSE 4 END) k
  CROSS JOIN LATERAL (SELECT u.created_at + (now() - u.created_at) * sqrt((abs(gen.h(u.n * 100 + k)) % 10000) / 10000.0) AS c) t
  JOIN device_registry dr ON dr.id = u.n;

-- Push tokens: one per recently used session on a phone.
INSERT INTO push_tokens (token, user_id, platform, updated_at, kind, session_hash)
SELECT CASE WHEN dr.platform = 'ios' THEN 'ExponentPushToken[' || substr(s.token_hash, 1, 22) || ']' ELSE 'fcm:' || s.token_hash END,
       s.user_id, CASE WHEN dr.platform = 'web' THEN 'android' ELSE dr.platform END, s.last_seen_at,
       CASE WHEN dr.platform = 'ios' THEN 'expo' ELSE 'fcm' END, s.token_hash
  FROM sessions s JOIN device_registry dr ON dr.id = s.device_id
 WHERE s.expires_at > now() - interval '30 days';
