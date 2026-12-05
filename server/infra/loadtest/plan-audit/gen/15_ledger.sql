SET synchronous_commit = off; SET work_mem = '1GB'; SET maintenance_work_mem = '1GB';
-- Ledger ids follow time; balance is each account's running sum per currency (never below 0, as the CHECK wants).
DROP TABLE IF EXISTS gen.lf;
CREATE UNLOGGED TABLE gen.lf AS
SELECT row_number() OVER (ORDER BY created_at, seq, user_id, currency) AS id, user_id, currency, amount,
       greatest(0, sum(amount) OVER (PARTITION BY user_id, currency ORDER BY created_at, seq, ref ROWS UNBOUNDED PRECEDING)) AS balance,
       reason, ref, counterparty, created_at, channel, actor, detail
  FROM gen.ls;
CREATE INDEX ON gen.lf (id);
ANALYZE gen.lf;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 0 AND id <= 1000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 1000000 AND id <= 2000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 2000000 AND id <= 3000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 3000000 AND id <= 4000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 4000000 AND id <= 5000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 5000000 AND id <= 6000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 6000000 AND id <= 7000000 ORDER BY id;
INSERT INTO ledger (id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail)
SELECT id, user_id, currency, amount, balance, reason, ref, counterparty, created_at, channel, actor, detail FROM gen.lf WHERE id > 7000000 AND id <= 8000000 ORDER BY id;
SELECT setval('ledger_id_seq', (SELECT max(id) FROM ledger));
-- Balances: coins = the open lots; diamonds = the diamond chain's last balance.
CREATE UNLOGGED TABLE gen.dbal AS SELECT DISTINCT ON (user_id) user_id, balance FROM gen.lf WHERE currency = 'diamond' ORDER BY user_id, id DESC;
CREATE UNLOGGED TABLE gen.cbal AS SELECT user_id, sum(remaining) AS coins FROM coin_lots WHERE remaining > 0 GROUP BY user_id;
UPDATE users u SET coins = coalesce(c.coins, 0), diamonds = coalesce(d.balance, 0)
  FROM gen.u g LEFT JOIN gen.cbal c ON c.user_id = g.id LEFT JOIN gen.dbal d ON d.user_id = g.id
 WHERE u.id = g.id AND (c.coins IS NOT NULL OR d.balance IS NOT NULL);
-- Kept Cömertlik/Yankı totals (points_tally) for accounts with 50+ ledger rows: the hottest were folded an hour ago, the rest a day ago.
INSERT INTO points_tally (user_id, upto, wealth, charm, refunded, rule)
SELECT x.user_id, x.upto, x.wealth, x.charm, coalesce(r.n, 0), 2
  FROM (SELECT user_id,
               CASE WHEN count(*) >= 10000 THEN max(id) FILTER (WHERE created_at < now() - interval '1 hour') ELSE max(id) FILTER (WHERE created_at < now() - interval '1 day') END AS upto,
               coalesce(sum(-amount) FILTER (WHERE currency = 'coin' AND amount < 0 AND reason !~ '^(Jeton Noktası satışı|İade:)'), 0) AS wealth,
               coalesce(sum(amount) FILTER (WHERE currency = 'diamond' AND counterparty IS NOT NULL AND counterparty <> user_id AND amount > 0), 0) AS charm
          FROM gen.lf GROUP BY user_id HAVING count(*) >= 50) x
  LEFT JOIN (SELECT user_id, count(*)::int AS n FROM coin_lots WHERE refunded_by IS NOT NULL GROUP BY user_id) r ON r.user_id = x.user_id
 WHERE x.upto IS NOT NULL;
-- Spending limits: every account that ever spent has its row (spent today's count); 2% set a daily limit.
INSERT INTO spend_limits (user_id, daily_limit, spent_day, spent, updated_at)
SELECT s.user_id, CASE WHEN gen.h(hashtext(s.user_id::text)) % 50 = 0 THEN 100000 END, s.day, s.spent, s.last
  FROM (SELECT user_id, (max(created_at) AT TIME ZONE 'Europe/Istanbul')::date AS day, max(created_at) AS last,
               0::bigint AS spent
          FROM gen.lf WHERE currency = 'coin' AND amount < 0 AND reason !~ '^(Jeton Noktası satışı|İade:)' GROUP BY user_id) s;
UPDATE spend_limits l SET spent = x.spent
  FROM (SELECT user_id, sum(-amount) AS spent FROM gen.lf WHERE currency = 'coin' AND amount < 0 AND reason !~ '^(Jeton Noktası satışı|İade:)' AND created_at > now() - interval '1 day' GROUP BY user_id) x
 WHERE x.user_id = l.user_id AND l.spent_day = (now() AT TIME ZONE 'Europe/Istanbul')::date;
