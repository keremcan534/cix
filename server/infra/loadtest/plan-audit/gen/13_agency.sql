SET synchronous_commit = off; SET work_mem = '512MB';
INSERT INTO agencies (id, code, name, parent_id, level, owner_id, status, pending_with, country, region, contact_name, contact_phone, contact_email, expected_streamers, description,
                      can_create_subs, ops_score, tier, created_by, created_at, approved_at, closed_at, activity, activity_at, level_key, level_week)
SELECT a.id, 'AG' || lpad(a.n::text, 4, '0'), 'Ajans ' || a.n, p.id, a.level, u.id, a.status, CASE WHEN a.status = 'pending' THEN 'center' END, 'Türkiye', 'Marmara', 'Yetkili ' || a.n,
       '+90555' || lpad(a.n::text, 7, '0'), 'ajans' || a.n || '@mail.com', 50, '', a.level = 1, 40 + a.n % 60, CASE WHEN a.n <= 20 THEN 'gold' WHEN a.n <= 100 THEN 'silver' ELSE 'bronze' END,
       u.id, a.created_at, CASE WHEN a.status IN ('approved','suspended','closed') THEN a.created_at + interval '1 day' END,
       CASE WHEN a.status = 'closed' THEN a.created_at + interval '30 days' END,
       CASE WHEN a.n <= 300 THEN 'active' ELSE 'candidate' END, CASE WHEN a.n <= 300 THEN now() - interval '1 day' END,
       CASE WHEN a.status = 'approved' THEN 'l' || (1 + a.n % 5) END, CASE WHEN a.status = 'approved' THEN date_trunc('week', now() - interval '1 week')::date END
  FROM gen.ag a JOIN gen.u u ON u.n = a.owner_n LEFT JOIN gen.ag p ON p.n = a.parent_n
 ORDER BY a.level, a.n;
INSERT INTO agency_parents (agency_id, parent_id, valid_from, valid_to, reason)
SELECT a.id, p.id, a.created_at, NULL, 'Kuruluş' FROM gen.ag a JOIN gen.ag p ON p.n = a.parent_n;
INSERT INTO agency_status_history (agency_id, from_status, to_status, actor_id, note, created_at)
SELECT a.id, NULL, 'pending', u.id, '', a.created_at FROM gen.ag a JOIN gen.u u ON u.n = a.owner_n
UNION ALL SELECT a.id, 'pending', a.status, (SELECT id FROM gen.u WHERE n = 4), '', a.created_at + interval '1 day' FROM gen.ag a WHERE a.status <> 'pending'
ORDER BY 6;
INSERT INTO agency_rates (agency_id, rate, parent_floor, tier, source, effective_from, reason, set_by, created_at)
SELECT a.id, CASE WHEN a.level = 1 THEN 0.12 ELSE 0.08 END, 0, NULL, 'default', a.created_at, '', NULL, a.created_at FROM gen.ag a
UNION ALL SELECT a.id, 0.10 + (a.n % 5) / 100.0, 0, 'silver', 'tier', a.created_at + interval '40 days', 'Haftalık değerlendirme', NULL, a.created_at + interval '40 days' FROM gen.ag a WHERE a.n <= 200
ORDER BY 6;
INSERT INTO agency_streamers (streamer_id, agency_id, method, contract, joined_at, ended_at, end_reason, created_by, invited_by)
SELECT u.id, a.id, m.method, CASE WHEN m.ended_at IS NULL AND gen.h(m.streamer_n) % 40 = 0 THEN 'pending' ELSE 'approved' END, m.joined_at, m.ended_at, m.end_reason, u.id, NULL
  FROM gen.am m JOIN gen.u u ON u.n = m.streamer_n JOIN gen.ag a ON a.n = m.agency_n ORDER BY m.joined_at;
-- Commissions for every income event earned inside an agency (agency_commissions + the agency's direct ledger row).
CREATE UNLOGGED TABLE gen.com AS
SELECT DISTINCT ON (ie.id) ie.id AS ie_id, ie.streamer_id, ie.source_type, ie.diamonds, ie.occurred_at, a.id AS agency_id, a.level, p.id AS parent_id,
       CASE WHEN a.level = 1 THEN 0.12 ELSE 0.08 END::numeric(6,4) AS rate
  FROM income_events ie JOIN gen.u su ON su.id = ie.streamer_id
  JOIN gen.am m ON m.streamer_n = su.n AND m.joined_at <= ie.occurred_at AND (m.ended_at IS NULL OR m.ended_at > ie.occurred_at)
  JOIN gen.ag a ON a.n = m.agency_n LEFT JOIN gen.ag p ON p.n = a.parent_n
 WHERE ie.calc_status = 'done'
 ORDER BY ie.id, m.joined_at DESC;
INSERT INTO agency_commissions (income_event_id, txn, streamer_id, agency_id, parent_agency_id, top_agency_id, chain, base_diamonds, income_type, pool_cap, total_rate, agency_rate, parent_rate,
                                transition_rate, agency_amount, parent_amount, transition_amount, currency, usd, period, rule_version, occurred_at, calculated_at, assistant_amount, penalty_rate, level_week)
SELECT c.ie_id, 'AKM-' || c.ie_id, c.streamer_id, c.agency_id, c.parent_id, coalesce(c.parent_id, c.agency_id),
       CASE WHEN c.parent_id IS NULL THEN ARRAY[c.agency_id] ELSE ARRAY[c.agency_id, c.parent_id] END, c.diamonds, c.source_type, 0.2000, c.rate, c.rate, 0, 0,
       round(c.diamonds * c.rate, 4), 0, 0, 'diamond', round(c.diamonds * c.rate / 1000.0, 6), to_char(c.occurred_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM'),
       'lv#0', c.occurred_at, c.occurred_at + interval '1 second', 0, 0, NULL
  FROM gen.com c ORDER BY c.occurred_at;
INSERT INTO agency_ledger (agency_id, kind, amount, rate, commission_id, period, created_at)
SELECT agency_id, 'direct', agency_amount, agency_rate, id, period, calculated_at FROM agency_commissions WHERE agency_amount <> 0 ORDER BY id;
-- Business developers on 30 agencies, and their share of those commissions.
INSERT INTO bd_assignments (bd_id, agency_id, assigned_by, assigned_at)
SELECT (SELECT id FROM gen.u WHERE n = 9 + a.n % 5), a.id, (SELECT id FROM gen.u WHERE n = 4), a.created_at FROM gen.ag a WHERE a.n BETWEEN 30 AND 59 AND a.status = 'approved';
INSERT INTO bd_ledger (bd_id, agency_id, commission_id, basis, rate, amount, period, created_at)
SELECT b.bd_id, c.agency_id, c.id, c.base_diamonds * 10000, 0.0100, round(c.base_diamonds * 100), c.period, c.calculated_at
  FROM agency_commissions c JOIN bd_assignments b ON b.agency_id = c.agency_id ORDER BY c.id;
-- Agency chat, notices, requests, audit, weekly levels, payouts, periods.
INSERT INTO agency_messages (agency_id, author, body, created_at)
SELECT a.id, u.id, (SELECT body FROM gen.body WHERE i = 1 + gen.h(k) % 20), now() - (gen.h(k * 3) % 100) * interval '1 day'
  FROM generate_series(1, 30000) k JOIN gen.ag a ON a.n = 1 + floor(450 * power((gen.h(k * 5) % 10000) / 10000.0, 2.5))::int JOIN gen.u u ON u.n = a.owner_n ORDER BY 4;
INSERT INTO agency_notices (agency_id, kind, title, body, created_at)
SELECT a.id, 'info', 'Ajans duyurusu', '', now() - (k % 100) * interval '1 day' FROM generate_series(1, 3000) k JOIN gen.ag a ON a.n = 1 + k % 500 ORDER BY 5;
INSERT INTO agency_requests (agency_id, user_id, kind, method, note, status, created_by, created_at, decided_by, decided_at)
SELECT a.id, u.id, 'join', (ARRAY['code','link','application'])[1 + k % 3], '', CASE WHEN k % 25 = 0 THEN 'pending' WHEN k % 3 = 0 THEN 'rejected' ELSE 'approved' END, u.id,
       now() - (gen.h(k) % 100) * interval '1 day', CASE WHEN k % 25 <> 0 THEN a.owner_id END, CASE WHEN k % 25 <> 0 THEN now() - (gen.h(k) % 100) * interval '1 day' + interval '1 day' END
  FROM generate_series(1, 8000) k JOIN agencies a ON a.code = 'AG' || lpad((1 + floor(450 * power((gen.h(k * 7) % 10000) / 10000.0, 2))::int)::text, 4, '0')
  JOIN gen.u u ON u.n = gen.pick((gen.h(k * 11) % 1000000) / 1000000.0, 1.5)
 WHERE a.status = 'approved'
ON CONFLICT DO NOTHING;
INSERT INTO agency_audit (actor_id, action, target_type, target_id, before, after, result, reason, created_at)
SELECT a.owner_id, (ARRAY['streamer.approve','streamer.remove','settings.save','payout.request'])[1 + k % 4], 'agency', a.id::text, NULL, NULL, 'ok', '', now() - (k % 100) * interval '1 day'
  FROM generate_series(1, 15000) k JOIN agencies a ON a.code = 'AG' || lpad((1 + k % 500)::text, 4, '0') ORDER BY 9;
INSERT INTO agency_level_runs (week_start, ran_at, done_at, agencies)
SELECT w::date, w + interval '7 days 1 hour', w + interval '7 days 1 hour 2 minutes', 450 FROM generate_series(date_trunc('week', now() - interval '14 weeks'), date_trunc('week', now() - interval '1 week'), interval '1 week') w;
INSERT INTO agency_level_weeks (agency_id, week_start, level_key, level_name, shown, rate, base, active, reason, settled_at)
SELECT a.id, r.week_start, 'l1', 'Seviye 1', true, 0.10, 0, 0, 'threshold', r.done_at
  FROM agencies a CROSS JOIN agency_level_runs r WHERE a.status = 'approved' AND a.created_at < r.week_start;
INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, status, requested_by, requested_at, approved_by, approved_at, paid_by, paid_at, payment_ref, note)
SELECT a.id, gen.ref('ap' || k), 1000 + k, 1 + k / 100.0, 'USD', CASE WHEN k > 1450 THEN 'pending' ELSE 'paid' END, a.owner_id, now() - (k % 90) * interval '1 day',
       CASE WHEN k <= 1450 THEN (SELECT id FROM gen.u WHERE n = 5) END, CASE WHEN k <= 1450 THEN now() - (k % 90) * interval '1 day' + interval '1 day' END,
       CASE WHEN k <= 1450 THEN (SELECT id FROM gen.u WHERE n = 5) END, CASE WHEN k <= 1450 THEN now() - (k % 90) * interval '1 day' + interval '2 days' END,
       CASE WHEN k <= 1450 THEN 'PAY-' || k END, ''
  FROM generate_series(1, 1500) k JOIN agencies a ON a.code = 'AG' || lpad((1 + k % 450)::text, 4, '0')
 WHERE a.status = 'approved' AND (k <= 1450 OR k % 450 <> 0);
DELETE FROM agency_payouts WHERE false;
INSERT INTO agency_payout_history (payout_id, from_status, to_status, actor_id, note, created_at)
SELECT id, NULL, 'pending', requested_by, '', requested_at FROM agency_payouts UNION ALL SELECT id, 'pending', 'paid', paid_by, '', paid_at FROM agency_payouts WHERE status = 'paid' ORDER BY 6;
INSERT INTO agency_periods (period, closed_at) SELECT to_char(m, 'YYYY-MM'), m + interval '1 month 2 days' FROM generate_series(date_trunc('month', now() - interval '4 months'), date_trunc('month', now() - interval '1 month'), interval '1 month') m;
INSERT INTO agency_tier_history (agency_id, from_tier, to_tier, from_rate, to_rate, effective_from, source, reason, created_at)
SELECT agency_id, NULL, 'silver', 0.08, rate, effective_from, 'engine', '', created_at FROM agency_rates WHERE source = 'tier';
INSERT INTO staff_assignments (user_id, agency_id, role_id, granted_by, granted_at)
SELECT a.owner_id, a.id, CASE WHEN a.level = 1 THEN 5 ELSE 6 END, (SELECT id FROM gen.u WHERE n = 4), a.created_at FROM agencies a WHERE a.status IN ('approved','suspended');
INSERT INTO staff_assignments (user_id, agency_id, role_id, granted_by, granted_at)
SELECT u.id, NULL, 1 + u.n % 4, (SELECT id FROM gen.u WHERE n = 4), u.created_at FROM gen.u u WHERE u.n BETWEEN 5 AND 28;
-- Weekly host bonuses.
INSERT INTO host_bonus_runs (week_start, ran_at, done_at, is_on, paid_by, people, diamonds, tiers)
SELECT w::date, w + interval '7 days 2 hours', w + interval '7 days 2 hours 1 minute', true, NULL, 300, 3000000, '[]'::jsonb FROM generate_series(date_trunc('week', now() - interval '14 weeks'), date_trunc('week', now() - interval '1 week'), interval '1 week') w;
INSERT INTO host_bonuses (user_id, week_start, kind, agency_id, earned, tier_from, bonus, ref, created_at)
SELECT u.id, r.week_start, CASE WHEN m.agency_n IS NOT NULL THEN 'agency' ELSE 'management' END, a.id, 100000 + gen.h(u.n) % 5000000, 100000, 1000 + gen.h(u.n * 3) % 50000,
       'hostbonus:' || r.week_start || ':' || u.n, r.done_at
  FROM host_bonus_runs r CROSS JOIN generate_series(101, 420) s JOIN gen.u u ON u.n = s
  LEFT JOIN LATERAL (SELECT agency_n FROM gen.am WHERE streamer_n = s AND ended_at IS NULL LIMIT 1) m ON true LEFT JOIN gen.ag a ON a.n = m.agency_n
 WHERE gen.h(s * 100 + extract(week FROM r.week_start)::int) % 100 < 70;
