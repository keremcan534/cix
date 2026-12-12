// Money checks (docs/PARA_DENETIMI.md): read-only SQL over the wallet tables, which must always agree with each
// other. Pure: every function takes a pg client or pool and imports nothing, so the tests (after every test file,
// test/harness.mjs), the alerts (alerts.mjs money_mismatch, on the live server) and the admin route
// (GET /api/admin/money-check) run the same checks.
//
//   balance  users.coins / diamonds / game_coins = the balance on the account's last ledger row (0 without one):
//            no balance changed outside core.mjs move()
//   chain    each ledger row's balance = the account's previous balance in that currency + the row's amount: no row
//            missing, none written out of order
//   lots     users.coins = what is left in the account's coin lots (wallet.mjs): every coin has a source
//   moved    every coin row of the ledger names the lots it used (detail.lots), adding up to its amount
//   locks    the diamonds still locked (diamond_locks) are not more than the account's diamonds
//   gifts    every gift event paid its recipient its total in diamonds (ledger ref `{ref}-in`) and, when the sender
//            paid it in coins on the spot (Hediye), took exactly that from the sender (ref `{ref}`); a bond, Çantam
//            and the room hand-outs before 30 Nov 2026 (ref `bag:…`) paid the coins before, or not in coins
//   paid     every paid message or call minute (paid_events) took its coins from the payer and, when someone earns
//            it, gave them the same in diamonds
//   holds    every paid message that waited for an answer (message_holds) took its coins from the payer (`{ref}`);
//            once answered in time it paid the streamer as much (`{ref}-in`, and a paid_events row), once ended
//            without that it gave back what it says it did (`{ref}:iade`), and while it waits it did neither
//   album    every opened Özel albüm (private_album_unlocks, private-album.mjs) took its price from the viewer (`{ref}`)
//            and gave the streamer as much in diamonds (`{ref}-in`)
//   games    every API game call (game_wallet_tx, game-providers.mjs) moved what its row says, ref gp:<provider>:<txId>:
//            a bet took its game coins and coins (adding up to the bet), a win paid game coins only, a bet given back
//            returned what it says (never more than the bet); a bet marked given back has its rollback
//   gamecents  TingU's hundredths (migration 246): a bet's whole coins and what it did to game_cents add up to the bet
//            (amount × 100 − cent_leg = cents), a win's to the win (amount × 100 + cent_leg = cents), and every
//            account's game_cents = game_cents_base + the sum of its rows' cent_leg
//
// Escrow (money held, then paid on or given back): what a request took is what it holds, and it ends one way only.
//   withdrawals  every Para çek request (withdraw.mjs) took its diamonds from the owner (ledger ref = its ref); a
//            cancelled or rejected one gave them back once (`wd:<id>:return`), a pending or paid one never did; all the
//            owner's rows of the request (detail.withdrawal) add up to what it still holds (0 once given back)
//   bonds    every bond request that holds coins (bonds.mjs) took them from the requester (ref = its ref); once
//            accepted they became the gift (`bond:<id>-in`, no return), once refused, expired or withdrawn they came
//            back (`bond:<id>:iade`: all of it, or at most all when a store refund took part), and while it waits
//            neither happened. Bonds before 15 Nov 2026 used `bond-<id>-in` / `bond-<id>-iade`
//   payouts  every agency payout (agency.mjs) still pending, ready or paid has claimed agency_ledger rows of its own
//            agency adding up to its amount; a cancelled or rejected one has released them all
//   webstore every web store order (web-store.mjs) that was credited has one purchase row (platform web, its coins,
//            extra and sandbox, its buyer) and one coin row `web:<order id>` of coins + bonus coins, the purchase
//            refunded exactly when the order is; an order never credited (open, held, failed, expired, or refunded
//            while held) has neither
//
// `since` (a ledger id): only the accounts with a ledger row after it, and only those rows for `chain` and `moved`.
// 0 checks everything. The live server watches from migration 071 on (money_check_from); its earlier rows, the test
// server's past, are checked on request. A check returns at most EXAMPLES rows and the full count.
//
// `after` (a time, the hourly run; alerts.mjs): the checks that read history (`recent`: chain, moved and the event
// checks) read only the rows written or changed from then on, each against whatever older rows it needs; balance,
// lots and locks still read every watched account (one index lookup each, not its history). The ledger is
// append-only and an event's legs are written with it, so a row checked clean stays clean: the hourly run starts
// where the last clean run's moneyMark was. Without `after`, the whole watched part (once a day, ?all=1, the tests).
const EXAMPLES = 20;
/** core.mjs PLAN_PER_CALL, written out: this file imports nothing (test/plan-per-call.test.mjs keeps the two equal). */
const PLAN_PER_CALL = '/* plan per call */';
const BALANCE = `CASE c.currency WHEN 'coin' THEN u.coins WHEN 'diamond' THEN u.diamonds ELSE u.game_coins END`;
/**
 * The accounts to check: all of them, or those with a ledger row after $1. The account's newest row, one index
 * lookup per account (not a pass over the whole ledger after $1).
 */
const ACCOUNTS = `($1::bigint = 0 OR (SELECT max(x.id) FROM ledger x WHERE x.user_id = u.id) > $1)`;

export const MONEY_CHECKS = {
  balance: {
    message: (n) => `${n} hesapta bakiye kayıt defterindeki son bakiyeyle aynı değil`,
    sql: `SELECT u.id AS user_id, c.currency, ${BALANCE} AS balance, coalesce(l.balance, 0) AS ledger
            FROM users u CROSS JOIN (VALUES ('coin'), ('diamond'), ('game')) c(currency)
            LEFT JOIN LATERAL (SELECT x.balance FROM ledger x WHERE x.user_id = u.id AND x.currency = c.currency ORDER BY x.id DESC LIMIT 1) l ON true
           WHERE ${ACCOUNTS} AND ${BALANCE} <> coalesce(l.balance, 0)`,
  },
  chain: {
    message: (n) => `Kayıt defterinde ${n} satırın bakiyesi bir önceki satırla tutmuyor`,
    sql: `SELECT user_id, currency, id, amount, balance, prev, reason, ref FROM (
            SELECT user_id, currency, id, amount, balance, reason, ref,
                   coalesce(lag(balance) OVER (PARTITION BY user_id, currency ORDER BY id), 0) AS prev
              FROM ledger WHERE $1::bigint = 0 OR user_id IN (SELECT user_id FROM ledger WHERE id > $1)) x
           WHERE id > $1 AND balance - amount <> prev`,
    // Each new row against the account's row before it in that currency (index ledger_user_currency).
    recent: `SELECT l.user_id, l.currency, l.id, l.amount, l.balance, coalesce(p.balance, 0) AS prev, l.reason, l.ref
               FROM ledger l
               LEFT JOIN LATERAL (SELECT x.balance FROM ledger x WHERE x.user_id = l.user_id AND x.currency = l.currency AND x.id < l.id ORDER BY x.id DESC LIMIT 1) p ON true
              WHERE l.id > $1 AND l.created_at >= $2 AND l.balance - l.amount <> coalesce(p.balance, 0)`,
  },
  lots: {
    message: (n) => `${n} hesapta jeton bakiyesi jeton partilerinin toplamıyla aynı değil`,
    // Lots with nothing left add nothing: only the open ones are summed (index coin_lots_open).
    sql: `SELECT u.id AS user_id, u.coins, coalesce(l.s, 0) AS lots
            FROM users u LEFT JOIN (SELECT user_id, sum(remaining) AS s FROM coin_lots WHERE remaining > 0 GROUP BY 1) l ON l.user_id = u.id
           WHERE ${ACCOUNTS} AND u.coins <> coalesce(l.s, 0)`,
  },
  moved: {
    message: (n) => `Kayıt defterinde ${n} jeton satırı hangi partiden geldiğini yazmıyor ya da tutarı tutmuyor`,
    sql: (w = 'true') => `SELECT id, user_id, amount, reason, ref, detail->'lots' AS lots FROM ledger
           WHERE currency = 'coin' AND id > $1 AND ${w}
             AND CASE WHEN jsonb_typeof(detail->'lots') = 'array'
                      THEN (SELECT coalesce(sum((p->>'amount')::bigint), 0) FROM jsonb_array_elements(detail->'lots') p) <> abs(amount)
                      ELSE true END`,
  },
  locks: {
    message: (n) => `${n} hesapta kilitli elmas, hesaptaki elmastan fazla`,
    sql: `SELECT u.id AS user_id, u.diamonds, l.locked
            FROM users u JOIN (SELECT user_id, sum(amount) AS locked FROM diamond_locks
                                WHERE status = 'active' AND unlock_at > now() GROUP BY 1) l ON l.user_id = u.id
           WHERE ${ACCOUNTS} AND l.locked > u.diamonds AND u.deleted_at IS NULL`,
  },
  gifts: {
    message: (n) => `${n} hediyede gönderenden düşen jeton ya da alıcıya geçen elmas hediyenin tutarı değil`,
    sql: (w = `($1::bigint = 0 OR g.recipient IN (SELECT user_id FROM ledger WHERE id > $1) OR g.sender IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT g.id, g.sender, g.recipient, g.gift_id, g.total, g.ref, -s.amount AS paid, r.amount AS got
            FROM gift_events g
            LEFT JOIN ledger r ON r.user_id = g.recipient AND r.currency = 'diamond' AND r.ref = g.ref || '-in'
            LEFT JOIN ledger s ON s.user_id = g.sender AND s.currency = 'coin' AND s.ref = g.ref
           WHERE ${w}
             -- A free gift (total 0, a panel price of 0) moves nothing: it must have no leg at all.
             AND (g.total = 0 AND (r.id IS NOT NULL OR s.id IS NOT NULL)
                  OR g.total > 0 AND (r.amount IS DISTINCT FROM g.total
                  OR (g.ref NOT LIKE 'bond%' AND g.ref NOT LIKE 'bag:%' AND NOT EXISTS (SELECT 1 FROM backpack_moves m WHERE m.gift_event = g.id)
                      AND s.amount IS DISTINCT FROM -g.total)))`,
  },
  paid: {
    message: (n) => `${n} ücretli mesaj ya da arama dakikasında ödenen jeton ile kazanılan elmas tutmuyor`,
    sql: (w = `($1::bigint = 0 OR p.payer IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT p.id, p.kind, p.payer, p.earner, p.coins, p.ref, -s.amount AS paid, r.amount AS got
            FROM paid_events p
            LEFT JOIN ledger s ON s.user_id = p.payer AND s.currency = 'coin' AND s.ref = p.ref
            LEFT JOIN ledger r ON r.user_id = p.earner AND r.currency = 'diamond' AND r.ref = p.ref || '-in'
           WHERE ${w}
             AND (s.amount IS DISTINCT FROM -p.coins OR (p.earner IS NOT NULL AND r.amount IS DISTINCT FROM p.coins))`,
  },
  holds: {
    message: (n) => `${n} cevap bekleyen ücretli mesajda alınan, yayıncıya geçen ya da iade edilen jeton tutmuyor`,
    sql: (w = `($1::bigint = 0 OR h.payer IN (SELECT user_id FROM ledger WHERE id > $1) OR h.earner IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT h.message_id, h.payer, h.earner, h.coins, h.status, h.returned, -s.amount AS paid, r.amount AS got, b.amount AS back, p.coins AS event
            FROM message_holds h
            LEFT JOIN ledger s ON s.user_id = h.payer AND s.currency = 'coin' AND s.ref = h.ref
            LEFT JOIN ledger r ON r.user_id = h.earner AND r.currency = 'diamond' AND r.ref = h.ref || '-in'
            LEFT JOIN ledger b ON b.user_id = h.payer AND b.currency = 'coin' AND b.ref = h.ref || ':iade'
            LEFT JOIN paid_events p ON p.ref = h.ref
           WHERE ${w}
             AND (s.amount IS DISTINCT FROM -h.coins
                  OR (h.status = 'won' AND (r.amount IS DISTINCT FROM h.coins OR p.coins IS DISTINCT FROM h.coins OR b.amount IS NOT NULL))
                  OR (h.status IN ('expired', 'withdrawn') AND (r.amount IS NOT NULL OR p.coins IS NOT NULL OR coalesce(b.amount, 0) <> h.returned))
                  OR (h.status = 'expired' AND h.returned <> h.coins)
                  OR (h.status = 'pending' AND (r.amount IS NOT NULL OR b.amount IS NOT NULL OR p.coins IS NOT NULL)))`,
  },
  album: {
    message: (n) => `${n} özel albüm açışında ödenen jeton ile yayıncının aldığı elmas tutmuyor`,
    sql: (w = `($1::bigint = 0 OR a.viewer IN (SELECT user_id FROM ledger WHERE id > $1) OR a.owner IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT a.id, a.viewer, a.owner, a.coins, a.ref, -s.amount AS paid, r.amount AS got
            FROM private_album_unlocks a
            LEFT JOIN ledger s ON s.user_id = a.viewer AND s.currency = 'coin' AND s.ref = a.ref
            LEFT JOIN ledger r ON r.user_id = a.owner AND r.currency = 'diamond' AND r.ref = a.ref || '-in'
           WHERE ${w}
             AND (s.amount IS DISTINCT FROM -a.coins OR r.amount IS DISTINCT FROM a.coins)`,
  },
  games: {
    message: (n) => `${n} API oyunu işleminde düşülen ya da yazılan jeton kaydıyla tutmuyor`,
    sql: (w = `($1::bigint = 0 OR t.user_id IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT t.provider, t.tx_id, t.kind, t.state, t.amount, t.game_leg, t.coin_leg, g.amount AS game_row, c.amount AS coin_row
            FROM game_wallet_tx t
            LEFT JOIN ledger g ON g.user_id = t.user_id AND g.currency = 'game' AND g.ref = 'gp:' || t.provider || ':' || t.tx_id
            LEFT JOIN ledger c ON c.user_id = t.user_id AND c.currency = 'coin' AND c.ref = 'gp:' || t.provider || ':' || t.tx_id
           WHERE ${w} AND t.state <> 'tombstone'
             AND ((CASE WHEN t.kind = 'debit' THEN -t.game_leg ELSE t.game_leg END) <> coalesce(g.amount, 0)
                  OR (CASE WHEN t.kind = 'debit' THEN -t.coin_leg ELSE t.coin_leg END) <> coalesce(c.amount, 0)
                  OR t.game_leg + t.coin_leg <> t.amount
                  OR (t.kind = 'credit' AND t.coin_leg <> 0 AND t.game_leg <> 0)
                  OR (t.kind = 'rollback' AND t.amount > 0 AND NOT EXISTS (SELECT 1 FROM game_wallet_tx d WHERE d.provider = t.provider AND d.tx_id = t.ref_tx
                       AND d.kind = 'debit' AND d.state = 'rolled_back' AND d.user_id = t.user_id AND t.coin_leg <= d.coin_leg
                       AND (t.game_leg = d.game_leg OR (d.request ? 'cents' AND t.game_leg <= d.game_leg))))
                  OR (t.kind = 'debit' AND t.state = 'rolled_back' AND NOT EXISTS (SELECT 1 FROM game_wallet_tx r WHERE r.provider = t.provider AND r.ref_tx = t.tx_id AND r.kind = 'rollback')))`,
  },
  gamecents: {
    needsColumn: 'users.game_cents',
    message: (n) => `${n} hesapta oyun kuruşu oyun işlemleriyle tutmuyor`,
    sql: (w = `($1::bigint = 0 OR u.id IN (SELECT user_id FROM ledger WHERE id > $1) OR u.game_cents <> 0)`) => `SELECT u.id AS user_id, u.game_cents, u.game_cents_base, coalesce(x.legs, 0) AS legs, coalesce(x.bad, 0) AS bad_rows
            FROM users u
            LEFT JOIN LATERAL (SELECT sum(t.cent_leg) AS legs,
                                      count(*) FILTER (WHERE t.cents IS NOT NULL AND t.state <> 'tombstone' AND
                                        ((t.kind = 'debit' AND t.amount * 100 - t.cent_leg <> t.cents) OR (t.kind = 'credit' AND t.amount * 100 + t.cent_leg <> t.cents))) AS bad
                                 FROM game_wallet_tx t WHERE t.user_id = u.id) x ON true
           WHERE ${w} AND (u.game_cents <> 0 OR u.game_cents_base <> 0 OR x.legs IS NOT NULL)
             AND (u.game_cents <> u.game_cents_base + coalesce(x.legs, 0) OR coalesce(x.bad, 0) > 0)`,
  },
  withdrawals: {
    message: (n) => `${n} para çekme talebinde tutulan ya da geri verilen elmas talebin durumuyla tutmuyor`,
    // net: every diamond row of the owner that names the request (the take, the return, and any other by mistake),
    // read through the owner's own rows (index ledger_user_currency).
    sql: (w = `($1::bigint = 0 OR w.user_id IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT w.id, w.user_id, w.diamonds, w.status, -t.amount AS taken, b.amount AS back, coalesce(x.net, 0) AS net
            FROM withdrawals w
            LEFT JOIN ledger t ON t.user_id = w.user_id AND t.currency = 'diamond' AND t.ref = w.ref
            LEFT JOIN ledger b ON b.user_id = w.user_id AND b.currency = 'diamond' AND b.ref = 'wd:' || w.id || ':return'
            LEFT JOIN LATERAL (SELECT sum(l.amount) AS net FROM ledger l WHERE l.user_id = w.user_id AND l.currency = 'diamond' AND l.detail->>'withdrawal' = w.id::text) x ON true
           WHERE ${w}
             AND (t.amount IS DISTINCT FROM -w.diamonds
                  OR CASE WHEN w.status IN ('cancelled', 'rejected') THEN b.amount IS DISTINCT FROM w.diamonds OR coalesce(x.net, 0) <> 0
                          ELSE b.amount IS NOT NULL OR coalesce(x.net, 0) <> -w.diamonds END)`,
  },
  bonds: {
    message: (n) => `${n} bağ isteğinde tutulan jeton, hediyeye dönen ya da iade edilen tutar bağın durumuyla tutmuyor`,
    sql: (w = `($1::bigint = 0 OR b.a IN (SELECT user_id FROM ledger WHERE id > $1) OR b.b IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT b.id, b.a, b.b, b.kind, b.status, b.end_reason, b.held_coins, -t.amount AS held, r.amount AS back, g.amount AS got
            FROM bonds b
            LEFT JOIN ledger t ON t.user_id = b.a AND t.currency = 'coin' AND t.ref = b.ref
            LEFT JOIN LATERAL (SELECT sum(x.amount) AS amount FROM ledger x WHERE x.user_id = b.a AND x.currency = 'coin' AND x.ref IN ('bond:' || b.id || ':iade', 'bond-' || b.id || '-iade')) r ON true
            LEFT JOIN LATERAL (SELECT sum(x.amount) AS amount FROM ledger x WHERE x.user_id = b.b AND x.currency = 'diamond' AND x.ref IN ('bond:' || b.id || '-in', 'bond-' || b.id || '-in')) g ON true
           WHERE ${w}
             AND ((b.held_coins > 0 AND t.amount IS DISTINCT FROM -b.held_coins)
                  OR (b.held_coins = 0 AND t.amount IS NOT NULL)
                  OR (b.status = 'pending' AND (r.amount IS NOT NULL OR g.amount IS NOT NULL))
                  OR (b.status IN ('active', 'ended') AND (r.amount IS NOT NULL OR (b.held_coins > 0 AND g.amount IS DISTINCT FROM b.held_coins) OR (b.held_coins = 0 AND g.amount IS NOT NULL)))
                  OR (b.status IN ('refused', 'expired', 'withdrawn') AND (g.amount IS NOT NULL
                       OR CASE WHEN b.end_reason = 'refund' THEN coalesce(r.amount, 0) > b.held_coins ELSE coalesce(r.amount, 0) <> b.held_coins END)))`,
  },
  payouts: {
    message: (n) => `${n} ajans ödemesinin tutarı ayırdığı kazanç satırlarıyla tutmuyor`,
    // Not a wallet table: every payout is read (a handful a week), each with its rows (index agency_ledger_payout).
    sql: `SELECT p.id, p.agency_id, p.status, p.amount, coalesce(l.claimed, 0) AS claimed, coalesce(l.n, 0) AS claimed_rows, coalesce(l.other, 0) AS other_agency
            FROM agency_payouts p
            LEFT JOIN LATERAL (SELECT sum(x.amount) AS claimed, count(*) AS n, count(*) FILTER (WHERE x.agency_id <> p.agency_id) AS other FROM agency_ledger x WHERE x.payout_id = p.id) l ON true
           WHERE $1::bigint >= 0
             AND (coalesce(l.other, 0) <> 0
                  OR CASE WHEN p.status IN ('pending', 'ready', 'paid') THEN coalesce(l.claimed, 0) <> p.amount ELSE coalesce(l.n, 0) <> 0 END)`,
  },
  webstore: {
    // Its table came with migration 235: a database from before it (a test of an older migration) has nothing to check.
    needs: 'store_orders',
    message: (n) => `${n} web mağazası siparişinde yüklenen jeton satın alma kaydıyla ya da sipariş durumuyla tutmuyor`,
    sql: (w = `($1::bigint = 0 OR o.user_id IN (SELECT user_id FROM ledger WHERE id > $1))`) => `SELECT o.id, o.order_no, o.status, o.coins + o.bonus_coins AS want, l.amount AS credited, o.purchase_id,
                   p.coins AS p_coins, p.extra AS p_extra, p.status AS p_status
            FROM store_orders o
            LEFT JOIN ledger l ON l.user_id = o.user_id AND l.currency = 'coin' AND l.ref = 'web:' || o.id
            LEFT JOIN purchases p ON p.id = o.purchase_id
           WHERE ${w}
             AND ((o.status = 'credited' AND o.purchase_id IS NULL)
                  OR (o.purchase_id IS NULL AND l.id IS NOT NULL)
                  OR (o.purchase_id IS NOT NULL AND (o.status NOT IN ('credited', 'refunded', 'chargeback')
                       OR l.amount IS DISTINCT FROM o.coins + o.bonus_coins
                       OR p.user_id IS DISTINCT FROM o.user_id OR p.platform IS DISTINCT FROM 'web' OR p.coins <> o.coins OR p.extra <> o.bonus_coins OR p.sandbox <> o.sandbox
                       OR (o.status = 'credited') = (coalesce(p.status, '') = 'refunded'))))`,
  },
};

/**
 * The hourly run's rows of the checks written as sql(w): those written or changed from $2 on (moneyMark), each with
 * its legs whatever their age. `$1::bigint >= 0`: the run's parameters are (since, after); a row of the window is
 * after `since` anyway. PLAN_PER_CALL: a plan kept for no window in particular reads these far more slowly.
 */
const WINDOW = {
  moved: `${PLAN_PER_CALL} created_at >= $2`,
  gifts: `${PLAN_PER_CALL} $1::bigint >= 0 AND g.created_at >= $2`,
  paid: `${PLAN_PER_CALL} $1::bigint >= 0 AND p.created_at >= $2`,
  // A hold changes once more, when it is settled (settled_at); one still waiting is always read (they end in hours).
  holds: "$1::bigint >= 0 AND (coalesce(h.settled_at, h.delivered_at) >= $2 OR h.status = 'pending')",
  album: '$1::bigint >= 0 AND a.created_at >= $2',
  // updated_at: written with the row and again when its bet is given back (game-providers.mjs).
  games: '$1::bigint >= 0 AND t.updated_at >= $2',
  // A move below one coin writes no ledger row: an account holding some is always read, one that touched a game lately too.
  gamecents: '$1::bigint >= 0 AND (u.game_cents <> 0 OR u.id IN (SELECT user_id FROM game_wallet_tx WHERE updated_at >= $2))',
  // A request changes once more, when it ends (decided_at: cancelled, rejected or paid); an open one is always read.
  withdrawals: "$1::bigint >= 0 AND (w.status = 'pending' OR coalesce(w.decided_at, w.created_at) >= $2)",
  // A bond's money moves when it is asked, accepted or ends; one still waiting is always read (they end in days).
  bonds: "$1::bigint >= 0 AND (b.status = 'pending' OR greatest(b.created_at, b.accepted_at, b.ended_at) >= $2)",
  // An order changes with its status (updated_at); open and held ones are always read (they end in hours or days).
  webstore: "$1::bigint >= 0 AND (o.updated_at >= $2 OR o.status IN ('created', 'pending', 'held'))",
};
for (const [code, w] of Object.entries(WINDOW)) {
  const c = MONEY_CHECKS[code];
  c.recent = c.sql(w);
  c.sql = c.sql();
}

const plain = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'total').map(([k, v]) => [k, typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : v]));

/** The ledger id the live server's checks start after (migration 071); 0 before it ran. */
export async function moneyCheckFrom(q) {
  return (await moneyCheckState(q)).since;
}

/**
 * The live server's watch (migration 071, 192): `since` (ledger id), `windowFrom` (where the next hourly run starts;
 * null: never a clean run yet) and `fullAt` (the last clean run of the whole watched part).
 */
export async function moneyCheckState(q) {
  const r = await q.query('SELECT * FROM money_check_from WHERE id = 1').catch(() => ({ rows: [] }));
  const x = r.rows[0];
  return { since: Number(x?.ledger_id ?? 0), windowFrom: x?.window_from ?? null, fullAt: x?.full_at ?? null };
}

/**
 * Where a run starting now may hand over to the next one: every row it can't see yet belongs to a transaction still
 * open, and a row's time (created_at, settled_at, updated_at: now()) is its transaction's start, so it is not older
 * than the oldest transaction open in this database now. Less `marginMin` minutes for safety. Rows are written by
 * the API's own database user, whose transactions pg_stat_activity always shows it.
 */
export async function moneyMark(q, marginMin = 5) {
  const r = await q.query(
    `SELECT least(clock_timestamp(), (SELECT min(xact_start) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()))
            - make_interval(mins => $1) AS mark`,
    [marginMin],
  );
  return r.rows[0].mark;
}

/**
 * Runs the checks (all, or the names in `only`) on the accounts touched after ledger id `since` (0: everything)
 * and returns the problems: [{ code, message, count, rows }], empty when the money adds up. Read-only. `after` (a
 * time): the history checks read only what was written or changed from then on (see the top of this file).
 */
export async function checkMoney(q, { since = 0, after = null, only = Object.keys(MONEY_CHECKS) } = {}) {
  const out = [];
  for (const code of only) {
    const c = MONEY_CHECKS[code];
    if (c.needs && !(await q.query('SELECT to_regclass($1) AS t', [c.needs])).rows[0].t) continue;
    // needsColumn 'table.column': a check of a later migration's column, skipped on a database from before it.
    if (c.needsColumn && !(await q.query('SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2', c.needsColumn.split('.'))).rowCount) continue;
    const [sql, args] = after && c.recent ? [c.recent, [since, after]] : [c.sql, [since]];
    const r = await q.query(`SELECT x.*, count(*) OVER () AS total FROM (${sql}) x LIMIT ${EXAMPLES}`, args);
    if (!r.rowCount) continue;
    const count = Number(r.rows[0].total);
    out.push({ code, message: c.message(count), count, rows: r.rows.map(plain) });
  }
  return out;
}

/** One line per problem, then its examples: for logs and test failures. */
export const describeMoney = (problems) => problems.map((p) => `${p.code}: ${p.message}\n${p.rows.map((r) => `  ${JSON.stringify(r)}`).join('\n')}`).join('\n');
