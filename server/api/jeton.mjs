// Jeton Noktası (coins bank) on the server, store refunds, and the records a dispute needs.
//
//   GET  /api/jeton/banks                                                   → { banks, mine }   (mine: I am one)
//   POST /api/jeton/transfer       { to, coins, paymentRef?, note?, ref }   (Jeton Noktası) → { user, replay, transfer }
//   POST /api/jeton/sell-diamonds  { bank, diamonds, ref }                  → { user, replay, transfer }
//   GET  /api/jeton/transfers?kinds=3                                       → { rows }   (own, sent and received; kinds=2: wholesale take-backs too; 3: diamond sale returns too)
//   GET  /api/jeton/diamond-sales                                           (Jeton Noktası) → { sales, returnDays }
//   POST /api/jeton/diamond-sales/return { transfer, reason }               (Jeton Noktası) → { transfer, sale, diamonds, valueTl }
//   POST /api/jeton/diamond-sales/paid   { transfer, note? }                (Jeton Noktası) → { sale, paidAt }   (own incoming, once)
//   GET  /api/jeton/buyers                                                  (Jeton Noktası) → { buyers }
//   POST /api/admin/jeton/bank      { user, enabled }                       (admin) → { role }
//   POST /api/admin/jeton/wholesale { bank, coins, paymentRef, note?, ref } (admin) → { user, replay, transfer }   (no price: stock)
//   GET  /api/admin/jeton/loads?bank=                                       (admin) → { loads, promos, wholesales, banks, rateTl }
//   POST /api/admin/jeton/load      { bank, to, coins, valueTl, paymentRef?, note?, ref } (admin) → { replay, transfer }
//   POST /api/admin/jeton/promo     { to, coins, note, ref }                (admin) → { replay, transfer }   (Tanıtım jetonu: free, no bank)
//   POST /api/admin/jeton/reverse   { transfer, reason? }                          (admin) → { coins, spent, transfer, escrowCoins }
//   POST /api/admin/jeton/wholesale/reverse { transfer, reason }           (admin) → { coins, sold, priceTl, transfer }
//   GET  /api/admin/jeton/diamond-sales?bank=&limit=                       (admin) → { sales, returnDays }
//   POST /api/admin/jeton/diamond-sales/return { transfer, reason }         (admin) → { transfer, sale, diamonds, valueTl }
//   POST /api/admin/jeton/diamond-sales/paid   { transfer, note? }          (admin) → { sale, paidAt }   (once)
//   GET  /api/admin/jeton/summary?from=&to=                                 (admin) → { from, to, banks, total }
//   GET  /api/admin/jeton/sales?from=&to=                                   (admin) → { from, to, rows }   (each sale with its TL value)
//   POST /api/admin/purchases/refund { purchase }                           (admin) → { coins, diamonds, unrecoveredDiamonds }
//   GET  /api/admin/wallet/audit?user=                                      (admin) → everything about one account's money
//
// A Jeton Noktası sells coins to people who pay it outside the app (payment_ref: its receipt), buys hosts'
// unlocked diamonds at their value (it pays the host; the diamonds reach it as diamonds, which it turns into coins
// with Çevir when it wants: owners, 29 Nov 2026; before, it got coins worth the value plus a fee), and buys
// its stock from management (wholesale: management's own coins, made at no price; each coin of it is money only as it
// is sold: queueSale, at the Coins Bank sale value less the fire). People blocked either way
// don't see or reach each other here: the list leaves them out, a sale or a diamond sale between them is refused.
// Every transfer is a coin_transfers row with who gave, who got, who pressed the button, the receipt, the IP and the
// time; the ledger rows on both sides say the same. Coins a bank passes on are the buyer's 'jeton_noktasi' lots:
// gifted, they lock the recipient's diamonds for 1 day (or longer, if the bank's coins came from a store).
//
// A refund (the store refunded a purchase, or a chargeback) takes back the purchase's coins still unspent,
// wherever a Jeton Noktası passed them, and the diamonds they became that are still locked. Diamonds already
// unlocked are reported as unrecovered. The agency commission those gifts earned is reversed. Admin only:
// moderators don't touch money. Google Play refunds also arrive on their own (refunds.mjs).
import { HttpError, PLAN_PER_CALL, afterCommit, assertClean, auth, blockedBetween, claimRef, clientIp, db, int, move, once, publicNoOf, readJson, selfUser, text, tx, userId } from './core.mjs';
import { treatSale } from './treat-sales.mjs';
import { addVipPoints } from './vip-month.mjs';
import { topupNotice } from './topup-notice.mjs';
import { diamondValueTl, sellMinDiamonds, sellMinText, wholesaleTl } from './catalog.mjs';
import { CHANNELS, PLAY_MONEY, creditCoins, diamondState, everHadPlayMoney, spendCoins, spendDiamonds } from './wallet.mjs';
import { live } from './live-settings.mjs';
import { notice as agencyNotice, recordIncome } from './agency-lib.mjs';
import { payoutStep } from './agency-ops.mjs';
import { voidRefundedBonds, withdrawLoadBonds } from './bonds.mjs';
import { tellStatus } from './bond-life.mjs';
import { reverseGiftXp } from './relationship-xp.mjs';
import { refundItems } from './economy.mjs';
import { HELD_EARNERS, voidRefundedHolds, withdrawLoadHolds } from './message-holds.mjs';
import { assertCashOut } from './streamer-rule.mjs';
import { hundredths } from './money-math.mjs';
import { assertCashOutLimits, assertPayoutsOpen, notifyAdmins, reviewOf, reviewText } from './finance-guard.mjs';
import { financeLog } from './finance-log.mjs';
import { diamondSalePayout, queueEvent } from './finance-sync.mjs';
import { testIdsOf } from './live-registry.mjs';
import { diamondsArrivedNotice, systemNotice } from './system-notices.mjs';
import { lineWallet } from './live-line.mjs';
import { refundNotices } from './refund-notice.mjs';
import { isCrew } from './crew-rule.mjs';

/** One admin notice per seller an hour for a refused sale (a person retrying doesn't flood the admins). */
const refusedSaleNotice = new Map();
import { refundHostBonuses } from './host-bonus.mjs';

const TRANSFER_MAX = 100_000_000;
const DIAMONDS_MAX = 1_000_000_000;
const optional = (v, max, field) => (v === undefined || v === null || v === '' ? '' : text(v, 1, max, field));
const n = (v) => (v === null || v === undefined ? null : Number(v));
/** A TL amount as given (at most 2 decimals, 0 – 1 billion). */
const tlOf = (v, field) => {
  const x = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 1e9 || Math.round(x * 100) !== x * 100) throw new HttpError(400, `${field} 0 ile 1.000.000.000 TL arasında, en çok 2 ondalık olmalı`);
  return x;
};
/** Management's coin loads and Tanıtım jetonları the panel lists (newest first), each with its take-back if it has one. */
const LOADS_FROM = `SELECT t.*, r.name AS to_name, r.public_no AS to_no, b.name AS bank_name, x.id AS back_id, x.coins AS back_coins, x.created_at AS back_at, x.actor AS back_actor,
       coalesce((SELECT sum(remaining) FROM coin_lots l WHERE l.transfer_id = t.id AND l.user_id = t.to_user), 0) AS unspent
  FROM coin_transfers t JOIN users r ON r.id = t.to_user LEFT JOIN users b ON b.id = t.from_user LEFT JOIN coin_transfers x ON x.reverses = t.id
`;
const LOADS_SELECT = `${LOADS_FROM} WHERE t.kind = 'admin_load'`;
/** Tanıtım jetonu: management's free coins straight to a person (from_user null: no Coins Bank in it); with the treats once sent through it. */
const PROMOS_SELECT = `${LOADS_FROM} WHERE (t.kind = 'promo' OR ${treatSale('t')})`;
const loadOf = (t) => ({
  id: Number(t.id),
  bank: { id: t.from_user, name: t.bank_name ?? null },
  to: { id: t.to_user, name: t.to_name ?? null, publicNo: publicNoOf({ public_no: t.to_no }) },
  coins: Number(t.coins),
  valueTl: n(t.value_tl),
  paymentRef: t.payment_ref,
  note: t.note,
  actor: t.actor,
  createdAt: t.created_at,
  // A treat sent through the Coins Bank before Tanıtım jetonu: shown with them, never taken back from here.
  ...(t.kind === 'bank_sale' && { viaBank: true }),
  // What is left of it in the person's account now (nothing once taken back).
  unspent: t.back_id ? 0 : Number(t.unspent),
  reversed: t.back_id ? { id: Number(t.back_id), coins: Number(t.back_coins), at: t.back_at, actor: t.back_actor } : null,
});

/**
 * The other side of $1's pending bond requests and paid messages waiting for an answer that hold coins of lots $2 (the
 * person a load went to: its lots are theirs, so only their own requests and messages can hold them).
 */
const LOAD_ESCROW_PEOPLE = `SELECT b AS id FROM bonds WHERE a = $1 AND status = 'pending'
                               AND EXISTS (SELECT 1 FROM jsonb_array_elements(held_lots) p WHERE (p->>'lot')::bigint = ANY($2::bigint[]))
                            UNION SELECT earner FROM message_holds WHERE payer = $1 AND status = 'pending'
                               AND EXISTS (SELECT 1 FROM jsonb_array_elements(held_lots) p WHERE (p->>'lot')::bigint = ANY($2::bigint[]))`;

/**
 * The bank's lots that still hold coins of one wholesale ($1 = the wholesale's coin_transfers id, $2 = the bank): its
 * own lot, and the lots its coins came back to the bank in along the source_lot trail (a load taken back: wholesale
 * lot → the person's lot → the bank's returned lot). Rows: id, remaining (> 0), oldest first.
 */
const WHOLESALE_TRAIL = `WITH RECURSIVE w AS (SELECT id, user_id FROM coin_lots WHERE transfer_id = $1 AND user_id = $2 AND channel = 'toptan'
                     UNION ALL SELECT l.id, l.user_id FROM coin_lots l JOIN w ON l.source_lot = w.id)
SELECT l.id, l.remaining FROM coin_lots l JOIN w ON w.id = l.id WHERE w.user_id = $2 AND l.remaining > 0 ORDER BY l.id`;
/** Wholesales (management's stock made for a bank, "üretim"), each with its take-back and what is still unsold of it. */
const WHOLESALES_SELECT = `SELECT t.*, b.name AS bank_name, x.id AS back_id, x.coins AS back_coins, x.value_tl AS back_tl, x.created_at AS back_at, x.actor AS back_actor,
       coalesce((WITH RECURSIVE w AS (SELECT id, user_id FROM coin_lots WHERE transfer_id = t.id AND user_id = t.to_user AND channel = 'toptan'
                                      UNION ALL SELECT l.id, l.user_id FROM coin_lots l JOIN w ON l.source_lot = w.id)
                 SELECT sum(l.remaining) FROM coin_lots l JOIN w ON w.id = l.id WHERE w.user_id = t.to_user), 0) AS unsold
  FROM coin_transfers t LEFT JOIN users b ON b.id = t.to_user LEFT JOIN coin_transfers x ON x.reverses = t.id
 WHERE t.kind = 'wholesale'`;
/**
 * What a Coins Bank (Jeton Noktası) sale of `coins` to a person brings in, in kuruş (owners, 17 Dec 2026: "satılan jeton
 * × 0,95 × 0,22"): Canlı ayarlar › Coins Bank satış değeri (jeton_wholesale_tl, TL a 1.000 coins) less the fire
 * (jeton_fire_pct; 16 Dec: "yüklemede yukarı yuvarlıyoruz"). Every coin a bank sells, wherever it got it: the bank's
 * stock is management's own (made at no price), so a coin is money once, when it is sold.
 */
export const bankSaleKurus = (coins, s = live()) => Math.round((hundredths(wholesaleTl(coins, s.wholesaleTl), 'Toptan') * (100 - s.jetonFirePct)) / 100);
const tlText = (kurus) => (kurus / 100).toFixed(2);
/**
 * A Coins Bank sale's money to the finance panel (finance-sync.mjs sends the outbox): a purchase on the Jeton Noktası
 * channel from the bank, with no coins (the coins went as the transfer: the panel's coin balances follow that), keyed
 * by the transfer (`jeton-satis-<id>`; a management load `jeton-yukleme-<id>`). Nothing for 0 kuruş.
 */
async function queueSale(c, { key, bank, kurus }) {
  if (!(kurus > 0)) return 0;
  await queueEvent(c, { type: 'purchase', idempotency_key: key, occurred_at: new Date().toISOString(), user_ref: bank, channel: 'jeton_noktasi', amount: tlText(kurus), currency: 'TRY', product_ref: 'stok_satisi' });
  return kurus;
}
/**
 * The TL each Coins Bank sale (bank_sale) and management load (admin_load) of `$1` (transfer ids) was booked at: the
 * outbox's purchases for it (`jeton-satis-<id>`, and `jeton-satis-<id>-ek` / `-fark`: migration 295 brought the ones
 * before 17 Dec 2026 to the sale value; `-fire` / `-ikram`: migration 300 brought the ones before 19 Dec to the 2 %
 * fire and took the treats out) less its refunds. Rows: id, kurus.
 */
export const SALE_VALUES = `SELECT t.id, coalesce(sum(CASE WHEN o.event->>'type' = 'refund' THEN -1 ELSE 1 END * round((o.event->>'amount')::numeric * 100)), 0) AS kurus
  FROM coin_transfers t
  CROSS JOIN LATERAL (SELECT CASE t.kind WHEN 'bank_sale' THEN 'jeton-satis-' ELSE 'jeton-yukleme-' END || t.id AS k) p
  LEFT JOIN finance_outbox o ON o.key IN (p.k, p.k || '-ek', p.k || '-fark', p.k || '-fire', p.k || '-ikram', 'jeton-yukleme-geri-' || t.id)
 WHERE t.id = ANY($1::bigint[]) GROUP BY t.id`;
/** Transfer id → the kuruş it was booked at (SALE_VALUES). */
async function saleValues(ids) {
  if (!ids.length) return new Map();
  return new Map((await db.query(SALE_VALUES, [ids])).rows.map((x) => [Number(x.id), Number(x.kurus)]));
}

const wholesaleOf = (t) => ({
  id: Number(t.id),
  bank: { id: t.to_user, name: t.bank_name ?? null },
  coins: Number(t.coins),
  priceTl: n(t.value_tl),
  paymentRef: t.payment_ref,
  note: t.note,
  actor: t.actor,
  createdAt: t.created_at,
  // What the bank still holds of it, not sold or loaded on yet (nothing once taken back).
  unsold: t.back_id ? 0 : Number(t.unsold),
  reversed: t.back_id ? { id: Number(t.back_id), coins: Number(t.back_coins), priceTl: n(t.back_tl), at: t.back_at, actor: t.back_actor } : null,
});

/** A Turkey day (YYYY-MM-DD) from a query parameter, or `fallback` when none is given. */
const dayOf = (v, fallback, field) => {
  if (v === null || v === '') return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v)
    throw new HttpError(400, `${field} YYYY-AA-GG biçiminde bir tarih olmalı`);
  return v;
};
/** A period of Turkey days from ?from=&to= (both included; default this month so far, at most a year). */
async function periodOf(url) {
  const today = (await db.query("SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS d")).rows[0].d;
  const to = dayOf(url.searchParams.get('to'), today, 'Bitiş');
  const from = dayOf(url.searchParams.get('from'), `${to.slice(0, 8)}01`, 'Başlangıç');
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0) throw new HttpError(400, 'Başlangıç bitişten sonra olamaz');
  if (days > 366) throw new HttpError(400, 'En çok bir yıllık dönem seçilebilir');
  return { from, to };
}
/** A coin_transfers row's created_at inside the period $1–$2 (Turkey days). */
const IN_PERIOD = "created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Istanbul') AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')";
/** The figures one bank (or all of them) adds up in GET /api/admin/jeton/summary. */
const emptySums = () => ({
  // tl (added 17 Dec 2026): what the sales were booked at to finance (SALE_VALUES).
  sold: { count: 0, coins: 0, tl: 0 },
  // Coins that left the stock to show the app, paid by nobody (treat-sales.mjs, 24 Dec 2026): not sold.
  treats: { count: 0, coins: 0 },
  loads: { count: 0, coins: 0, tl: 0 },
  // tl (added Dec 2026): the share of the loads' TL that came back with the coins.
  loadsBack: { count: 0, coins: 0, tl: 0 },
  diamondBuys: { count: 0, diamonds: 0, tl: 0 },
  wholesale: { count: 0, coins: 0, tl: 0 },
  wholesaleBack: { count: 0, coins: 0, tl: 0 },
  // Diamond sales given back (migration 290): the diamonds and the TL the banks no longer owe.
  diamondBack: { count: 0, diamonds: 0, tl: 0 },
  // Of the period's diamond sales not given back (migration 297): those marked Ödendi, and those the banks still owe
  // (Elmas için ödenecek). By the sale's own time, so paid + owed = the sales kept.
  diamondPaid: { count: 0, diamonds: 0, tl: 0 },
  diamondOwed: { count: 0, diamonds: 0, tl: 0 },
});
/** coin_transfers kind → the figure it adds to (the bank is from_user for bank_sale, admin_load, wholesale_reverse, diamond_sale_reverse). */
const SUMMARY_KINDS = Object.freeze({
  bank_sale: 'sold',
  treat: 'treats',
  admin_load: 'loads',
  admin_reverse: 'loadsBack',
  diamond_sale: 'diamondBuys',
  diamond_sale_reverse: 'diamondBack',
  wholesale: 'wholesale',
  wholesale_reverse: 'wholesaleBack',
});
const addTo = (sums, key, x) => {
  const f = sums[key];
  f.count += Number(x.n);
  if ('coins' in f) f.coins += Number(x.coins);
  if ('diamonds' in f) f.diamonds += Number(x.diamonds);
  // In kuruş (money-math.mjs): numeric(16,2) TL summed as whole kuruş, never as floats.
  if ('tl' in f) f.tl = (hundredths(f.tl, 'TL') + hundredths(Number(x.tl), 'TL')) / 100;
};

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}

const audit = (c, actor, action, target, detail, ip) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, JSON.stringify(detail), ip]);

const transferOf = (t) => ({
  id: Number(t.id),
  kind: t.kind,
  // publicNo (Dec 2026): the number on each side's profile, so a bank tells its sellers apart.
  from: t.from_user ? { id: t.from_user, name: t.from_name ?? null, publicNo: publicNoOf({ public_no: t.from_no }) } : null,
  to: { id: t.to_user, name: t.to_name ?? null, publicNo: publicNoOf({ public_no: t.to_no }) },
  coins: Number(t.coins),
  diamonds: n(t.diamonds),
  valueTl: n(t.value_tl),
  paymentRef: t.payment_ref,
  note: t.note,
  actor: t.actor,
  createdAt: t.created_at,
  // A transfer given back since (a diamond sale's return, migration 290; a load or a wholesale taken back): its row.
  returnedBy: t.back_id ? Number(t.back_id) : null,
  reverses: t.reverses ? Number(t.reverses) : null,
});
const TRANSFER_SELECT = `SELECT t.*, f.name AS from_name, f.public_no AS from_no, r.name AS to_name, r.public_no AS to_no, x.id AS back_id
  FROM coin_transfers t LEFT JOIN users f ON f.id = t.from_user JOIN users r ON r.id = t.to_user LEFT JOIN coin_transfers x ON x.reverses = t.id`;
const findTransfer = async (actor, ref) => {
  const r = await db.query(`${TRANSFER_SELECT} WHERE t.actor = $1 AND t.ref = $2`, [actor, ref]);
  return r.rowCount ? transferOf(r.rows[0]) : null;
};

/**
 * Writes a transfer row and returns its id. A copy of the same request is caught earlier (claimRef), so a ref
 * this actor already used here belongs to another transfer: a 409, not a replay.
 */
async function insertTransfer(c, sql, params) {
  try {
    return Number((await c.query(sql, params)).rows[0].id);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Bu istek kimliği başka bir aktarımda kullanıldı');
    throw e;
  }
}

/** Locks the rows of `ids` in id order (no deadlock between two transfers in opposite directions). */
async function lockUsers(c, ids) {
  const r = await c.query('SELECT id, role FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [ids]);
  return new Map(r.rows.map((x) => [x.id, x]));
}

/**
 * Takes a refunded store purchase back, in the caller's transaction: its coins still unspent wherever they went,
 * the diamonds they became that are still locked, and the agency commission those gifts earned (a 'refund'
 * income event per gift portion, at the gift's time, so each agency gives back what it got). Returns the
 * totals, or null when the purchase was already refunded (a second call changes nothing). `actor` is the admin,
 * or null for the store's own refund list (refunds.mjs); `kind` 'chargeback' when the store says it was one.
 */
export async function refundPurchase(c, id, { actor = null, ip = '', source = 'admin', kind = 'refund' } = {}) {
  const p = (await c.query('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!p) throw new HttpError(404, 'Satın alma bulunamadı');
  if (p.status === 'refunded') return null;
  // The coins' trail (lots passed on, the diamond locks gifts made) is read only once every account on it is
  // locked: a gift or a transfer that commits while we wait for a lock would otherwise be missed. Locking can
  // reveal more of the trail, so read again until the set of accounts stops growing.
  //
  // Everything is locked in the order the rest of the server uses, so a refund never deadlocks with a gift or a
  // draw at the same moment (test/money-fuzz.test.mjs): all the accounts in one id-ordered statement. When the trail grows past what is locked, the
  // locks taken in this round go (ROLLBACK TO SAVEPOINT) and the next round takes the bigger set, in order again.
  let lots;
  let locks;
  const held = new Set();
  const readTrail = async () => {
    lots = (
      await c.query(
        `WITH RECURSIVE t AS (SELECT id, user_id, channel FROM coin_lots WHERE purchase_id = $1
                              UNION ALL SELECT l.id, l.user_id, l.channel FROM coin_lots l JOIN t ON l.source_lot = t.id)
         SELECT id, user_id, channel FROM t`,
        [id],
      )
    ).rows;
    locks = (
      await c.query("SELECT id, user_id, amount, channel, created_at, gift_event, unlock_at > now() AS locked FROM diamond_locks WHERE coin_lot = ANY($1::bigint[]) AND status = 'active' ORDER BY id", [
        lots.map((l) => l.id),
      ])
    ).rows;
    // A pending bond's other person too: voiding the bond writes its refund with them as the counterparty, and the
    // ledger's key check on their row must not wait behind a gift of theirs that waits for us.
    const bondPeople = await c.query(
      "SELECT b FROM bonds WHERE status = 'pending' AND EXISTS (SELECT 1 FROM jsonb_array_elements(held_lots) p WHERE (p->>'lot')::bigint = ANY($1::bigint[]))",
      [lots.map((l) => l.id)],
    );
    // A paid message waiting for its answer (message-holds.mjs): its streamer, for the same reason.
    const holdPeople = await c.query(HELD_EARNERS, [lots.map((l) => l.id)]);
    return {
      users: [...new Set([...lots.map((l) => l.user_id), ...locks.map((k) => k.user_id), ...bondPeople.rows.map((x) => x.b), ...holdPeople.rows.map((x) => x.earner)])],
    };
  };
  let want = await readTrail();
  for (let round = 0; ; round++) {
    if (round > 20) throw new HttpError(503, 'İade şu an yapılamadı, biraz sonra tekrar dene');
    await c.query('SAVEPOINT refund_locks');
    await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [want.users]);
    held.clear();
    want.users.forEach((u) => held.add(u));
    const now = await readTrail();
    if (now.users.every((u) => held.has(u))) {
      await c.query('RELEASE SAVEPOINT refund_locks');
      break;
    }
    await c.query('ROLLBACK TO SAVEPOINT refund_locks');
    want = { users: [...new Set([...want.users, ...now.users])] };
  }
  let coins = 0;
  let diamonds = 0;
  let unrecoveredDiamonds = 0;
  let commissionDiamonds = 0;
  // The coins taken from each account, for its refund notice (refund-notice.mjs).
  const taken = new Map();
  // Remaining is read after the rows are locked, so a spend can't slip in between.
  for (const l of lots) {
    const left = Number((await c.query('SELECT remaining FROM coin_lots WHERE id = $1', [l.id])).rows[0].remaining);
    if (!left) continue;
    const balance = Number((await c.query('SELECT coins FROM users WHERE id = $1', [l.user_id])).rows[0].coins);
    const take = Math.min(left, balance);
    await c.query('UPDATE coin_lots SET remaining = 0 WHERE id = $1', [l.id]);
    // detail.lots, as on every coin row (wallet.mjs): the lot the coins left (money-check.mjs `moved`).
    if (take > 0)
      await move(c, l.user_id, 'coin', -take, 'İade: satın alınan jeton geri alındı', `refund:${id}:c${l.id}`, null, {
        channel: l.channel,
        actor,
        detail: { purchase: id, lot: Number(l.id), lots: [{ lot: Number(l.id), channel: l.channel, amount: take }] },
      });
    if (take > 0) taken.set(l.user_id, (taken.get(l.user_id) ?? 0) + take);
    coins += take;
  }
  // Coins the trail's owners hold for a pending bond or a paid message waiting for its answer
  // came from these lots too: they go with the purchase, so they can't come back later or turn into someone's
  // diamonds after this refund.
  const lotIds = lots.map((l) => Number(l.id));
  const escrowCoins = (await voidRefundedBonds(c, lotIds)) + (await voidRefundedHolds(c, lotIds));
  coins += escrowCoins;
  // Who keeps the diamonds that can't be taken back (their lock had opened, or they were spent): named in the audit
  // row, so the refund_unrecovered alert (alerts.mjs) can point staff at them.
  const lost = new Map();
  const keep = (user, n) => n > 0 && lost.set(user, (lost.get(user) ?? 0) + n);
  for (const k of locks) {
    const amount = Number(k.amount);
    // The agency share of this gift goes back whether or not its diamonds can still be taken. Once per lock:
    // the income event's source_ref is unique.
    if (await recordIncome(c, k.user_id, 'refund', `refund:${id}:${k.id}`, -amount, k.created_at)) commissionDiamonds += amount;
    if (!k.locked) {
      unrecoveredDiamonds += amount;
      keep(k.user_id, amount);
      continue;
    }
    const balance = Number((await c.query('SELECT diamonds FROM users WHERE id = $1', [k.user_id])).rows[0].diamonds);
    const take = Math.min(amount, balance);
    await c.query("UPDATE diamond_locks SET status = 'reversed' WHERE id = $1", [k.id]);
    if (take > 0) await move(c, k.user_id, 'diamond', -take, 'İade: hediye elması geri alındı', `refund:${id}:d${k.id}`, p.user_id, { channel: k.channel, actor, detail: { purchase: id, lock: Number(k.id) } });
    diamonds += take;
    unrecoveredDiamonds += amount - take;
    keep(k.user_id, amount - take);
  }
  // The weekly host bonus those gifts counted for, once paid: what their week no longer reaches comes back out of
  // the bonus's own lock (host-bonus.mjs).
  const bonusDiamonds = await refundHostBonuses(c, locks.filter((k) => k.locked), Number(id), actor);
  // İlişki: a refunded gift between partners gives back the İDP its coins made (relationship-xp.mjs).
  await reverseGiftXp(c, locks, id);
  // refunded_at: the finance feed sends the refund from here, also when nothing above wrote a ledger row (finance-sync.mjs);
  // with what it took back (coins_recovered) and whether it was a chargeback (`kind`, refunds.mjs), the same from here
  // as from any of its refund rows.
  await c.query("UPDATE purchases SET status = 'refunded', refunded_at = now(), refund_coins = $2, refund_kind = $3 WHERE id = $1", [id, coins, kind === 'chargeback' ? 'chargeback' : 'refund']);
  await addVipPoints(c, p.user_id, -Number(p.coins), 'store_refund', `refund:${id}`);
  // Coins already spent on shop items can't come back as coins: the buyer's items go, others' go to staff review.
  const { revokedItems, reviewItems } = await refundItems(c, { purchase: Number(id), buyer: p.user_id, lots: lots.map((l) => l.id), held, actor, ip });
  await audit(c, actor, 'purchase.refund', p.user_id, { purchase: id, platform: p.platform, transaction: p.transaction_id, coins, escrowCoins, diamonds, unrecoveredDiamonds, ...(lost.size && { unrecoveredBy: [...lost].map(([user, n]) => ({ user, diamonds: n })) }), commissionDiamonds, bonusDiamonds, revokedItems, reviewItems, source }, ip);
  // Once committed, never before: every account on the trail reads its balance again at once (the store's refund
  // webhook, Google's voided list and the admin's button alike), and whoever lost coins is told (refund-notice.mjs).
  lineWallet(c, [p.user_id, ...held]);
  afterCommit(c, () => refundNotices({ purchase: id, buyer: p.user_id, platform: p.platform, kind, taken }));
  return { coins, diamonds, unrecoveredDiamonds };
}

// --- Elmas bozdurma iadesi (Dec 2026) ----------------------------------------------------------------------------
// A host sold diamonds to a Jeton Noktası by mistake ("Anında bozdur"): the bank (or panel staff) gives the sale back
// in full, once: the same diamonds leave the bank and reach the host again, unlocked, as a diamond_sale_reverse row
// (migration 290) with the reason. Only while the bank still holds that many diamonds it may take out (diamondState
// withdrawable: not turned into coins with Çevir, not used) and has not paid the host. The payment is made outside
// the app: the bank (or staff) accepts it, Kabul et = Ödendi (markSalePaid, migration 297; then no return). Unaccepted,
// the bank's own Reddet says it has not paid, for SALE_RETURN_DAYS days after the sale; later, only staff. An agency's
// earnings sent to a bank (agency.mjs payouts/bank) are rejected the same way (owners, 18 Dec 2026): the diamonds leave
// the bank and the payout they were booked as is rejected, so the agency's earnings are unpaid again.
// Staff (the panel's Jeton Noktası page, app.jeton) can return a host's own sale at any time, with a reason.
/** Days a Jeton Noktası may give a diamond sale back itself (İade et / Reddet); after that, panel staff. */
export const SALE_RETURN_DAYS = 7;

/** Diamond sales with their seller, their bank and their return (if any). */
const SALE_SELECT = `SELECT t.id, t.from_user, t.to_user, t.diamonds, t.value_tl, t.agency_id, t.created_at,
       f.name AS from_name, f.public_no AS from_no, f.deleted_at AS from_deleted, b.name AS bank_name, b.public_no AS bank_no,
       x.id AS back_id, x.created_at AS back_at, x.actor AS back_actor, x.note AS back_note,
       -- Given back by hand (a ledger row 'manual-refund:diamond_sale:<id>' with no return row: migration 290 adds
       -- those it finds; this keeps one made later from being given back again).
       EXISTS (SELECT 1 FROM ledger m WHERE m.user_id = t.from_user AND m.currency = 'diamond' AND m.ref = 'manual-refund:diamond_sale:' || t.id) AS manual_back,
       -- Marked paid (migration 297): when, by whom (the bank itself or staff), the note.
       p.paid_at, p.paid_by, p.note AS paid_note, pb.name AS paid_name, pb.public_no AS paid_no,
       -- An agency's earnings sent to the bank (agency.mjs payouts/bank): its payout, and the agency's owner now.
       ap.id AS payout_id, ap.status AS payout_status, ag.owner_id AS agency_owner, ag.name AS agency_name
  FROM coin_transfers t JOIN users b ON b.id = t.to_user LEFT JOIN users f ON f.id = t.from_user LEFT JOIN coin_transfers x ON x.reverses = t.id
       LEFT JOIN diamond_sale_paid p ON p.transfer = t.id LEFT JOIN users pb ON pb.id = p.paid_by
       LEFT JOIN agency_payouts ap ON t.agency_id IS NOT NULL AND ap.transfer_id = t.id LEFT JOIN agencies ag ON ag.id = t.agency_id
 WHERE t.kind = 'diamond_sale'`;

/**
 * Why sale `s` (a SALE_SELECT row) can't be given back now; null: it can. `bank`: the bank asks itself (its day limit);
 * `bankDiamonds`: the diamonds the bank may take out now.
 */
function saleReturnBlock(s, { bank = false, bankDiamonds = null } = {}) {
  if (s.back_id || s.manual_back) return 'Bu bozdurma zaten iade edildi';
  if (s.paid_at) return 'Bu bozdurma kabul edildi (ödendi); reddedilemez';
  // An agency's earnings (18 Dec 2026, owners: "ajans kazancı da olsa kabul red çıksın"): the diamonds go back to the
  // agency's unpaid earnings, not to a person, so the payout must still be the paid one this sale made.
  if (s.agency_id && (!s.payout_id || s.payout_status !== 'paid')) return 'Bu ajans aktarımının ödeme kaydı bulunamadı; reddedilemez';
  if (!s.agency_id && (!s.from_user || s.from_deleted)) return 'Satıcının hesabı silinmiş; iade edilemez';
  if (bank && Date.now() - new Date(s.created_at).getTime() > SALE_RETURN_DAYS * 86_400_000) return `${SALE_RETURN_DAYS} günden eski bozdurmayı yalnız yönetim iade edebilir`;
  if (bankDiamonds !== null && bankDiamonds < Number(s.diamonds)) return "Coins Bank'ta bu kadar elmas kalmadı (Çevir ile jetona çevrilmiş ya da kullanılmış); iade edilemez";
  return null;
}

const saleOf = (s, block) => ({
  id: Number(s.id),
  from: s.from_user ? { id: s.from_user, name: s.from_name ?? null, publicNo: publicNoOf({ public_no: s.from_no }) } : null,
  bank: { id: s.to_user, name: s.bank_name ?? null, publicNo: publicNoOf({ public_no: s.bank_no }) },
  diamonds: Number(s.diamonds),
  valueTl: n(s.value_tl),
  agency: !!s.agency_id,
  createdAt: s.created_at,
  returned: s.back_id ? { id: Number(s.back_id), at: s.back_at, byBank: s.back_actor === s.to_user, reason: s.back_note || null } : null,
  returnable: block === null,
  why: block,
  // Ödendi (migration 297): the bank paid the seller outside the app; who marked it (name and number, the bank or staff).
  paidAt: s.paid_at ?? null,
  paidBy: s.paid_at ? { name: s.paid_name ?? null, publicNo: publicNoOf({ public_no: s.paid_no }), byBank: s.paid_by === s.to_user } : null,
  paidNote: s.paid_note || null,
  payable: !s.paid_at && !s.back_id && !s.manual_back,
});

/** Whether the bank with this app ID is one the company runs (Canlı ayarlar › kasa_bank_ids): its payments are Kasa's. */
export const isKasaBank = (publicNo) => publicNo !== null && publicNo !== undefined && (testIdsOf(live().kasaBankIds) ?? []).includes(String(publicNo));

/**
 * Ödendi: the bank paid diamond sale `id` (a host's own, or an agency's earnings sent to it) outside the app. Once; a
 * sale given back can't be, and a paid one can't be given back after (saleReturnBlock). `bankSelf`: the bank marks its
 * own incoming sale; otherwise `actor` is staff (app.jeton). Returns { sale, paidAt }.
 */
async function markSalePaid(id, { actor, bankSelf, note, ip }) {
  return tx(async (c) => {
    const first = (await c.query(`${SALE_SELECT} AND t.id = $1`, [id])).rows[0];
    if (!first || (bankSelf && first.to_user !== actor)) throw new HttpError(404, 'Bozdurma bulunamadı');
    // The same locks as a return (both accounts, id order): a return and a mark at once can't both happen.
    const rows = await lockUsers(c, [first.to_user, first.from_user].filter(Boolean));
    if (bankSelf && rows.get(actor)?.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları');
    const s = (await c.query(`${SALE_SELECT} AND t.id = $1`, [id])).rows[0];
    if (s.paid_at) throw Object.assign(new HttpError(409, 'Bu bozdurma zaten ödendi olarak işaretli'), { extra: { code: 'already_paid' } });
    if (s.back_id || s.manual_back) throw Object.assign(new HttpError(409, 'İade edilen bozdurma ödendi işaretlenemez'), { extra: { code: 'already_returned' } });
    let paidAt;
    try {
      paidAt = (await c.query('INSERT INTO diamond_sale_paid (transfer, paid_by, note, ip) VALUES ($1, $2, $3, $4) RETURNING paid_at', [id, actor, note || null, ip])).rows[0].paid_at;
    } catch (e) {
      if (e.code === '23505') throw Object.assign(new HttpError(409, 'Bu bozdurma zaten ödendi olarak işaretli'), { extra: { code: 'already_paid' } });
      throw e;
    }
    const diamonds = Number(s.diamonds);
    const valueTl = n(s.value_tl);
    const by = bankSelf ? 'bank' : 'staff';
    await audit(c, actor, 'jeton.diamond_sale_paid', s.from_user, { sale: id, bank: s.to_user, diamonds, valueTl, agency: !!s.agency_id, note, by }, ip);
    await financeLog(c, { actor, action: 'sale.diamonds_paid', target: `transfer:${id}`, after: { paidAt, diamonds, valueTl }, detail: { bank: s.to_user, seller: s.from_user, agency: !!s.agency_id, note, by }, ip });
    // Paid from the company's cash when the bank is its own (Canlı ayarlar › kasa_bank_ids): the panel's Kasa books it.
    if (isKasaBank(s.bank_no) && Number(s.value_tl) > 0 && (s.agency_id || s.from_user)) await queueEvent(c, diamondSalePayout(s, paidAt));
    return { sale: id, paidAt };
  });
}

/**
 * Gives diamond sale `id` back in full (see above). `bankSelf`: the bank pressed it (`actor` must be the sale's bank);
 * otherwise `actor` is staff. Returns { transfer, sale, diamonds, valueTl }; a second call is refused (409).
 */
async function reverseDiamondSale(id, { actor, bankSelf, reason, ip }) {
  const out = await tx(async (c) => {
    const first = (await c.query(`${SALE_SELECT} AND t.id = $1`, [id])).rows[0];
    if (!first || (bankSelf && first.to_user !== actor)) throw new HttpError(404, 'Bozdurma bulunamadı');
    // Both accounts locked (id order, as every transfer) before the sale is read again: a second press, a Çevir or a
    // diamond the bank spends waits for this one.
    const rows = await lockUsers(c, [first.to_user, first.from_user].filter(Boolean));
    if (bankSelf && rows.get(actor)?.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları');
    // An agency's earnings: its row too (after the accounts, as payouts/bank), so no payout claims them meanwhile.
    if (first.agency_id) await c.query('SELECT 1 FROM agencies WHERE id = $1 FOR UPDATE', [first.agency_id]);
    const s = (await c.query(`${SALE_SELECT} AND t.id = $1`, [id])).rows[0];
    const before = await diamondState(c, s.to_user);
    const block = saleReturnBlock(s, { bank: bankSelf, bankDiamonds: before.withdrawable });
    if (block) throw Object.assign(new HttpError(409, block), { extra: { code: s.back_id || s.manual_back ? 'already_returned' : s.paid_at ? 'already_paid' : 'not_returnable' } });
    const diamonds = Number(s.diamonds);
    const valueTl = n(s.value_tl);
    const key = `bozdurma-iade:${id}`;
    const back = await insertTransfer(
      c,
      "INSERT INTO coin_transfers (kind, from_user, to_user, coins, diamonds, value_tl, note, actor, ip, ref, reverses) VALUES ('diamond_sale_reverse', $1, $2, 0, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
      [s.to_user, s.from_user, diamonds, valueTl, reason, actor, ip, key, id],
    );
    const detail = { transfer: back, reverses: id, valueTl, reason };
    // Server refs (':'): no phone can take them first. Both balances reach open phones at once (live-line.mjs).
    lineWallet(c, [s.to_user, s.from_user]);
    const agency = !!s.agency_id;
    await spendDiamonds(c, s.to_user, diamonds, agency ? 'Ajans hak edişi reddedildi' : 'Elmas bozdurma iade edildi', key, s.from_user, { channel: 'bozdurma', actor, detail });
    const by = bankSelf ? 'bank' : 'staff';
    if (agency) {
      // Reddet on an agency's earnings (18 Dec 2026): the payout it was booked as is rejected, so its ledger rows are
      // the agency's unpaid earnings again (payoutStep: payout_id cleared, history, agency audit); nobody's diamonds.
      const who = bankSelf ? 'Jeton Noktası' : 'Yönetim';
      await payoutStep(c, { id: s.payout_id, status: 'paid' }, 'rejected', actor, `${who} reddetti: ${reason}`, { transfer: id, bank: s.to_user, by });
      await agencyNotice(c, s.agency_id, 'payout', `Hak edişin ${who === 'Yönetim' ? 'yönetim' : 'Jeton Noktası'} tarafından reddedildi`, `${diamonds.toLocaleString('tr-TR')} elmas ${s.bank_name ?? 'Jeton Noktası'} hesabından ajansın ödenmemiş kazancına geri döndü. Neden: ${reason}`);
    } else {
      // The same diamonds back, unlocked (no diamond_locks row), as the sale took them.
      await move(c, s.from_user, 'diamond', diamonds, 'Elmas bozdurma iadesi', `${key}:geri`, s.to_user, { channel: 'bozdurma', actor, detail });
    }
    const ag = agency ? { agency: s.agency_id, payout: Number(s.payout_id) } : {};
    await audit(c, actor, 'jeton.diamond_sale_reverse', s.from_user, { sale: id, transfer: back, bank: s.to_user, diamonds, valueTl, reason, by, bankBefore: before.withdrawable, ...ag }, ip);
    await financeLog(c, { actor, action: 'sale.diamonds_reverse', target: `transfer:${id}`, before: { diamonds, valueTl }, after: { returned: back, ...(agency && { payout: 'rejected' }) }, detail: { bank: s.to_user, seller: s.from_user, reason, by, ...ag }, ip });
    return { transfer: back, sale: id, diamonds, valueTl, seller: agency ? (s.agency_owner ?? s.from_user) : s.from_user, bank: s.to_user, bankName: s.bank_name, agency };
  });
  // The seller reads it in Mesajlar › SimilarClub Sistem, with a push; once per sale (ref). Staff's return: the bank too.
  const amount = out.diamonds.toLocaleString('tr-TR');
  const why = reason ? ` Neden: ${reason}` : '';
  await systemNotice(
    out.agency
      ? {
          // The agency's owner now (it may have changed since the transfer).
          target: out.seller,
          category: 'coins_bank',
          ref: `bozdurma-iade:${id}`,
          title: `💎 Hak edişin ${bankSelf ? 'Jeton Noktası' : 'yönetim'} tarafından reddedildi`,
          body: `${amount} elmaslık ajans hak edişin ${out.bankName ?? 'Coins Bank'} hesabından ajansının ödenmemiş kazancına geri döndü; yeniden aktarabilir ya da ödeme isteyebilirsin.${why}`,
          data: { diamonds: out.diamonds, transfer: out.transfer, sale: id },
        }
      : {
          target: out.seller,
          category: 'coins_bank',
          ref: `bozdurma-iade:${id}`,
          title: '💎 Elmasların iade edildi',
          body: `${amount} elmas iade edildi: ${out.bankName ?? 'Coins Bank'} hesabına bozdurduğun elmaslar hesabına geri yüklendi.${why}`,
          data: { diamonds: out.diamonds, transfer: out.transfer, sale: id },
          link: '/cuzdan',
        },
  );
  if (!bankSelf)
    await systemNotice({
      target: out.bank,
      category: 'coins_bank',
      ref: `bozdurma-iade:${id}`,
      title: '💎 Bozdurma iade edildi',
      body: out.agency
        ? `Yönetim #${id} ajans hak edişi aktarımını reddetti: ${amount} elmas hesabından ajansa geri döndü.${why}`
        : `Yönetim #${id} bozdurmayı iade etti: ${amount} elmas hesabından satıcıya geri döndü.${why}`,
      data: { diamonds: out.diamonds, transfer: out.transfer, sale: id },
    });
  const { seller, bank, bankName, agency, ...rest } = out;
  return rest;
}

export const jetonRoutes = {
  /** Jeton Noktası accounts, for the app's bank list and the diamond sale: not myself, nobody blocked either way. */
  async 'GET /api/jeton/banks'(req) {
    const u = await auth(req);
    const r = await db.query(
      `SELECT id, name, avatar_url FROM users u WHERE role = 'coins_bank' AND deleted_at IS NULL AND id <> $1
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = $1))
        ORDER BY name`,
      [u.id],
    );
    return { banks: r.rows.map((x) => ({ id: x.id, name: x.name, avatarUrl: x.avatar_url ?? null })), mine: u.role === 'coins_bank' };
  },

  /** A Jeton Noktası sends coins from its stock to someone who paid it. */
  async 'POST /api/jeton/transfer'(req) {
    const u = await auth(req);
    if (u.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları jeton aktarabilir');
    const b = await readJson(req);
    const to = userId(b.to, 'alıcı');
    if (to === u.id) throw new HttpError(400, 'Kendine aktaramazsın');
    const coins = int(b.coins, 1, TRANSFER_MAX);
    if (!coins) throw new HttpError(400, 'Geçersiz jeton miktarı');
    // The receipt number is a payment record, like withdrawal details; the note is for the buyer to read
    // (GET /api/jeton/transfers), so it may not share contact details (contact-filter.mjs).
    const paymentRef = optional(b.paymentRef, 100, 'Ödeme referansı');
    const note = await assertClean(optional(b.note, 200, 'Not'), u, 'jeton.transfer', 'note');
    if (await blockedBetween(u.id, to)) throw new HttpError(403, 'Bu kişiye jeton aktaramazsın');
    const ip = clientIp(req);
    const out = await once(u.id, 'coin', b.ref, async (c) => {
      const rows = await lockUsers(c, [u.id, to]);
      if (!rows.has(to)) throw new HttpError(404, 'Alıcı bulunamadı');
      await claimRef(c, u.id, 'coin', b.ref);
      const transfer = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, payment_ref, note, actor, ip, ref) VALUES ('bank_sale', $1, $2, $3, $4, $5, $1, $6, $7) RETURNING id",
        [u.id, to, coins, paymentRef, note, ip, b.ref],
      );
      const detail = { transfer, ...(paymentRef && { paymentRef }) };
      const parts = await spendCoins(c, u.id, coins, 'Jeton Noktası satışı', b.ref, to, { actor: u.id, detail, capped: false });
      // Each portion keeps the longer lock of where the bank got it (a store purchase stays 7 days).
      const portions = parts.map((p) => ({ channel: 'jeton_noktasi', amount: p.amount, lockHours: p.lockHours, transferId: transfer, sourceLot: p.lot, sourceUser: u.id }));
      await creditCoins(c, to, portions, 'Jeton Noktası yüklemesi', `${b.ref}-in`, u.id, { actor: u.id, detail });
      // The sale is management's money now: every coin at the Coins Bank sale value less the fire. Once, with the
      // transfer (a repeated request never gets here).
      await queueSale(c, { key: `jeton-satis-${transfer}`, bank: u.id, kurus: bankSaleKurus(coins) });
      // VIP points (owners, 24 Nov 2026): coins bought at a Jeton Noktası count as a store purchase does.
      await addVipPoints(c, to, coins, 'jeton_noktasi', b.ref);
    });
    // The buyer reads it in Mesajlar › SimilarClub Sistem, with a push (owners, 12 Dec 2026: "hesabınıza x miktar
    // y coins bank tarafından yüklenmiştir"). Once per transfer: a repeated request writes nothing again.
    if (!out.replay) {
      const transfer = await findTransfer(u.id, b.ref);
      if (transfer?.id) {
        const n = coins.toLocaleString('tr-TR');
        await systemNotice({ target: to, category: 'coins_bank', ref: `coins_bank:${transfer.id}`, title: '🪙 Hesabına jeton yüklendi', body: `Hesabınıza ${n} jeton ${u.name} Coins Bank tarafından yüklenmiştir.`, data: { coins, transfer: transfer.id }, link: '/cuzdan' });
      }
      return { ...out, transfer };
    }
    return { ...out, transfer: await findTransfer(u.id, b.ref) };
  },

  /**
   * Anında bozdur: a host sells unlocked diamonds to a Jeton Noktası. The diamonds leave at once and reach the bank as
   * the same diamonds (owners, 29 Nov 2026: "elmas transferi elmasa işler"), unlocked and with no counterparty (they
   * are no gift: no Yankı points); the bank owes the host their value in TL (valueTl), outside the app, and turns
   * them into coins with Çevir when it wants. A bank can't take them out (streamer-rule.mjs cashOutOf: no Para Çek,
   * no sale to another bank). The transfer row has coins 0 (144).
   */
  async 'POST /api/jeton/sell-diamonds'(req) {
    const u = await auth(req);
    const b = await readJson(req);
    const bank = userId(b.bank, 'Coins Bank');
    if (bank === u.id) throw new HttpError(400, 'Kendi Coins Bank hesabına bozduramazsın');
    // The host is paid at the payout rate (Canlı ayarlar › payout_usd_try); the bank's coins, at the coin value in
    // effect, are worth what it pays plus its fee. At least Canlı ayarlar › sell_min_usd of diamonds (catalog.mjs
    // sellMinDiamonds; owners, 18 Dec 2026: 10 USD).
    const s = live();
    const diamonds = int(b.diamonds, sellMinDiamonds(s), DIAMONDS_MAX);
    if (!diamonds) throw new HttpError(400, sellMinText(s));
    const valueTl = diamondValueTl(diamonds, s.payoutUsdTry, s.diamondsPerUsd);
    if (await blockedBetween(u.id, bank)) throw new HttpError(403, 'Bu Coins Bank ile işlem yapamazsın');
    const ip = clientIp(req);
    const out = await once(u.id, 'diamond', b.ref, async (c) => {
      const rows = await lockUsers(c, [u.id, bank]);
      if (rows.get(bank)?.role !== 'coins_bank') throw new HttpError(404, 'Jeton Noktası bulunamadı');
      await claimRef(c, u.id, 'diamond', b.ref);
      // The bank pays the seller outside the app: taking money out, as Para Çek is (streamer-rule.mjs).
      await assertCashOut(c, u.id);
      // Play money never turns into money (wallet.mjs everHadPlayMoney), as with Para Çek and agency payouts: on a
      // server or database with test coins no diamond is provably paid for, so none is sold for TL either.
      if (PLAY_MONEY || (await everHadPlayMoney(c))) throw new HttpError(409, "Bu sunucuda test jetonu var; elmas Jeton Noktası'na bozdurulamaz");
      // Ödeme güvenliği (finance-guard.mjs): money leaves at once here, with nobody to look first. The breaker, the
      // account's block and limits, the daily limit (with today's requests); an unusual sale is refused and Para Çek,
      // where staff look first, stays open.
      await assertPayoutsOpen(c, 'user');
      const lim = await assertCashOutLimits(c, u.id, diamonds);
      const review = await reviewOf(c, u.id, diamonds, { perUsd: s.diamondsPerUsd, lim });
      if (review.length)
        throw Object.assign(new HttpError(409, 'Bu bozdurma güvenlik incelemesi gerektiriyor. Elmasların hesabında; Para Çek ile talep açarsan ekip inceleyip öder.'), {
          extra: { code: 'under_review' },
          afterRollback: async (c2) => {
            await financeLog(c2, { actor: u.id, action: 'sale.refused', target: `user:${u.id}`, detail: { bank, diamonds, valueTl, review }, ip });
            if (Date.now() - (refusedSaleNotice.get(u.id) ?? 0) > 3_600_000) {
              refusedSaleNotice.set(u.id, Date.now());
              notifyAdmins("Jeton Noktası'na bozdurma durduruldu", `${diamonds.toLocaleString('tr-TR')} elmas: ${reviewText(review)}`.slice(0, 300), { user: u.id });
            }
          },
        });
      const transfer = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, diamonds, value_tl, actor, ip, ref) VALUES ('diamond_sale', $1, $2, 0, $3, $4, $1, $5, $6) RETURNING id",
        [u.id, bank, diamonds, valueTl, ip, b.ref],
      );
      await spendDiamonds(c, u.id, diamonds, "Jeton Noktası'na bozduruldu", b.ref, bank, { channel: 'bozdurma', detail: { transfer, valueTl } });
      // The bank's row names the seller (Dec 2026: its history said only "alınan elmas", and the owners couldn't tell
      // who had sold): their name and number, as at the sale. Still no counterparty: no gift, no Yankı points.
      const no = publicNoOf(u);
      await move(c, bank, 'diamond', diamonds, `Elmas bozdurma: ${String(u.name ?? '').slice(0, 60)}${no ? ` (ID ${no})` : ''}`, `${b.ref}-in`, null, {
        channel: 'bozdurma',
        actor: u.id,
        detail: { transfer, from: u.id, fromNo: no, valueTl },
      });
      await financeLog(c, { actor: u.id, action: 'sale.diamonds', target: `transfer:${transfer}`, after: { diamonds, valueTl }, detail: { bank, payUsdTry: s.payoutUsdTry, diamondsPerUsd: s.diamondsPerUsd }, ip });
      // The bank hears of it once the sale is on record; a repeated request never gets here.
      afterCommit(c, () => diamondsArrivedNotice({ bank, transfer, diamonds, valueTl, seller: String(u.name ?? '').slice(0, 60), no }));
    });
    return { ...out, transfer: await findTransfer(u.id, b.ref) };
  },

  /**
   * A Jeton Noktası's buyers: the people who wrote to it lately (that is how they reach it), newest first; deleted
   * accounts and blocks either way left out. Nothing is stored for this: it is read from the messages. Each comes with
   * their 8-digit number and when they last wrote (owners, 29 Nov 2026: with many messages the bank must tell people
   * apart and find them; anyone else is found by number, GET /api/lookup). An older app reads id, name and photo.
   */
  async 'GET /api/jeton/buyers'(req) {
    const u = await auth(req);
    if (u.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları');
    const r = await db.query(
      `${PLAN_PER_CALL} SELECT p.id, p.name, p.avatar_url, p.public_no, m.last_at FROM (SELECT sender, max(id) AS last, max(created_at) AS last_at FROM messages WHERE recipient = $1 GROUP BY sender) m
         JOIN users p ON p.id = m.sender
        WHERE p.deleted_at IS NULL AND p.id <> $1
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = p.id) OR (b.blocker = p.id AND b.blocked = $1))
        ORDER BY m.last DESC LIMIT 100`,
      [u.id],
    );
    return { buyers: r.rows.map((x) => ({ id: x.id, name: x.name, avatarUrl: x.avatar_url ?? null, publicNo: publicNoOf(x), lastAt: x.last_at?.toISOString() ?? null })) };
  },

  async 'GET /api/jeton/transfers'(req, url) {
    const u = await auth(req);
    // A wholesale take-back (wholesale_reverse, Dec 2026) has the bank on both sides: an older APK has no line for it
    // and would show it as "Jeton satışı" to the bank itself, so only an app that sends ?kinds=2 gets those rows. A
    // diamond sale's return (diamond_sale_reverse, 0 coins) likewise reads "+0 jeton" there: ?kinds=3 only.
    const k = Number(url.searchParams.get('kinds')) || 1;
    // Tanıtım jetonu (no Coins Bank in it) is the wallet's, never this Coins Bank history's.
    const hide = ['promo', 'promo_reverse', ...(k < 2 ? ['wholesale_reverse'] : []), ...(k < 3 ? ['diamond_sale_reverse'] : [])];
    const r = await db.query(
      `${PLAN_PER_CALL} ${TRANSFER_SELECT} WHERE (t.from_user = $1 OR t.to_user = $1) AND t.kind NOT IN (${hide.map((x) => `'${x}'`).join(', ')}) ORDER BY t.id DESC LIMIT 100`,
      [u.id],
    );
    return { rows: r.rows.map(transferOf) };
  },

  /**
   * Elmas bozdurma iadesi: a Jeton Noktası's incoming diamond sales (newest first, 100), each with who sold (name and
   * number), the diamonds, their TL, the time, its return if any and whether it may give it back now (returnable, why).
   */
  async 'GET /api/jeton/diamond-sales'(req) {
    const u = await auth(req);
    if (u.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları');
    const [r, st] = await Promise.all([db.query(`${PLAN_PER_CALL} ${SALE_SELECT} AND t.to_user = $1 ORDER BY t.id DESC LIMIT 100`, [u.id]), diamondState(db, u.id)]);
    return { sales: r.rows.map((s) => saleOf(s, saleReturnBlock(s, { bank: true, bankDiamonds: st.withdrawable }))), returnDays: SALE_RETURN_DAYS };
  },

  /** İade et / Reddet: the bank gives one of its incoming diamond sales back (it has not paid the seller). */
  async 'POST /api/jeton/diamond-sales/return'(req) {
    const u = await auth(req);
    if (u.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları');
    const b = await readJson(req);
    const id = int(b.transfer, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz bozdurma');
    const reason = text(b.reason, 1, 150, 'Neden');
    return reverseDiamondSale(id, { actor: u.id, bankSelf: true, reason, ip: clientIp(req) });
  },

  /** Ödendi: the bank paid one of its incoming diamond sales outside the app (once; no return after). */
  async 'POST /api/jeton/diamond-sales/paid'(req) {
    const u = await auth(req);
    if (u.role !== 'coins_bank') throw new HttpError(403, 'Yalnızca Coins Bank hesapları');
    const b = await readJson(req);
    const id = int(b.transfer, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz bozdurma');
    const note = optional(b.note, 150, 'Not');
    return markSalePaid(id, { actor: u.id, bankSelf: true, note, ip: clientIp(req) });
  },

  /** Turns an account into a Jeton Noktası (or back). Staff accounts can't be, nor the team's test accounts (crew-rule.mjs). */
  async 'POST /api/admin/jeton/bank'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const target = userId(b.user);
    if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'enabled true veya false olmalı');
    const role = b.enabled ? 'coins_bank' : 'user';
    if (b.enabled && (await isCrew(db, target))) throw new HttpError(409, 'Ekip test hesabı Coins Bank olamaz');
    return tx(async (c) => {
      const r = await c.query("UPDATE users SET role = $2 WHERE id = $1 AND deleted_at IS NULL AND role IN ('user', 'coins_bank') RETURNING role", [target, role]);
      if (!r.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı veya yetkili hesabı');
      await audit(c, a.id, b.enabled ? 'jeton.bank.on' : 'jeton.bank.off', target, {}, clientIp(req));
      return { role };
    });
  },

  /**
   * Management makes coins into a Jeton Noktası's account (the panel's "üretim"), against its own receipt. Stock, at
   * no price (owners, 17 Dec 2026): a coin of it is money when the bank sells it (queueSale), so a price here would
   * count it twice. A price other than 0 is refused (an older panel sent one).
   */
  async 'POST /api/admin/jeton/wholesale'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const bank = userId(b.bank, 'Jeton Noktası');
    const coins = int(b.coins, 1, TRANSFER_MAX * 10);
    if (!coins) throw new HttpError(400, 'Geçersiz jeton miktarı');
    const paymentRef = text(b.paymentRef, 1, 100, 'Ödeme referansı');
    const note = optional(b.note, 200, 'Not');
    if (b.priceTl !== undefined && b.priceTl !== null && b.priceTl !== '' && tlOf(b.priceTl, 'Toptan fiyat') !== 0)
      throw new HttpError(400, 'Üretim fiyatsız yapılır: Coins Bank bu jetonları sattıkça her satış, satış değerinden fire düşülerek gelir yazılır (Canlı ayarlar › Jeton Noktası).');
    const priceTl = 0;
    const ip = clientIp(req);
    const out = await once(bank, 'coin', b.ref, async (c) => {
      const rows = await lockUsers(c, [bank]);
      if (rows.get(bank)?.role !== 'coins_bank') throw new HttpError(404, 'Jeton Noktası bulunamadı');
      await claimRef(c, bank, 'coin', b.ref);
      const transfer = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, payment_ref, note, actor, ip, ref) VALUES ('wholesale', NULL, $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
        [bank, coins, priceTl, paymentRef, note, a.id, ip, b.ref],
      );
      await creditCoins(c, bank, [{ channel: 'toptan', amount: coins, transferId: transfer }], 'Toptan jeton alımı', b.ref, null, { actor: a.id, detail: { transfer, paymentRef, priceTl } });
      await audit(c, a.id, 'jeton.wholesale', bank, { transfer, coins, priceTl, paymentRef }, ip);
    });
    const transfer = await findTransfer(a.id, b.ref);
    // The bank hears of its new stock with the cash sound (topup-notice.mjs), once per transfer.
    if (!out.replay && transfer?.id) void topupNotice({ target: bank, ref: `wholesale:${transfer.id}`, coins, source: 'stock' });
    return { ...out, transfer };
  },

  /**
   * Yönetim jeton yüklemesi (owners, 22 Nov 2026): management's loads, its Jeton Noktası accounts with their stock, and
   * the TL value of 1,000 coins at the wholesale formula (the panel starts its calculator from it).
   */
  async 'GET /api/admin/jeton/loads'(req, url) {
    await admin(req);
    const bank = url.searchParams.get('bank');
    const one = bank && /^[0-9a-f-]{36}$/.test(bank);
    const [loads, banks, wholesales, promos] = await Promise.all([
      db.query(`${LOADS_SELECT}${one ? ' AND t.from_user = $1' : ''} ORDER BY t.id DESC LIMIT 200`, one ? [bank] : []),
      db.query("SELECT id, name, public_no, coins FROM users WHERE role = 'coins_bank' AND deleted_at IS NULL ORDER BY name"),
      db.query(`${WHOLESALES_SELECT}${one ? ' AND t.to_user = $1' : ''} ORDER BY t.id DESC LIMIT 100`, one ? [bank] : []),
      db.query(`${PROMOS_SELECT} ORDER BY t.id DESC LIMIT 200`),
    ]);
    return {
      loads: loads.rows.map(loadOf),
      // Added Dec 2026 (an older panel doesn't read it): the stock made (wholesale), each with its take-back if any.
      wholesales: wholesales.rows.map(wholesaleOf),
      // Tanıtım jetonları (24 Dec 2026; an older panel doesn't read it), whichever bank is chosen: none is theirs.
      promos: promos.rows.map(loadOf),
      banks: banks.rows.map((x) => ({ id: x.id, name: x.name, publicNo: x.public_no === null ? null : String(x.public_no), coins: Number(x.coins) })),
      rateTl: wholesaleTl(1000, live().wholesaleTl),
    };
  },

  /**
   * Management passes coins from its own Jeton Noktası account to a person who paid it (the panel's Süper yönetici:
   * the panel holds who may). As a Jeton Noktası sale, from the bank's stock (it must have them), the person's coins
   * a 'jeton_noktasi' lot that refunds follow; booked with what the person paid (valueTl) and the receipt.
   */
  async 'POST /api/admin/jeton/load'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const bank = userId(b.bank, 'Jeton Noktası');
    const to = userId(b.to, 'alıcı');
    if (to === bank) throw new HttpError(400, 'Jeton Noktası kendine yükleyemez');
    const coins = int(b.coins, 1, TRANSFER_MAX);
    if (!coins) throw new HttpError(400, 'Geçersiz jeton miktarı');
    const valueTl = tlOf(b.valueTl, 'Ödenen tutar');
    const paymentRef = optional(b.paymentRef, 100, 'Ödeme referansı');
    const note = optional(b.note, 200, 'Not');
    const ip = clientIp(req);
    const out = await once(bank, 'coin', b.ref, async (c) => {
      const rows = await lockUsers(c, [bank, to]);
      if (rows.get(bank)?.role !== 'coins_bank') throw new HttpError(404, 'Jeton Noktası bulunamadı');
      if (!rows.has(to)) throw new HttpError(404, 'Alıcı bulunamadı');
      await claimRef(c, bank, 'coin', b.ref);
      const transfer = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, payment_ref, note, actor, ip, ref) VALUES ('admin_load', $1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
        [bank, to, coins, valueTl, paymentRef, note, a.id, ip, b.ref],
      );
      const detail = { transfer, valueTl, ...(paymentRef && { paymentRef }) };
      const parts = await spendCoins(c, bank, coins, 'Yönetim jeton yüklemesi', b.ref, to, { actor: a.id, detail, capped: false });
      const portions = parts.map((p) => ({ channel: 'jeton_noktasi', amount: p.amount, lockHours: p.lockHours, transferId: transfer, sourceLot: p.lot, sourceUser: bank }));
      await creditCoins(c, to, portions, 'Jeton yüklemesi (yönetim)', `${b.ref}-in`, bank, { actor: a.id, detail });
      // What the person paid is management's money (the bank's stock is management's own: no coin of it was money yet).
      await queueSale(c, { key: `jeton-yukleme-${transfer}`, bank, kurus: hundredths(valueTl, 'Ödenen tutar') });
      // VIP points (owners, 24 Nov 2026): a management load counts too; taking it back takes them back (reverse).
      await addVipPoints(c, to, coins, 'admin_load', b.ref);
      await audit(c, a.id, 'jeton.admin_load', to, { transfer, bank, coins, valueTl, paymentRef }, ip);
    });
    const t = await db.query(`${LOADS_SELECT} AND t.from_user = $1 AND t.ref = $2`, [bank, b.ref]);
    const load = t.rowCount ? loadOf(t.rows[0]) : null;
    // The person hears of it with the cash sound (topup-notice.mjs), once per load.
    if (!out.replay && load?.id) void topupNotice({ target: to, ref: `admin_load:${load.id}`, coins, source: 'admin' });
    return { replay: out.replay, transfer: load };
  },

  /**
   * Tanıtım jetonu (owners, 24 Dec 2026: coins for showing the app, "maliyetsiz", apart from the Coins Bank's account):
   * management's free coins straight to a person. No bank's stock or sale moves, no money is booked (finance gets a
   * bonus_grant tanitim_jetonu) and no VIP points come; what they are for is asked (note).
   */
  async 'POST /api/admin/jeton/promo'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const to = userId(b.to, 'alıcı');
    const coins = int(b.coins, 1, TRANSFER_MAX);
    if (!coins) throw new HttpError(400, 'Geçersiz jeton miktarı');
    const note = optional(typeof b.note === 'string' ? b.note.trim() : b.note, 200, 'Not');
    if (!note) throw new HttpError(400, 'Ne için verildiğini yaz');
    const ip = clientIp(req);
    const out = await once(to, 'coin', b.ref, async (c) => {
      const row = (await lockUsers(c, [to])).get(to);
      if (!row) throw new HttpError(404, 'Alıcı bulunamadı');
      // A bank would sell them on as its stock.
      if (row.role === 'coins_bank') throw new HttpError(409, 'Coins Bank hesabına tanıtım jetonu verilmez; stok için Jeton üret kullan');
      await claimRef(c, to, 'coin', b.ref);
      const transfer = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, note, actor, ip, ref) VALUES ('promo', NULL, $1, $2, 0, $3, $4, $5, $6) RETURNING id",
        [to, coins, note, a.id, ip, b.ref],
      );
      await creditCoins(c, to, [{ channel: 'tanitim', amount: coins, transferId: transfer }], 'Tanıtım jetonu', b.ref, null, { actor: a.id, detail: { transfer } });
      await audit(c, a.id, 'jeton.promo', to, { transfer, coins, note }, ip);
    });
    const t = await db.query(`${PROMOS_SELECT} AND t.to_user = $1 AND t.actor = $2 AND t.ref = $3`, [to, a.id, b.ref]);
    const load = t.rowCount ? loadOf(t.rows[0]) : null;
    if (!out.replay && load?.id) void topupNotice({ target: to, ref: `promo:${load.id}`, coins, source: 'promo' });
    return { replay: out.replay, transfer: load };
  },

  /**
   * A wrong load taken back (management only; a Tanıtım jetonu too: its coins go to nobody, as no bank gave them): the coins of that load still unspent in the person's account go back
   * to the bank, those a pending bond or a paid message waiting for its answer holds included (those end as withdrawn,
   * else their coins would come back to the person after the take-back); what they spent already stays spent (said in
   * the answer, with escrowCoins: the part that was held). Once per load.
   */
  async 'POST /api/admin/jeton/reverse'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.transfer, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz yükleme');
    // Why (the panel asks): kept on the take-back's row and in the audit.
    const reason = optional(b.reason, 150, 'Neden');
    const ip = clientIp(req);
    let endedBonds = [];
    const out = await tx(async (c) => {
      const load = (await c.query("SELECT * FROM coin_transfers WHERE id = $1 AND kind IN ('admin_load', 'promo')", [id])).rows[0];
      if (!load) throw new HttpError(404, 'Yönetim yüklemesi bulunamadı');
      const promo = load.kind === 'promo';
      // The load's lots in the person's account: made with it, never more.
      const lotIds = (await c.query('SELECT id FROM coin_lots WHERE transfer_id = $1 AND user_id = $2 ORDER BY id', [id, load.to_user])).rows.map((l) => Number(l.id));
      // Every account written here is locked in one id-ordered statement, as the store refund does (refundPurchase): the
      // bank, the person, and the other side of each pending bond or paid message holding the load's coins (ending it
      // names them). One the person started while we waited shows when read again: those locks go (ROLLBACK TO
      // SAVEPOINT) and the bigger set is locked, in order again.
      const others = async () => (await c.query(LOAD_ESCROW_PEOPLE, [load.to_user, lotIds])).rows.map((x) => x.id);
      const want = new Set([...(promo ? [] : [load.from_user]), load.to_user, ...(await others())]);
      for (let round = 0; ; round++) {
        if (round > 20) throw new HttpError(503, 'Geri alma şu an yapılamadı, biraz sonra tekrar dene');
        await c.query('SAVEPOINT reverse_locks');
        await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...want]]);
        const now = await others();
        if (now.every((u) => want.has(u))) {
          await c.query('RELEASE SAVEPOINT reverse_locks');
          break;
        }
        await c.query('ROLLBACK TO SAVEPOINT reverse_locks');
        now.forEach((u) => want.add(u));
      }
      if ((await c.query('SELECT 1 FROM coin_transfers WHERE reverses = $1', [id])).rowCount) throw new HttpError(409, 'Bu yükleme zaten geri alındı');
      const before = Number((await c.query('SELECT coins FROM users WHERE id = $1', [load.to_user])).rows[0].coins);
      // The load's coins a pending bond or a paid message holds go back on its lots first (the rest of what those held
      // stays the person's): left there, they would come back to the person after this take-back, which runs once.
      const bonds = await withdrawLoadBonds(c, load.to_user, lotIds);
      const messages = await withdrawLoadHolds(c, load.to_user, lotIds);
      const held = [...bonds, ...messages].reduce((s, x) => s + x.coins, 0);
      endedBonds = bonds.map((x) => x.id);
      const lots = (await c.query('SELECT id, channel, remaining, lock_hours FROM coin_lots WHERE transfer_id = $1 AND user_id = $2 AND remaining > 0 ORDER BY id', [id, load.to_user])).rows;
      let balance = Number((await c.query('SELECT coins FROM users WHERE id = $1', [load.to_user])).rows[0].coins);
      const taken = [];
      for (const l of lots) {
        const take = Math.min(Number(l.remaining), balance);
        if (take <= 0) break;
        await c.query('UPDATE coin_lots SET remaining = remaining - $2 WHERE id = $1', [l.id, take]);
        taken.push({ lot: Number(l.id), channel: l.channel, amount: take, lockHours: Number(l.lock_hours) });
        balance -= take;
      }
      const coins = taken.reduce((s, x) => s + x.amount, 0);
      if (!coins) throw new HttpError(409, 'Bu yüklemenin jetonlarının hepsi harcanmış; geri alınacak jeton yok');
      const back = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, note, actor, ip, ref, reverses) VALUES ($9, $1, $2, $3, NULL, $4, $5, $6, $7, $8) RETURNING id",
        [load.to_user, promo ? load.to_user : load.from_user, coins, `#${id} yüklemesi geri alındı${reason ? `: ${reason}` : ''}`.slice(0, 200), a.id, ip, `geri:${id}`, id, promo ? 'promo_reverse' : 'admin_reverse'],
      );
      const detail = { transfer: back, reverses: id };
      // Server refs (':'): no phone can take them first.
      // Both phones read their balance again once this commits (live-line.mjs).
      lineWallet(c, promo ? [load.to_user] : [load.to_user, load.from_user]);
      await move(c, load.to_user, 'coin', -coins, promo ? 'Tanıtım jetonu geri alındı' : 'Yanlış jeton yüklemesi geri alındı', `jeton-geri:${id}`, load.from_user, {
        channel: promo ? 'tanitim' : 'jeton_noktasi',
        actor: a.id,
        detail: { ...detail, lots: taken.map(({ lot, channel, amount }) => ({ lot, channel, amount })) },
      });
      // One portion back per lot taken, pointing at it and keeping its lock: coins that came from a store purchase keep
      // the store lock in the bank and stay on the purchase's trail (purchase lot → load lot → this one), so a refund of
      // that purchase still finds them. A plain fresh 'toptan' lot would wash them clean.
      if (!promo) await creditCoins(
        c,
        load.from_user,
        taken.map((t) => ({ channel: 'toptan', amount: t.amount, lockHours: t.lockHours, transferId: back, sourceLot: t.lot, sourceUser: load.to_user })),
        'Geri alınan yönetim yüklemesi',
        `jeton-geri:${id}-in`,
        load.to_user,
        { actor: a.id, detail },
      );
      // The money booked for the load (queueSale) goes back for the share of its coins that came back: they are the
      // bank's unsold stock again, money again when it sells them.
      const booked = (await c.query('SELECT event FROM finance_outbox WHERE key = $1', [`jeton-yukleme-${id}`])).rows[0];
      if (booked) {
        const all = hundredths(Number(booked.event.amount), 'Tutar');
        const kurus = coins >= Number(load.coins) ? all : Math.round((all * coins) / Number(load.coins));
        if (kurus > 0)
          await queueEvent(c, { type: 'refund', idempotency_key: `jeton-yukleme-geri-${id}`, occurred_at: new Date().toISOString(), original_key: `jeton-yukleme-${id}`, amount: tlText(kurus), reason: 'Yönetim yüklemesi geri alındı' });
      }
      // A wrong load gives no VIP points: all of it comes off, spent coins too (never below 0).
      if (!promo) await addVipPoints(c, load.to_user, -Number(load.coins), 'admin_reverse', `geri:${id}`);
      // escrowCoins (added Dec 2026; an older panel reads coins, spent and transfer): the part of `coins` that waited in
      // a pending bond or paid message, which ended (their ids in the audit).
      const escrowCoins = Math.min(held, coins);
      await audit(
        c,
        a.id,
        promo ? 'jeton.promo_reverse' : 'jeton.admin_reverse',
        load.to_user,
        {
          load: id,
          transfer: back,
          coins,
          spent: Number(load.coins) - coins,
          escrowCoins,
          ...(bonds.length && { bonds: bonds.map((x) => x.id) }),
          ...(messages.length && { messages: messages.map((x) => x.id) }),
          reason,
          before: { coins: before },
          after: { coins: balance },
        },
        ip,
      );
      return { coins, spent: Number(load.coins) - coins, transfer: Number(back), escrowCoins };
    });
    // Both people of each bond it ended are told now, not at the next sweep (bond-life.mjs).
    for (const bond of endedBonds) await tellStatus(bond);
    return out;
  },

  /**
   * A wrong wholesale ("Jeton üret" with a wrong amount or price) taken back (management only, with a reason): the
   * part of that stock the bank still holds leaves it; what it sold or loaded on already stays with those people. Once
   * per wholesale. Booked at its share of the price (priceTl × taken / made), which finance-sync.mjs sends as a refund
   * of the wholesale's sale (a free one's coins as a spend). Its coin_transfers row is a wholesale_reverse with the bank
   * on both sides (to_user can't be empty; the coins go to nobody).
   */
  async 'POST /api/admin/jeton/wholesale/reverse'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.transfer, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz üretim');
    const reason = text(b.reason, 1, 150, 'Neden');
    const ip = clientIp(req);
    return tx(async (c) => {
      const w = (await c.query("SELECT * FROM coin_transfers WHERE id = $1 AND kind = 'wholesale'", [id])).rows[0];
      if (!w) throw new HttpError(404, 'Toptan üretim bulunamadı');
      const bank = w.to_user;
      await lockUsers(c, [bank]);
      if ((await c.query('SELECT 1 FROM coin_transfers WHERE reverses = $1', [id])).rowCount) throw new HttpError(409, 'Bu üretim zaten geri alındı');
      // The wholesale's own lot (creditCoins: transferId = the wholesale) and the lots its coins came back to the bank
      // in (a load taken back), read with the bank locked: only the bank's own spends change them.
      const lots = (await c.query(WHOLESALE_TRAIL, [id, bank])).rows;
      const before = Number((await c.query('SELECT coins FROM users WHERE id = $1', [bank])).rows[0].coins);
      const unsold = lots.reduce((s, l) => s + Number(l.remaining), 0);
      const taken = [];
      let left = before;
      for (const l of lots) {
        const n = Math.min(Number(l.remaining), left);
        if (n <= 0) break;
        taken.push({ lot: Number(l.id), channel: 'toptan', amount: n });
        left -= n;
      }
      const take = taken.reduce((s, x) => s + x.amount, 0);
      if (!(take > 0)) throw new HttpError(409, 'Bu üretimin jetonlarının hepsi satılmış veya yüklenmiş; geri alınacak jeton yok');
      const made = Number(w.coins);
      const price = w.value_tl === null ? null : Number(w.value_tl);
      // Its share of the price, to the kuruş; all of it when all comes back.
      const priceTl = price === null ? null : take === made ? price : Math.round(price * 100 * (take / made)) / 100;
      const back = await insertTransfer(
        c,
        "INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, note, actor, ip, ref, reverses) VALUES ('wholesale_reverse', $1, $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
        [bank, take, priceTl, `#${id} üretimi geri alındı: ${reason}`.slice(0, 200), a.id, ip, `toptan-geri:${id}`, id],
      );
      for (const t of taken) await c.query('UPDATE coin_lots SET remaining = remaining - $2 WHERE id = $1', [t.lot, t.amount]);
      // The wholesale's ledger row: finance-sync.mjs sends the take-back against the event it sent for it.
      const orig = (await c.query("SELECT id, detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2 AND amount > 0", [bank, w.ref])).rows[0];
      const booked = orig?.detail?.priceTl !== undefined;
      // Server ref (':'): no phone can take it first.
      lineWallet(c, [bank]);
      await move(c, bank, 'coin', -take, 'Toptan üretim geri alındı', `jeton-toptan-geri:${id}`, null, {
        channel: 'toptan',
        actor: a.id,
        detail: {
          transfer: back,
          reverses: id,
          // Only for a wholesale whose price went to finance (an older one without detail.priceTl sent nothing).
          ...(orig && booked && { wholesaleLedger: Number(orig.id), priceTl: priceTl ?? 0, wholesalePriceTl: Number(orig.detail.priceTl) }),
          lots: taken,
        },
      });
      await audit(
        c,
        a.id,
        'jeton.wholesale_reverse',
        bank,
        { wholesale: id, transfer: back, coins: take, sold: made - take, priceTl, reason, before: { coins: before, unsold }, after: { coins: before - take, unsold: unsold - take } },
        ip,
      );
      return { coins: take, sold: made - take, priceTl, transfer: Number(back) };
    });
  },

  /** Elmas bozdurmaları for staff (the panel's Jeton Noktası page): every bank's, or one bank's (?bank=), newest first. */
  async 'GET /api/admin/jeton/diamond-sales'(req, url) {
    await admin(req);
    const bank = url.searchParams.get('bank') ? userId(url.searchParams.get('bank'), 'Jeton Noktası') : null;
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
    const r = await db.query(`${PLAN_PER_CALL} ${SALE_SELECT}${bank ? ' AND t.to_user = $2' : ''} ORDER BY t.id DESC LIMIT $1`, bank ? [limit, bank] : [limit]);
    const ids = [...new Set(r.rows.map((s) => s.to_user))];
    const have = new Map(await Promise.all(ids.map(async (id) => [id, (await diamondState(db, id)).withdrawable])));
    return { sales: r.rows.map((s) => saleOf(s, saleReturnBlock(s, { bankDiamonds: have.get(s.to_user) }))), returnDays: SALE_RETURN_DAYS };
  },

  /** A diamond sale given back by staff (the bank says it didn't pay, or a dispute): in full, once, with a reason. */
  async 'POST /api/admin/jeton/diamond-sales/return'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.transfer, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz bozdurma');
    const reason = text(b.reason, 1, 150, 'Neden');
    return reverseDiamondSale(id, { actor: a.id, bankSelf: false, reason, ip: clientIp(req) });
  },

  /** Ödendi for staff: a bank paid this diamond sale outside the app (any bank's, once; no return after). */
  async 'POST /api/admin/jeton/diamond-sales/paid'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.transfer, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz bozdurma');
    const note = optional(b.note, 150, 'Not');
    return markSalePaid(id, { actor: a.id, bankSelf: false, note, ip: clientIp(req) });
  },

  /**
   * Jeton Noktası figures for a period of Turkey days (from, to: YYYY-MM-DD, both included; default this month so far):
   * per bank and in total, the coins sold to people, management's loads (with what the people paid) and their
   * take-backs, the diamonds bought from hosts (with the TL the banks owe them), the stock made (wholesale) and its
   * take-backs; and each bank's balance now. Read-only, from coin_transfers (finance-sync.mjs sends no transfer).
   */
  async 'GET /api/admin/jeton/summary'(req, url) {
    await admin(req);
    const { from, to } = await periodOf(url);
    const r = await db.query(
      // A load taken back (admin_reverse) has no TL of its own: it counts its load's TL in the share of coins that came
      // back (all of it when all came back), so the panel can show what the banks really kept.
      `SELECT CASE WHEN t.kind IN ('bank_sale', 'admin_load', 'wholesale_reverse', 'diamond_sale_reverse') THEN t.from_user ELSE t.to_user END AS bank, CASE WHEN ${treatSale('t')} THEN 'treat' ELSE t.kind END AS kind,
              count(*) AS n, coalesce(sum(t.coins), 0) AS coins, coalesce(sum(t.diamonds), 0) AS diamonds,
              coalesce(sum(CASE WHEN t.kind = 'admin_reverse'
                                THEN CASE WHEN t.coins = o.coins THEN o.value_tl ELSE round(o.value_tl * t.coins / nullif(o.coins, 0), 2) END
                                ELSE t.value_tl END), 0) AS tl
         FROM coin_transfers t LEFT JOIN coin_transfers o ON t.kind = 'admin_reverse' AND o.id = t.reverses
        WHERE t.created_at >= ($1::date::timestamp AT TIME ZONE 'Europe/Istanbul') AND t.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')
        GROUP BY 1, 2`,
      [from, to],
    );
    const ids = [...new Set(r.rows.map((x) => x.bank).filter(Boolean))];
    // Every bank now, and any account that was one in the period (turned back since: its figures still count).
    const people = await db.query(
      "SELECT id, name, public_no, coins, diamonds, (role = 'coins_bank' AND deleted_at IS NULL) AS active FROM users WHERE (role = 'coins_bank' AND deleted_at IS NULL) OR id = ANY($1::uuid[]) ORDER BY name",
      [ids],
    );
    const banks = new Map(
      people.rows.map((p) => [p.id, { id: p.id, name: p.name, publicNo: p.public_no === null ? null : String(p.public_no), active: p.active, coins: Number(p.coins), diamonds: Number(p.diamonds), ...emptySums() }]),
    );
    const total = { coins: 0, diamonds: 0, ...emptySums() };
    for (const x of r.rows) {
      const key = SUMMARY_KINDS[x.kind];
      if (!key || !banks.has(x.bank)) continue;
      addTo(banks.get(x.bank), key, x);
      addTo(total, key, x);
    }
    // Ödendi / ödenecek: the period's diamond sales not given back, paid or not (migration 297).
    const owed = await db.query(
      `SELECT t.to_user AS bank, (p.transfer IS NOT NULL) AS paid, count(*) AS n, coalesce(sum(t.diamonds), 0) AS diamonds, coalesce(sum(t.value_tl), 0) AS tl
         FROM coin_transfers t LEFT JOIN diamond_sale_paid p ON p.transfer = t.id
        WHERE t.kind = 'diamond_sale' AND ${IN_PERIOD.replaceAll('created_at', 't.created_at')}
          AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id)
        GROUP BY 1, 2`,
      [from, to],
    );
    for (const x of owed.rows) {
      const key = x.paid ? 'diamondPaid' : 'diamondOwed';
      if (!banks.has(x.bank)) continue;
      addTo(banks.get(x.bank), key, x);
      addTo(total, key, x);
    }
    // What the sales were booked at to finance, per bank (the rows above carry no TL for a sale).
    const sales = await db.query(`SELECT id, from_user FROM coin_transfers s WHERE kind = 'bank_sale' AND NOT ${treatSale('s')} AND ${IN_PERIOD}`, [from, to]);
    const values = await saleValues(sales.rows.map((x) => Number(x.id)));
    for (const x of sales.rows) {
      const bk = banks.get(x.from_user);
      if (!bk) continue;
      const kurus = values.get(Number(x.id)) ?? 0;
      bk.sold.tl = (hundredths(bk.sold.tl, 'TL') + kurus) / 100;
      total.sold.tl = (hundredths(total.sold.tl, 'TL') + kurus) / 100;
    }
    // The balances now: of the banks open today.
    for (const bk of banks.values()) if (bk.active) (total.coins += bk.coins), (total.diamonds += bk.diamonds);
    return { from, to, banks: [...banks.values()], total };
  },

  /**
   * Coins Bank sales for a period of Turkey days (from, to: as the summary), newest first, at most 1.000: each Jeton
   * Noktası sale to a person and each management load, with the TL it was booked at to finance (SALE_VALUES; a load
   * taken back less what went back; never a treat, treat-sales.mjs). The finance panel's Coins Bank card lists them.
   */
  async 'GET /api/admin/jeton/sales'(req, url) {
    await admin(req);
    const { from, to } = await periodOf(url);
    const r = await db.query(
      `SELECT t.id, t.kind, t.coins, t.created_at, b.name AS bank_name, b.public_no AS bank_no, p.name AS to_name, p.public_no AS to_no
         FROM coin_transfers t LEFT JOIN users b ON b.id = t.from_user JOIN users p ON p.id = t.to_user
        WHERE t.kind IN ('bank_sale', 'admin_load') AND NOT ${treatSale('t')} AND ${IN_PERIOD.replaceAll('created_at', 't.created_at')} ORDER BY t.id DESC LIMIT 1000`,
      [from, to],
    );
    const values = await saleValues(r.rows.map((x) => Number(x.id)));
    return {
      from,
      to,
      rows: r.rows.map((x) => ({
        id: Number(x.id),
        kind: x.kind,
        at: x.created_at,
        bank: { name: x.bank_name ?? null, publicNo: publicNoOf({ public_no: x.bank_no }) },
        to: { name: x.to_name ?? null, publicNo: publicNoOf({ public_no: x.to_no }) },
        coins: Number(x.coins),
        valueTl: (values.get(Number(x.id)) ?? 0) / 100,
      })),
    };
  },

  /**
   * The store refunded a purchase: its coins still unspent leave whoever holds them (the buyer, or the people
   * a Jeton Noktası passed them to), and the diamonds they became that are still locked leave the recipients.
   */
  async 'POST /api/admin/purchases/refund'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.purchase, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz satın alma');
    const ip = clientIp(req);
    // A web store purchase is refunded from its order (Coins Bank › web mağaza, web-store-admin.mjs): the money goes
    // back through its provider, with two people; taking the coins alone would leave the card charged.
    const web = await db.query("SELECT 1 FROM purchases WHERE id = $1 AND platform = 'web'", [id]);
    if (web.rowCount) throw Object.assign(new HttpError(409, 'Web mağazası satın alması siparişinden iade edilir (Coins Bank › Web mağaza)'), { extra: { code: 'web_purchase' } });
    return tx(async (c) => {
      const r = await refundPurchase(c, id, { actor: a.id, ip });
      if (!r) throw new HttpError(409, 'Bu satın alma zaten iade edildi');
      return r;
    });
  },

  /** Everything about one account's money, for a dispute: purchases, lots, locks, transfers, ledger, staff actions. */
  async 'GET /api/admin/wallet/audit'(req, url) {
    await admin(req);
    const id = userId(url.searchParams.get('user'));
    const u = (await db.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
    if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const q = (sql) => db.query(sql, [id]).then((r) => r.rows);
    const [purchases, lots, locks, transfers, ledger, events, lotSum] = await Promise.all([
      q('SELECT id, platform, product_id, transaction_id, coins, bonus, campaign_bonus, campaign_ref, status, created_at FROM purchases WHERE user_id = $1 ORDER BY id DESC LIMIT 100'),
      q(`${PLAN_PER_CALL} SELECT id, channel, amount, remaining, lock_hours, purchase_id, transfer_id, source_lot, source_user, ref, created_at FROM coin_lots WHERE user_id = $1 ORDER BY id DESC LIMIT 200`),
      q('SELECT id, sender, amount, channel, unlock_at, gift_event, coin_lot, status, ref, created_at FROM diamond_locks WHERE user_id = $1 ORDER BY id DESC LIMIT 200'),
      db.query(`${PLAN_PER_CALL} ${TRANSFER_SELECT} WHERE t.from_user = $1 OR t.to_user = $1 OR t.actor = $1 ORDER BY t.id DESC LIMIT 200`, [id]).then((r) => r.rows.map(transferOf)),
      q('SELECT id, currency, amount, balance, reason, ref, counterparty, channel, actor, detail, created_at FROM ledger WHERE user_id = $1 ORDER BY id DESC LIMIT 200'),
      q(`${PLAN_PER_CALL} SELECT id, actor, action, target, detail, ip, created_at FROM audit_events WHERE target = $1 OR actor = $1 ORDER BY id DESC LIMIT 100`),
      q('SELECT coalesce(sum(remaining), 0) AS n FROM coin_lots WHERE user_id = $1'),
    ]);
    const nums = (rows, keys) => rows.map((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, n(r[k])])) }));
    return {
      // gameCents: TingU's hundredths below one coin (migration 246), only its games see them.
      user: { ...selfUser(u), ...(await diamondState(db, id)), coinsInLots: Number(lotSum[0].n), gameCents: Number(u.game_cents ?? 0) },
      channels: Object.fromEntries(Object.entries(CHANNELS).map(([k, v]) => [k, v.label])),
      purchases: nums(purchases, ['id', 'coins', 'bonus', 'campaign_bonus']),
      lots: nums(lots, ['id', 'amount', 'remaining', 'purchase_id', 'transfer_id', 'source_lot']),
      locks: nums(locks, ['id', 'amount', 'gift_event', 'coin_lot']),
      transfers,
      ledger: nums(ledger, ['id', 'amount', 'balance']),
      events: nums(events, ['id']),
    };
  },
};
