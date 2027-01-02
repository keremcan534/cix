// Coin lots and diamond locks: where every coin came from, and when the diamonds it turns into may leave.
//
//   GET /api/wallet/earnings   → { diamonds, withdrawable, locked, lockDays, locks, verify }   (Gelir: çekilebilir / kilitli)
//   GET /api/wallet/coins      → { coins, channels, lots }                             (where my coins came from)
//
// A credit of coins writes one lot per source (store purchase, first-purchase gift, campaign gift, Jeton
// Noktası sale, wholesale, Çevir…) with its channel, date, supplier and lock. A spend takes coins from the
// account's open lots, store coins first (COIN_SPEND_ORDER=fifo: oldest first), and the ledger row says which
// lots it used.
// A gift turns each portion into the recipient's diamonds with that lot's lock: LOCK_DAYS_STORE for store coins (Google
// Play, App Store), LOCK_DAYS_JETON for Jeton Noktası coins. Both are 0 by default since 11 Dec 2026 (owners: "kilitli
// elmas olmasın herkes normal elmas görsün"): a gift's diamonds are free at once, and a store refund then takes back
// only the coins and the agency share; the diamonds it can't take are named in the refund alerts (alerts.mjs). Coins a Jeton Noktası passes on
// keep the longer lock of where the bank got them, so store coins can't be washed through a bank. Locked
// diamonds count in the balance but can't be exchanged, sold or withdrawn; a store refund inside the lock
// takes them back (jeton.mjs).
import { HttpError, PLAN_PER_CALL, auth, db, env, move } from './core.mjs';
import { earnBlocked, noteUnpaid, unpaidOf, unpaidSql, verifyOf } from './earning-rule.mjs';
import { assertUnderLimit, countSpent } from './spend-limit.mjs';
import { charmPointsOf as countedCharmOf } from './wealth-points.mjs';

const lockHoursFrom = (v, days) => {
  const n = Number(v ?? days);
  return Math.round((Number.isFinite(n) && n >= 0 && n <= 90 ? n : days) * 24);
};
export const LOCK_HOURS = {
  store: lockHoursFrom(env.LOCK_DAYS_STORE, 0),
  jeton: lockHoursFrom(env.LOCK_DAYS_JETON, 0),
  // Web store coins: the store lock unless LOCK_DAYS_WEB sets its own (never shorter).
  web: Math.max(lockHoursFrom(env.LOCK_DAYS_WEB, 0), lockHoursFrom(env.LOCK_DAYS_STORE, 0)),
};
const SPEND_ORDER = env.COIN_SPEND_ORDER === 'fifo' ? 'id' : 'lock_hours DESC, id';

/** Coin channels: the label people see and which lock diamonds bought with them get. */
export const CHANNELS = {
  google: { label: 'Google Play', lock: 'store' },
  apple: { label: 'App Store', lock: 'store' },
  // The web store's coins (web-store.mjs): a store purchase like Google Play's, with the same lock (LOCK_DAYS_WEB may
  // make it longer). The label is what the app shows as the coins' source.
  web: { label: 'Jeton satın alma', lock: 'web' },
  test: { label: 'Test satın alma', lock: 'store' },
  bonus: { label: 'İlk alım hediyesi', lock: 'store' },
  // The campaign's extra coins on a store purchase (Canlı ayarlar, live-settings.mjs); a refund takes them back.
  kampanya: { label: 'Kampanya hediyesi', lock: 'store' },
  legacy: { label: 'Önceki bakiye', lock: 'store' },
  // Shown in the app as the coins' source (Coins Bank since 29 Nov 2026; the channel's id stays).
  jeton_noktasi: { label: 'Coins Bank', lock: 'jeton' },
  toptan: { label: 'Toptan alım', lock: 'jeton' },
  bozdurma: { label: 'Elmas bozdurma', lock: 'jeton' },
  cevir: { label: 'Elmastan çevrildi', lock: 'jeton' },
  // Reward coins spent only in the shop (spendCoins `use`), so never gifted. Nothing gives them since 2 Jan 2027: the lots
  // people had became 'gorev' (migration 357).
  odul: { label: 'Ödül jetonu', lock: 'store' },
  // Hoş geldin jetonu (referrals.mjs): a normal coin since 11 Dec 2026 (owners: people should try gifts), spent anywhere.
  hosgeldin: { label: 'Hoş geldin jetonu', lock: 'store' },
  // Davet ödülü (referrals.mjs): a normal coin since 12 Dec 2026 (owners: like the welcome coins), spent anywhere.
  davet: { label: 'Davet ödülü', lock: 'store' },
  // Görev ödülü and Aile sandığı (call-log.mjs, family-more.mjs): normal coins since 2 Jan 2027 (owners: people were told
  // "only in the shop" when they gifted), spent anywhere; what they pay for never counts for Cömertlik.
  gorev: { label: 'Görev ve sandık ödülü', lock: 'store' },
  // Prize coins: Oda roketi's (room-rocket.mjs), Rüzgâr's daily free turn (wind.mjs) and Şanslı hediye's rewards (lucky.mjs; the id is theirs, older than
  // the rocket): spent like any coin; what they pay for never counts for Cömertlik. A neutral label: both show it.
  ugurlu: { label: 'Kazanılan ödül', lock: 'store' },
  // Tanıtım jetonu (jeton.mjs, POST /api/admin/jeton/promo): management's own free coins, spent anywhere; like every
  // coin nobody bought, what it pays for never counts for Cömertlik.
  tanitim: { label: 'Tanıtım jetonu', lock: 'store' },
  // An API game's win (game-providers.mjs credit): a normal coin since 12 Dec 2026 (owners: "kazandım hediye attım fark
  // yok"), spent anywhere; like every coin nobody bought, what it pays for never counts for Cömertlik.
  oyun: { label: 'Oyun kazancı', lock: 'store' },
  // Coins handed out in a room before 30 Nov 2026 (lots that still exist; nothing makes new ones): the store lock.
  canta: { label: 'Odada dağıtılan jeton', lock: 'store' },
  // Not a coin lot: a gift sent free from Çantam (backpack.mjs). Its diamonds lock as free coins' do.
  cantam: { label: 'Çanta hediyesi', lock: 'store' },
  // Not a coin lot: an agency assistant's share of the agency's commission (agency-lib.mjs settleAssistant).
  asistan: { label: 'Ajans asistanı payı', lock: 'store' },
  // Not a coin lot: the part of a weekly host bonus that gifts still refundable paid for (host-bonus.mjs).
  yayinci_bonus: { label: 'Haftalık yayıncı bonusu', lock: 'store' },
};
const lockOf = (channel) => LOCK_HOURS[CHANNELS[channel].lock];
/** One channel for a ledger row: the lots' channel, or "mixed" when it used several. */
const channelOf = (parts) => {
  const set = new Set(parts.map((p) => p.channel));
  return set.size === 1 ? [...set][0] : 'mixed';
};
const fmt = (n) => n.toLocaleString('tr-TR');

/**
 * Play money: coins nobody paid for. Test top-ups (ALLOW_TEST_TOPUP=1), test purchases and store sandbox
 * purchases (ALLOW_SANDBOX_PURCHASES=1) credit them on the 'test' channel. A server with either switch on runs
 * on play money, and none of its diamonds can ever be paid out (withdraw.mjs).
 */
export const PLAY_MONEY = env.ALLOW_TEST_TOPUP === '1' || env.ALLOW_SANDBOX_PURCHASES === '1';
/**
 * Most play coins one account gets per day: test top-ups and test or sandbox purchases together, the
 * first-purchase and campaign gifts included.
 */
export const TEST_DAILY = (() => {
  // A positive TEST_TOPUP_DAILY caps it; unset or 0 means no daily cap (the owner's choice while testing).
  // Test coins exist only while ALLOW_TEST_TOPUP=1, which the deploy turns off with TEST_MODE=0.
  const n = Number(env.TEST_TOPUP_DAILY ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : Infinity;
})();

/** Play coins credited to `userId` today (UTC day), the first-purchase and campaign gifts of test purchases included. */
export async function playCoinsToday(c, userId) {
  const r = await c.query(
    `SELECT coalesce(sum(l.amount), 0) AS n FROM coin_lots l LEFT JOIN purchases p ON p.id = l.purchase_id
      WHERE l.user_id = $1 AND l.created_at > date_trunc('day', now())
        AND (l.channel = 'test' OR (l.channel IN ('bonus', 'kampanya') AND (p.platform = 'test' OR p.sandbox)))`,
    [userId],
  );
  return Number(r.rows[0].n);
}

/**
 * Whether this database ever held play money. Coins and diamonds are fungible: gifts, Çevir and Jeton Noktası
 * mix them, so a diamond can't be traced back to the coins that paid for it. One play coin anywhere means no
 * diamond here is provably real money, so no withdrawal may be paid.
 */
export async function everHadPlayMoney(c) {
  const r = await c.query(
    `SELECT EXISTS (SELECT 1 FROM coin_lots WHERE channel = 'test')
         OR EXISTS (SELECT 1 FROM purchases WHERE platform = 'test' OR sandbox)
         OR EXISTS (SELECT 1 FROM ledger WHERE currency = 'coin' AND reason = 'Test yüklemesi') AS play`,
  );
  return r.rows[0].play;
}

/**
 * Credits coins from `portions` ([{ channel, amount, lockHours?, purchaseId?, transferId?, sourceLot?,
 * sourceUser? }]): one lot each and one ledger row. A portion's lock is its channel's, or longer if given.
 */
export async function creditCoins(c, userId, portions, reason, ref, counterparty = null, { actor = null, detail = {} } = {}) {
  const lots = [];
  for (const p of portions) {
    if (!(p.amount > 0)) continue;
    const lockHours = Math.max(lockOf(p.channel), p.lockHours ?? 0);
    const r = await c.query(
      'INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, purchase_id, transfer_id, source_lot, source_user, ref) VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [userId, p.channel, p.amount, lockHours, p.purchaseId ?? null, p.transferId ?? null, p.sourceLot ?? null, p.sourceUser ?? null, ref],
    );
    lots.push({ lot: Number(r.rows[0].id), channel: p.channel, amount: p.amount, lockHours });
  }
  const total = lots.reduce((s, l) => s + l.amount, 0);
  await move(c, userId, 'coin', total, reason, ref, counterparty, { channel: channelOf(lots), actor, detail: { ...detail, lots } });
  return lots;
}

/** The account's coins without its reward coins ('odul'): what may pay for anything outside the shop. */
export async function paidCoins(c, userId) {
  const r = await c.query(
    `SELECT u.coins - coalesce((SELECT sum(remaining) FROM coin_lots WHERE user_id = u.id AND channel = 'odul' AND remaining > 0), 0) AS n FROM users u WHERE u.id = $1`,
    [userId],
  );
  return Number(r.rows[0].n);
}

/**
 * Spends coins from the account's open lots and writes the ledger row; returns the portions used ({ lot,
 * channel, amount, lockHours }). The account row must be locked. A short balance is a 409 and changes nothing.
 * `use`: 'paid' (the default: gifts, bonds, Jeton Noktası) never touches reward coins; 'items' (the
 * shop only) spends them first. The check runs before the lot-less shortfall, so reward coins can never pass as
 * 'legacy' coins. `capped`: the person's daily spending limit holds (spend-limit.mjs, 409 code daily_limit); only a
 * Jeton Noktası sale passes false.
 */
export async function spendCoins(c, userId, amount, reason, ref, counterparty = null, { actor = null, detail = {}, use = 'paid', capped = true } = {}) {
  if (use === 'paid' && (await paidCoins(c, userId)) < amount) {
    const all = Number((await c.query('SELECT coins FROM users WHERE id = $1', [userId])).rows[0].coins);
    throw all >= amount
      ? Object.assign(new HttpError(409, 'Ödül jetonları sadece mağazada kullanılır'), { extra: { code: 'reward_coins_only' } })
      : Object.assign(new HttpError(409, 'Yetersiz jeton'), { extra: { code: 'insufficient' } });
  }
  // Before anything moves, so a refusal changes nothing and the caller's transaction may go on.
  if (capped) await assertUnderLimit(c, userId, amount);
  const skip = use === 'paid' ? "AND channel <> 'odul'" : '';
  const order = use === 'items' ? `(channel = 'odul') DESC, ${SPEND_ORDER}` : SPEND_ORDER;
  const open = await c.query(`SELECT id, channel, remaining, lock_hours FROM coin_lots WHERE user_id = $1 AND remaining > 0 ${skip} ORDER BY ${order} FOR UPDATE`, [userId]);
  const parts = [];
  let left = amount;
  for (const l of open.rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(l.remaining));
    await c.query('UPDATE coin_lots SET remaining = remaining - $2 WHERE id = $1', [l.id, take]);
    parts.push({ lot: Number(l.id), channel: l.channel, amount: take, lockHours: l.lock_hours });
    left -= take;
  }
  // Coins with no lot (credited around creditCoins): their source is unknown, so the store lock.
  if (left > 0) parts.push({ lot: null, channel: 'legacy', amount: left, lockHours: LOCK_HOURS.store });
  await move(c, userId, 'coin', -amount, reason, ref, counterparty, { channel: channelOf(parts), actor, detail: { ...detail, lots: parts } });
  if (capped) await countSpent(c, userId, amount);
  if (left > 0) console.error(`coin lots short for ${userId}: ${left} coins without a lot`);
  return parts;
}

/**
 * A gift: the sender's coins become the recipient's diamonds 1 to 1, each portion locked by the channel of
 * the coins that paid for it. Both account rows must be locked.
 */
export async function giftCoins(c, { sender, recipient, total, label, ref, giftEvent = null, income }) {
  const what = label ? `: ${label}` : '';
  const parts = await spendCoins(c, sender, total, `Hediye gönderildi${what}`, ref, recipient, { detail: giftEvent ? { gift: giftEvent } : {} });
  return giftDiamonds(c, { sender, recipient, parts, total, label, ref, giftEvent, income });
}

/**
 * The recipient's half of a gift: diamonds for coins already taken from the sender (`parts`, from spendCoins),
 * each portion locked by its channel. A bond gift (bonds.mjs) takes the coins when it is asked and pays them
 * here when it is accepted. The recipient's row must be locked.
 * An unverified streamer's earning is not written (earning-rule.mjs): a record instead of the diamonds, under `income`,
 * the source_ref recordIncome is then called with (a gift's by default). Returns whether the diamonds were written.
 */
export async function giftDiamonds(c, { sender, recipient, parts, total, label, ref, giftEvent = null, reason = null, income = giftEvent ? `gift:${giftEvent}` : null }) {
  if (!income) throw new Error('giftDiamonds: income');
  if (total > 0 && (await earnBlocked(c, recipient))) {
    await noteUnpaid(c, { userId: recipient, payer: sender, amount: total, ref, income, parts });
    return false;
  }
  const what = label ? `: ${label}` : '';
  const locks = [];
  for (const p of parts) {
    const r = await c.query(
      `INSERT INTO diamond_locks (user_id, sender, amount, channel, unlock_at, gift_event, coin_lot, ref)
       VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5::int), $6, $7, $8) RETURNING id, unlock_at`,
      [recipient, sender, p.amount, p.channel, p.lockHours, giftEvent, p.lot, ref],
    );
    locks.push({ lock: Number(r.rows[0].id), channel: p.channel, amount: p.amount, unlockAt: r.rows[0].unlock_at });
  }
  await move(c, recipient, 'diamond', total, reason ?? `Hediye alındı${what}`, `${ref}-in`, sender, { channel: channelOf(parts), detail: { ...(giftEvent && { gift: giftEvent }), locks } });
  return true;
}

/**
 * Yankı points (app/src/data/charm.ts CHARM_XP): the diamonds others gave this person in gifts, less what a refund
 * took back ("İade: …"). Only giftDiamonds credits diamonds with a counterparty.
 */
export async function charmPoints(c, userId) {
  return (await charmPointsOf(c, [userId])).get(userId) ?? 0;
}

/**
 * charmPoints of many people in one query (other people's levels in lists, profiles.mjs): id → points. Counted with
 * Cömertlik as running totals (wealth-points.mjs levelPointsOf, COUNTED_CHARM), less level drops.
 */
export const charmPointsOf = (c, ids) => countedCharmOf(c, ids);

/**
 * An account's diamonds: all of them, those still locked, and those that may leave. A fine's debt (users.fine_debt,
 * streamer-penalty.mjs) holds back that many of the unlocked ones: they may not leave until settleFineDebt takes them.
 */
export async function diamondState(c, userId) {
  const r = await c.query(
    `SELECT u.diamonds, u.fine_debt,
            coalesce((SELECT sum(d.amount) FROM diamond_locks d WHERE d.user_id = u.id AND d.status = 'active' AND d.unlock_at > now()), 0) AS locked
       FROM users u WHERE u.id = $1`,
    [userId],
  );
  const diamonds = Number(r.rows[0].diamonds);
  const locked = Math.min(diamonds, Number(r.rows[0].locked));
  const debt = Number(r.rows[0].fine_debt);
  return { diamonds, locked, withdrawable: Math.max(0, diamonds - locked - debt), debt };
}

export const FINE_PAID_REASON = 'Ceza borcu ödendi';

/**
 * Pays a fine's debt with the diamonds that may leave (never locked ones: they answer a gift's store refund). The
 * account row must be locked. Once per call it writes one ledger row (`ceza-borcu:<n>`, n = the debt before, so a
 * second call with nothing new writes nothing). Returns the diamonds taken.
 */
export async function settleFineDebt(c, userId) {
  const r = await c.query(
    `SELECT u.diamonds, u.fine_debt,
            coalesce((SELECT sum(d.amount) FROM diamond_locks d WHERE d.user_id = u.id AND d.status = 'active' AND d.unlock_at > now()), 0) AS locked
       FROM users u WHERE u.id = $1`,
    [userId],
  );
  const debt = Number(r.rows[0]?.fine_debt ?? 0);
  if (!debt) return 0;
  const free = Number(r.rows[0].diamonds) - Math.min(Number(r.rows[0].diamonds), Number(r.rows[0].locked));
  const take = Math.min(debt, free);
  if (take <= 0) return 0;
  await c.query('UPDATE users SET fine_debt = fine_debt - $2 WHERE id = $1', [userId, take]);
  const n = (await c.query("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND channel = 'ceza'", [userId])).rows[0].n;
  await move(c, userId, 'diamond', -take, FINE_PAID_REASON, `ceza-borcu:${n + 1}`, null, { channel: 'ceza', detail: { debtBefore: debt, debtAfter: debt - take } });
  return take;
}

/** Takes unlocked diamonds (Çevir, Jeton Noktası sale, withdrawal). The account row must be locked. */
export async function spendDiamonds(c, userId, amount, reason, ref, counterparty = null, extra = {}) {
  await settleFineDebt(c, userId);
  const s = await diamondState(c, userId);
  if (amount > s.withdrawable) {
    if (s.debt > 0)
      throw Object.assign(new HttpError(409, `Ceza borcun var: ${fmt(s.debt)} elmas. Gelen elmasların önce bu borcu kapatır; borç bitince yeniden kullanabilirsin.`), {
        extra: { code: 'fine_debt', debt: s.debt },
      });
    throw new HttpError(409, amount <= s.diamonds ? `${fmt(s.locked)} elmasın kilidi henüz açılmadı; çekilebilir bakiyen ${fmt(s.withdrawable)} elmas` : 'Bakiye yetersiz');
  }
  await move(c, userId, 'diamond', -amount, reason, ref, counterparty, extra);
  return s;
}

const days = (h) => h / 24;

export const walletRoutes = {
  async 'GET /api/wallet/earnings'(req) {
    const u = await auth(req);
    const s = await diamondState(db, u.id);
    const r = await db.query(
      `SELECT d.id, d.amount, d.channel, d.unlock_at, d.created_at, d.sender, s.name AS sender_name, s.avatar_url AS sender_avatar, g.gift_id, g.count
         FROM diamond_locks d LEFT JOIN users s ON s.id = d.sender LEFT JOIN gift_events g ON g.id = d.gift_event
        WHERE d.user_id = $1 AND d.status = 'active' AND d.unlock_at > now()
        ORDER BY d.unlock_at, d.id LIMIT 100`,
      [u.id],
    );
    // Cinsiyet doğrulaması (earning-rule.mjs): what the card on Gelir and Yayıncı Merkezi says; null: no card.
    const verify = await verifyOf(db, u.id);
    return {
      ...s,
      verify: verify && { ...verify, ...(await unpaidOf(db, u.id)) },
      lockDays: { store: days(LOCK_HOURS.store), jeton: days(LOCK_HOURS.jeton) },
      locks: r.rows.map((x) => ({
        id: Number(x.id),
        amount: Number(x.amount),
        channel: x.channel,
        channelLabel: CHANNELS[x.channel]?.label ?? 'Karışık',
        unlockAt: x.unlock_at,
        createdAt: x.created_at,
        from: x.sender ? { id: x.sender, name: x.sender_name, avatarUrl: x.sender_avatar ?? null } : null,
        gift: x.gift_id ? { id: x.gift_id, count: x.count } : null,
      })),
    };
  },

  /**
   * Yayıncı Merkezi's "Bu hafta": the diamonds I earned on each day of this week, the app's week (owners, 24 Nov 2026:
   * Monday 00:00 to Sunday 23:59:59, Turkey time), as Gelir counts them (gifts, paid messages and minutes, assistant
   * shares). `start` is the Monday (Turkey's date), `today` today's place (0 Monday … 6 Sunday).
   */
  async 'GET /api/wallet/week'(req) {
    const u = await auth(req);
    const r = await db.query(
      `WITH w AS (SELECT date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AS start)
       SELECT to_char(w.start, 'YYYY-MM-DD') AS start, ((now() AT TIME ZONE 'Europe/Istanbul')::date - w.start::date) AS today,
              x.day, coalesce(sum(e.amount), 0) AS diamonds
         FROM w LEFT JOIN (
                SELECT (g.created_at AT TIME ZONE 'Europe/Istanbul')::date AS on_day, g.total AS amount FROM gift_events g, w
                 WHERE g.recipient = $1 AND g.created_at >= w.start AT TIME ZONE 'Europe/Istanbul' AND NOT ${unpaidSql('g.recipient', 'g.ref')}
                UNION ALL
                SELECT (p.created_at AT TIME ZONE 'Europe/Istanbul')::date, p.coins FROM paid_events p, w
                 WHERE p.earner = $1 AND p.created_at >= w.start AT TIME ZONE 'Europe/Istanbul' AND NOT ${unpaidSql('p.earner', 'p.ref')}
                UNION ALL
                SELECT (a.created_at AT TIME ZONE 'Europe/Istanbul')::date, a.wallet FROM agency_assistant_ledger a, w
                 WHERE a.user_id = $1 AND a.created_at >= w.start AT TIME ZONE 'Europe/Istanbul'
              ) e ON true
         CROSS JOIN LATERAL (SELECT e.on_day - w.start::date AS day) x
        GROUP BY w.start, x.day`,
      [u.id],
    );
    const days = [0, 0, 0, 0, 0, 0, 0];
    for (const x of r.rows) if (x.day !== null && x.day >= 0 && x.day < 7) days[x.day] += Number(x.diamonds);
    return { start: r.rows[0].start, today: Number(r.rows[0].today), days };
  },

  /**
   * Gelir's sources: the diamonds I earned in the period (day, week, month by Turkey's calendar, or all), by where
   * they came from. Gifts by place (a room, a chat, a moment, a profile, the family chat), then paid messages and paid
   * call or match minutes (one-on-one.mjs, paid_events). The retired room gift game's income (always sent in a room)
   * counts as room gifts: no line of its own since 28 Nov 2026, so no screen names a retired game.
   */
  async 'GET /api/wallet/income'(req, url) {
    const u = await auth(req);
    const period = url.searchParams.get('period') ?? 'month';
    if (!['day', 'week', 'month', 'all'].includes(period)) throw new HttpError(400, 'Geçersiz dönem');
    const r = await db.query(
      `${PLAN_PER_CALL} SELECT CASE WHEN g.room IS NOT NULL THEN 'room' ELSE coalesce(g.place, 'other') END AS source,
              sum(g.total) AS diamonds, count(*) AS n
         FROM gift_events g
        WHERE g.recipient = $1 AND ($2 = 'all' OR g.created_at >= date_trunc($2, now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')
          AND NOT ${unpaidSql('g.recipient', 'g.ref')}
        GROUP BY 1
       UNION ALL
       SELECT CASE WHEN p.kind = 'message' THEN 'message_fee' WHEN p.kind IN ('voice_call', 'match_voice') THEN 'voice_call' ELSE 'video_call' END,
              sum(p.coins), count(*)
         FROM paid_events p
        WHERE p.earner = $1 AND ($2 = 'all' OR p.created_at >= date_trunc($2, now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')
          AND NOT ${unpaidSql('p.earner', 'p.ref')}
        GROUP BY 1
       UNION ALL
       SELECT 'assistant', sum(a.wallet), count(*) FILTER (WHERE a.amount > 0)
         FROM agency_assistant_ledger a
        WHERE a.user_id = $1 AND ($2 = 'all' OR a.created_at >= date_trunc($2, now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')
       HAVING count(*) > 0`,
      [u.id, period],
    );
    const by = {};
    for (const x of r.rows) {
      const o = (by[x.source] ??= { diamonds: 0, count: 0 });
      o.diamonds += Number(x.diamonds);
      o.count += Number(x.n);
    }
    const row = ({ key, label }) => ({ key, label, diamonds: by[key]?.diamonds ?? 0, count: by[key]?.count ?? 0, live: true });
    // The order the owners asked for (12 Dec 2026): the five main ones first, the rest under them.
    const sources = [
      row({ key: 'room', label: 'Oda hediyeleri' }),
      row({ key: 'message_fee', label: 'Mesaj ücretleri' }),
      row({ key: 'chat', label: 'Mesajdan gelen hediyeler' }),
      row({ key: 'voice_call', label: 'Sesli arama ve eşleşme' }),
      row({ key: 'video_call', label: 'Görüntülü arama ve eşleşme' }),
      row({ key: 'moment', label: 'Anlar hediyeleri' }),
      row({ key: 'profile', label: 'Profilden gelen hediyeler' }),
      row({ key: 'family', label: 'Aile sohbetinden gelen hediyeler' }),
      row({ key: 'other', label: 'Diğer hediyeler' }),
    ];
    // An agency assistant's share (agency-assistants.mjs): the whole diamonds that reached the wallet, shown to
    // whoever is or was an assistant.
    const assistant = by.assistant || (await db.query('SELECT 1 FROM agency_assistants WHERE user_id = $1 LIMIT 1', [u.id])).rowCount > 0;
    if (assistant) sources.push(row({ key: 'assistant', label: 'Ajans asistanı payı' }));
    return { period, total: sources.reduce((a, x) => a + x.diamonds, 0), sources };
  },

  async 'GET /api/wallet/coins'(req) {
    const u = await auth(req);
    const by = await db.query('SELECT channel, sum(remaining) AS remaining FROM coin_lots WHERE user_id = $1 AND remaining > 0 GROUP BY channel ORDER BY 2 DESC', [u.id]);
    const lots = await db.query(
      `SELECT l.id, l.channel, l.amount, l.remaining, l.lock_hours, l.created_at, l.transfer_id, l.source_user, s.name AS source_name, s.avatar_url AS source_avatar, p.platform, p.product_id
         FROM coin_lots l LEFT JOIN users s ON s.id = l.source_user LEFT JOIN purchases p ON p.id = l.purchase_id
        WHERE l.user_id = $1 ORDER BY l.id DESC LIMIT 50`,
      [u.id],
    );
    return {
      coins: Number(u.coins),
      channels: by.rows.map((x) => ({ channel: x.channel, label: CHANNELS[x.channel].label, remaining: Number(x.remaining) })),
      lots: lots.rows.map((x) => ({
        id: Number(x.id),
        channel: x.channel,
        label: CHANNELS[x.channel].label,
        amount: Number(x.amount),
        remaining: Number(x.remaining),
        lockDays: days(x.lock_hours),
        createdAt: x.created_at,
        transfer: x.transfer_id === null ? null : Number(x.transfer_id),
        from: x.source_user ? { id: x.source_user, name: x.source_name, avatarUrl: x.source_avatar ?? null } : null,
        product: x.product_id ?? null,
      })),
    };
  },
};
