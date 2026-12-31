// Ana panel › Ücretsiz verilen coin (owners, 21 Dec 2026: "uygulamada ücretsiz verdiğimiz toplam coinslerle ilgili
// maliyeti görebilmek için yönetim panelinde ana sayfaya bir kutucuk"): every coin the app gave without a payment, by
// where it came from, what it is worth and what became of it.
//
//   GET /api/admin/economy/free-coins?period=today|week|month|all   (admin)
//     → { period, from, to, value, totals, sources, play, items, days, test }
//
// What counts: every coin lot (wallet.mjs creditCoins, one lot per credit) on a channel nobody paid for, sorted by
// its ledger reason into sources:
//   gift (given away): Hoş geldin, Davet ödülü, Görev ödülü, Aile sandığı, other reward coins ('odul'), Oda roketi's
//                      coin prizes ('ugurlu', "Oda roketi …"), Rüzgâr Gülü's daily free turn ('ugurlu', ref wind:free:…), a purchase's first-buy and campaign extra coins ('bonus',
//                      'kampanya'; never a test or sandbox purchase's), the coins once handed out in
//                      rooms ('canta'); Tanıtım jetonu ('tanitim', jeton.mjs; what was taken back is not counted) with
//                      the treats once sent through the Coins Bank (TREAT_SQL)
//   play (won back):   Şanslı hediye's rewards ('ugurlu', "Şanslı ödülü …") and the API games' wins ('oyun'): paid
//                      for by the coins staked, so they stand apart, with those stakes beside them (`play`)
// Left out: coins bought (Google Play, App Store, web store, Coins Bank, wholesale stock and its reversal), coins
// changed from one's own diamonds (Çevir, bozdurma), the old balance ('legacy'), test coins, and a refund's coins
// (a lot with source_lot: the same coins given back, never new ones).
// Each lot says how much of it is still in the account (`left`, coin_lots.remaining) and what was spent (or taken
// back); the diamonds hosts got from it (diamond_locks.coin_lot, not reversed) are the part that can become cash.
// What it costs us (owners, 21 Dec 2026: "maliyeti yalnızca yayıncılara geçen elmas + bunlardan yansıyan bonuslar ve
// ajans kazancı"), in diamonds and at the diamond value (`cost`): those diamonds; the agency commission and BD share of
// each gift they came from, by the diamonds' share of the gift (agency_commissions, bd_ledger through the gift's
// income event); and the host's weekly bonus of that Turkey week, by the diamonds' share of what she earned then
// (host_bonuses, less what was taken back). Diamonds from a paid message or call have no gift event: no commission. The
// coins' list price (`tl`) stays beside it, as what they would have sold for.
// Free things that are not coins: Oda roketi's item prizes (`items.rocket`, at the shop's price for the days won) and
// Çantam's gifts (`items.backpack`: given, and sent on, at the gift's price; a send makes the gift's diamonds).
// Money: `value.coinTl` is Canlı ayarlar › Jeton değeri (TL for 1.000 coins: the packs' list price), `value.diamondTl`
// what 1.000 diamonds are worth (Canlı ayarlar › elmas değeri and kur). The Test hesapları (Canlı ayarlar › test_ids)
// are apart (`test`), never in the figures. Days are Turkey's; `week` starts on Monday. Read only.
import { HttpError, auth, db } from './core.mjs';
import { crewSql, notCrew } from './crew-rule.mjs';
import { SHOP } from './catalog.mjs';
import { giftOf } from './custom-gifts.mjs';
import { testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { shopItem } from './shop-items.mjs';
import { treatSale } from './treat-sales.mjs';

const TZ = 'Europe/Istanbul';
const DAY = `(date_trunc('day', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;
/** [from, to) as SQL; `all` from the first coin lot. */
export const FREE_PERIODS = Object.freeze({
  today: DAY,
  week: `(date_trunc('week', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`,
  month: `(date_trunc('month', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`,
  all: `coalesce((SELECT min(created_at) FROM coin_lots), now())`,
});
/** The daily trend's days at most (the window's `all` shows the latest ones). */
const MAX_DAYS = 92;

/** The sources in the order the panel shows them: key, label, group (gift: given away; play: a paid game's win). */
export const FREE_SOURCES = Object.freeze([
  ['welcome', 'Hoş geldin hediyesi', 'gift'],
  ['invite', 'Davet ödülü', 'gift'],
  ['task', 'Görev ödülü', 'gift'],
  ['family', 'Aile sandığı', 'gift'],
  ['rocket', 'Oda roketi', 'gift'],
  ['wheel', 'Rüzgâr Gülü ücretsiz turu', 'gift'],
  ['purchase', 'Alım hediyesi ve kampanya', 'gift'],
  ['promo', 'Tanıtım jetonu', 'gift'],
  ['room', 'Odada dağıtılan (eski)', 'gift'],
  ['reward', 'Diğer ödüller', 'gift'],
  ['lucky', 'Şanslı hediye ödülleri', 'play'],
  ['game', 'Oyun kazançları', 'play'],
]);
const FREE_CHANNELS = ['hosgeldin', 'davet', 'odul', 'ugurlu', 'bonus', 'kampanya', 'canta', 'oyun', 'tanitim'];

/** A lot's source, over `l` (coin_lots) and `g` (its ledger row). */
const SOURCE_SQL = `CASE
  WHEN l.channel = 'hosgeldin' OR g.reason LIKE 'Hoş geldin%' THEN 'welcome'
  WHEN l.channel = 'davet' OR g.reason LIKE 'Davet ödülü%' THEN 'invite'
  WHEN l.channel = 'odul' AND g.reason LIKE 'Görev ödülü%' THEN 'task'
  WHEN l.channel = 'odul' AND g.reason LIKE 'Aile sandığı%' THEN 'family'
  WHEN l.channel = 'ugurlu' AND g.reason LIKE 'Oda roketi%' THEN 'rocket'
  WHEN l.channel = 'ugurlu' AND l.ref LIKE 'wind:free:%' THEN 'wheel'
  WHEN l.channel = 'ugurlu' AND g.reason LIKE 'Şanslı%' THEN 'lucky'
  WHEN l.channel = 'oyun' THEN 'game'
  WHEN l.channel IN ('bonus', 'kampanya') THEN 'purchase'
  WHEN l.channel = 'canta' THEN 'room'
  WHEN l.channel IN ('tanitim', 'jeton_noktasi') THEN 'promo'
  ELSE 'reward' END`;

/**
 * Coins given to the staff through the Coins Bank before Tanıtım jetonu: the sale's booking went back as a treat
 * (treat-sales.mjs), so nobody paid. Only the sale's own lots, never one a later refund gave back.
 */
const TREAT_SQL = `(l.channel = 'jeton_noktasi' AND EXISTS (
         SELECT 1 FROM coin_transfers t
          WHERE t.id = l.transfer_id AND ${treatSale('t')} AND t.to_user = l.user_id AND l.ref = t.ref || '-in'))`;

/**
 * The free lots of [$2, now()) with their source, owner's test mark and the diamonds they made; $1 the Test hesapları's
 * app IDs.
 */
const LOTS = (from) => `
  WITH f AS MATERIALIZED (
    SELECT l.id, l.user_id, l.remaining,
           l.amount - CASE WHEN l.channel = 'tanitim' THEN coalesce((SELECT b.coins FROM coin_transfers b WHERE b.reverses = l.transfer_id), 0) ELSE 0 END AS amount,
           l.created_at, ${SOURCE_SQL} AS source,
           coalesce(u.public_no::text, '') = ANY($1::text[]) OR ${crewSql('u.id')} AS test
      FROM coin_lots l
      JOIN users u ON u.id = l.user_id
      LEFT JOIN ledger g ON g.user_id = l.user_id AND g.currency = 'coin' AND g.ref = l.ref AND g.amount > 0
      LEFT JOIN purchases p ON p.id = l.purchase_id
     WHERE ((l.channel = ANY('{${FREE_CHANNELS.join(',')}}'::text[]) AND l.source_lot IS NULL) OR ${TREAT_SQL})
       AND NOT (l.channel IN ('bonus', 'kampanya') AND (p.platform = 'test' OR coalesce(p.sandbox, false)))
       AND l.created_at >= ${from}),
  d AS (
    SELECT k.coin_lot, sum(k.amount) AS diamonds,
           sum(k.amount * coalesce((ac.agency_amount + ac.parent_amount + ac.transition_amount) / nullif(ac.base_diamonds, 0), 0)) AS agency,
           sum(k.amount * coalesce(bd.amount / nullif(ac.base_diamonds, 0), 0)) AS bd,
           sum(k.amount * coalesce(hb.rate, 0)) AS bonus
      FROM diamond_locks k
      JOIN f ON f.id = k.coin_lot
      LEFT JOIN income_events ie ON k.gift_event IS NOT NULL AND ie.source_ref = 'gift:' || k.gift_event
      LEFT JOIN agency_commissions ac ON ac.income_event_id = ie.id AND ac.reclaimed_at IS NULL
      LEFT JOIN LATERAL (SELECT sum(b.amount) AS amount FROM bd_ledger b WHERE b.commission_id = ac.id) bd ON true
      LEFT JOIN LATERAL (
        SELECT least(1, greatest(0, h.bonus - coalesce(h.reversed_amount, 0) - h.refund_taken)::numeric / nullif(h.earned, 0)) AS rate
          FROM host_bonuses h
         WHERE h.user_id = k.user_id AND h.week_start = date_trunc('week', k.created_at AT TIME ZONE '${TZ}')::date) hb ON true
     WHERE k.status = 'active' GROUP BY 1)
  `;

const n = (v) => Number(v ?? 0);
/** Coins at Canlı ayarlar' value: TL, two decimals. */
const tlOf = (coins, per1000) => Math.round(n(coins) * n(per1000) * 100 / 1000) / 100;

/**
 * What free coins cost us, from the diamonds they made and what those diamonds brought on (all in diamonds, four
 * decimals at most): { parts: { diamonds, agency, bd, bonus }, diamonds (their sum, rounded), tl, partsTl } at
 * `diamondTl` TL per 1.000 diamonds.
 */
export function costOf(parts, diamondTl) {
  const p = Object.fromEntries(['diamonds', 'agency', 'bd', 'bonus'].map((k) => [k, Math.round(n(parts[k]) * 10_000) / 10_000]));
  const total = p.diamonds + p.agency + p.bd + p.bonus;
  return {
    parts: p,
    diamonds: Math.round(total),
    tl: tlOf(total, diamondTl),
    partsTl: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, tlOf(v, diamondTl)])),
  };
}

/** What a free item is worth at the shop: its price, for the days won when the shop sells it for other days. */
export function itemValue(item, days) {
  if (!item || !(item.price > 0)) return 0;
  if (!item.days || !days || days === item.days) return item.price;
  return Math.round((item.price * days) / item.days);
}

/** What the tasks paid since `from` (a timestamp): { count, people, diamonds }, the Test hesapları (`ids`) left out. */
export async function taskCost(from, ids = []) {
  const x = (
    await db.query(
      `SELECT count(*)::int AS count, count(DISTINCT k.user_id)::int AS people, coalesce(sum(k.reward), 0) AS diamonds
         FROM host_task_claims k JOIN users u ON u.id = k.user_id
        WHERE k.created_at >= $1 AND NOT (coalesce(u.public_no::text, '') = ANY($2::text[])) AND ${notCrew('k.user_id')}`,
      [from, ids],
    )
  ).rows[0];
  return { count: x.count, people: x.people, diamonds: Number(x.diamonds) };
}

export const freeCoinRoutes = {
  async 'GET /api/admin/economy/free-coins'(req, url) {
    const me = await auth(req);
    if (me.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    const period = url.searchParams.get('period') ?? 'month';
    if (!Object.hasOwn(FREE_PERIODS, period)) throw new HttpError(400, 'Dönem today, week, month ya da all olmalı');
    const from = FREE_PERIODS[period];
    const s = live();
    const ids = testIdsOf(s.testIds) ?? [];
    const coinTl = n(s.coinValueTl);
    const diamondTl = Math.round((n(s.usdTry) * 1000 * 100) / (n(s.diamondsPerUsd) || 1000)) / 100;
    const range = (await db.query(`SELECT ${from} AS from_at, now() AS to_at`)).rows[0];
    const at = [ids, range.from_at];
    const lots = LOTS('$2');
    const [bySource, totals, days, test, play, rocketItems, backpack, hostTasks] = await Promise.all([
      db.query(
        `${lots} SELECT f.source, count(*) AS count, count(DISTINCT f.user_id) AS people, sum(f.amount) AS coins, sum(f.remaining) AS left_coins,
                coalesce(sum(d.diamonds), 0) AS diamonds, coalesce(sum(d.agency), 0) AS agency, coalesce(sum(d.bd), 0) AS bd, coalesce(sum(d.bonus), 0) AS bonus
           FROM f LEFT JOIN d ON d.coin_lot = f.id WHERE NOT f.test GROUP BY f.source`,
        at,
      ),
      db.query(
        `${lots} SELECT f.source IN ('lucky', 'game') AS play, count(DISTINCT f.user_id) AS people FROM f WHERE NOT f.test GROUP BY 1
          UNION ALL SELECT NULL, count(DISTINCT f.user_id) FROM f WHERE NOT f.test`,
        at,
      ),
      db.query(
        `${lots} SELECT (f.created_at AT TIME ZONE '${TZ}')::date::text AS day,
                coalesce(sum(f.amount) FILTER (WHERE f.source NOT IN ('lucky', 'game')), 0) AS gift,
                coalesce(sum(f.amount) FILTER (WHERE f.source IN ('lucky', 'game')), 0) AS play
           FROM f WHERE NOT f.test GROUP BY 1 ORDER BY 1 DESC LIMIT ${MAX_DAYS}`,
        at,
      ),
      db.query(`${lots} SELECT count(DISTINCT f.user_id) AS people, coalesce(sum(f.amount), 0) AS coins FROM f WHERE f.test`, at),
      db.query(
        `SELECT
           (SELECT coalesce(sum(x.cost), 0) FROM lucky_sends x JOIN users u ON u.id = x.user_id
             WHERE x.created_at >= $2 AND NOT (coalesce(u.public_no::text, '') = ANY($1::text[]))) AS lucky_stakes,
           (SELECT coalesce(sum(coalesce(t.cents, t.amount * 100)), 0) FROM game_wallet_tx t JOIN users u ON u.id = t.user_id
             WHERE t.kind = 'debit' AND t.state = 'ok' AND t.created_at >= $2 AND NOT (coalesce(u.public_no::text, '') = ANY($1::text[]))) AS game_stakes_cents`,
        at,
      ),
      db.query(
        `SELECT w.prize->>'sku' AS sku, (w.prize->>'days')::int AS days, count(*) AS count
           FROM room_rocket_wins w JOIN room_rocket_launches r ON r.id = w.launch_id JOIN users u ON u.id = w.user_id
          WHERE w.prize->>'kind' = 'item' AND w.outcome = 'paid' AND coalesce(r.paid_at, r.launched_at) >= $2
            AND NOT (coalesce(u.public_no::text, '') = ANY($1::text[]))
          GROUP BY 1, 2`,
        at,
      ),
      db.query(
        `SELECT m.gift_id, coalesce(sum(m.delta) FILTER (WHERE m.delta > 0), 0) AS given, coalesce(-sum(m.delta) FILTER (WHERE m.delta < 0), 0) AS sent,
                coalesce(sum(g.total) FILTER (WHERE m.delta < 0), 0) AS sent_coins
           FROM backpack_moves m JOIN users u ON u.id = m.user_id LEFT JOIN gift_events g ON g.id = m.gift_event
          WHERE m.created_at >= $2 AND NOT (coalesce(u.public_no::text, '') = ANY($1::text[]))
          GROUP BY 1`,
        at,
      ),
      taskCost(range.from_at, ids),
    ]);

    const rows = new Map(bySource.rows.map((r) => [r.source, r]));
    const sources = FREE_SOURCES.map(([key, label, group]) => {
      const r = rows.get(key);
      const coins = n(r?.coins);
      const left = n(r?.left_coins);
      const cost = costOf({ diamonds: n(r?.diamonds), agency: n(r?.agency), bd: n(r?.bd), bonus: n(r?.bonus) }, diamondTl);
      return { key, label, group, count: n(r?.count), people: n(r?.people), coins, left, spent: coins - left, diamonds: n(r?.diamonds), tl: tlOf(coins, coinTl), cost };
    });
    const sum = (list) => {
      const t = list.reduce((a, x) => ({ coins: a.coins + x.coins, left: a.left + x.left, spent: a.spent + x.spent, diamonds: a.diamonds + x.diamonds, count: a.count + x.count }), { coins: 0, left: 0, spent: 0, diamonds: 0, count: 0 });
      const cost = costOf(Object.fromEntries(['diamonds', 'agency', 'bd', 'bonus'].map((k) => [k, list.reduce((a, x) => a + x.cost.parts[k], 0)])), diamondTl);
      return { ...t, tl: tlOf(t.coins, coinTl), leftTl: tlOf(t.left, coinTl), spentTl: tlOf(t.spent, coinTl), diamondsTl: tlOf(t.diamonds, diamondTl), cost };
    };
    const people = new Map(totals.rows.map((r) => [r.play === null ? 'all' : r.play ? 'play' : 'gift', n(r.people)]));
    const gift = { ...sum(sources.filter((x) => x.group === 'gift')), people: people.get('gift') ?? 0 };
    const won = { ...sum(sources.filter((x) => x.group === 'play')), people: people.get('play') ?? 0 };
    const all = { ...sum(sources), people: people.get('all') ?? 0 };
    const p = play.rows[0];
    const stakes = { lucky: n(p.lucky_stakes), game: n(p.game_stakes_cents) / 100 };
    const lucky = sources.find((x) => x.key === 'lucky');
    const game = sources.find((x) => x.key === 'game');

    const rocket = rocketItems.rows.map((r) => {
      const item = shopItem(r.sku) ?? SHOP.get(r.sku);
      const each = itemValue(item, r.days);
      return { sku: r.sku, name: item?.name ?? r.sku, days: r.days, count: n(r.count), coins: each * n(r.count) };
    });
    const bag = backpack.rows.map((r) => {
      const g = giftOf(r.gift_id);
      return { giftId: r.gift_id, name: g?.name ?? r.gift_id, given: n(r.given), givenCoins: n(r.given) * n(g?.price), sent: n(r.sent), sentCoins: n(r.sent_coins) };
    });
    const itemsSum = (list, key) => list.reduce((a, x) => a + x[key], 0);
    const first = days.rows.length ? days.rows[days.rows.length - 1].day : null;
    return {
      period,
      from: range.from_at,
      to: range.to_at,
      value: { coinTl, diamondTl, coinTlSource: 'Canlı ayarlar › Jeton değeri', diamondTlSource: 'Canlı ayarlar › Elmas değeri ve kur' },
      totals: { gift, play: won, all },
      sources,
      play: {
        lucky: { won: lucky.coins, staked: stakes.lucky, net: stakes.lucky - lucky.coins },
        game: { won: game.coins, staked: stakes.game, net: Math.round((stakes.game - game.coins) * 100) / 100 },
      },
      items: {
        rocket: { count: itemsSum(rocket, 'count'), coins: itemsSum(rocket, 'coins'), tl: tlOf(itemsSum(rocket, 'coins'), coinTl), rows: rocket },
        backpack: { given: itemsSum(bag, 'given'), givenCoins: itemsSum(bag, 'givenCoins'), sent: itemsSum(bag, 'sent'), sentCoins: itemsSum(bag, 'sentCoins'), tl: tlOf(itemsSum(bag, 'givenCoins'), coinTl), rows: bag },
      },
      // Yayıncı görevleri (host-tasks.mjs): diamonds straight to the streamers, no coin behind them, so in no sum above.
      hostTasks: { ...hostTasks, tl: tlOf(hostTasks.diamonds, diamondTl) },
      days: days.rows.map((r) => ({ day: r.day, gift: n(r.gift), play: n(r.play) })),
      daysFrom: first,
      test: { people: n(test.rows[0].people), coins: n(test.rows[0].coins), ids: ids.length },
    };
  },
};
