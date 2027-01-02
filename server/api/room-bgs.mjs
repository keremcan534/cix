// Yönetim › Mağaza › Oda arka planı: the rooms' backgrounds (Oda süslemesi's Ücretsiz and Ücretli), changed, added and
// deleted from the finance panel without an app update (docs/ODA_SUSLEMESI.md).
//
// The app's own (catalog.mjs ROOM_COVERS, the free ones each room opens at its level, and ROOM_BGS, the paid ones a
// room's owner buys for a term) change the way the shop's own items do (shop-items.mjs): their row holds only what was
// changed, every NULL column "as in the app". Each has a row from the start (seeded at start, ensureAppRows), so a
// purchase can hold it while it charges (buyLock) and a deletion waits for that purchase. The admins' own are 'rbg'
// and a number, each with its picture (media.mjs roombgart). Every background has:
//   name, its section (free: opened by `minLevel`; paid: `price` coins, 0 free to take, for `days`, 0 for good),
//   `sale` (a paid one on sale, a free one offered), its place in the list (`sort`) and a picture (an app's own may get
//   one in place of the app's art: new apps draw it, older ones their own).
//
//   GET  /api/admin/room-bgs                    → { items, limits, storage }
//   POST /api/admin/room-bgs        { section, name, art, price?, days?, minLevel?, sale? } → { item }
//   POST /api/admin/room-bgs/update { id, name?, price?, days?, minLevel?, sale?, art? }      → { item }
//   POST /api/admin/room-bgs/reset  { id, fields? }   an app's own back to the app's values (a deleted one comes back)
//   POST /api/admin/room-bgs/delete { id }            → { deleted, holders, refunded, rooms }
//   POST /api/admin/room-bgs/order  { section, ids }  → { items }
//
// Deleting: a free one leaves the rooms that show it (they go back to the theme's stage). A paid one is taken back from
// everyone who has it now: each term is revoked ('kaldırıldı') and its unused part refunded (a term not started yet
// and one for good in full, a running one by the time left, to the coin), the coins back on lots like the ones that
// paid (their channel and lock, source_lot: a later store refund still follows them) with one ledger row each, ref
// `roombg:<entitlement>:iade`; rooms that show it go back to their free background. The audit row says how much was
// refunded to whom. A delete cut off halfway is finished by sending it again.
//
// What the phones get: GET /api/catalog?roombg=1 → `roomBgs: { items }` (roomBgCatalog) and, with GET
// /api/rooms/decor?bgs=2, the settings' lists with names, pictures and days for good (room-decor.mjs). The catalog's
// and /api/config's `v` add roomBgsRev(). An older app draws its compiled pictures by id and never asks: what it may
// see and buy is room-decor.mjs's.
import { linkNew, panelSeasonOf, refreshCalendar, seasonalOff, unlinkDeleted } from './calendar.mjs';
import { ROOM_BGS, ROOM_COVERS } from './catalog.mjs';
import { HttpError, auth, clientIp, db, env, int, limit, move, readJson, text, tx } from './core.mjs';
import { imageInfo } from './custom-gifts.mjs';
import { jpegSize } from './intro-rules.mjs';
import { keyOf, readStored, removeFiles, storageOn, verifyUpload } from './media.mjs';
import { panelDetail } from './panel.mjs';

const positive = (v, d) => {
  const n = Number(v ?? d);
  return Number.isSafeInteger(n) && n > 0 ? n : d;
};
const POLL_MS = positive(env.ROOM_BGS_POLL_MS, 5000);
const SECTIONS = Object.freeze(['free', 'paid']);
/** The rules the panel shows and every save checks. */
export const ROOM_BG_LIMITS = Object.freeze({
  nameMin: 2,
  nameMax: 24,
  priceMax: 10_000_000,
  daysMax: 365,
  levelMax: 15,
  // A picture behind the stage: tall like it (the app's own are 720 × 1080, an owner's 1080 × 1920).
  artBytes: 4 * 1024 * 1024,
  artWidthMin: 540,
  artWidthMax: 4096,
  artRatioMin: 1.3,
  artRatioMax: 2.45,
  itemsMax: 200,
});
const OWN_ID = /^rbg[0-9]{1,9}$/;
const fmt = (n) => Number(n).toLocaleString('tr-TR');
const lower = (s) => s.toLocaleLowerCase('tr');
const bad = (message) => new HttpError(400, message);
const num = (v) => (v === null || v === undefined ? null : Number(v));

/** The app's own as it was built (an older app has these): free ones, then paid ones, in the app's order. */
const APP = Object.freeze([
  ...ROOM_COVERS.map((c) => Object.freeze({ id: c.id, section: 'free', name: c.name, price: 0, days: null, minLevel: c.minLevel, sale: true })),
  ...[...ROOM_BGS.values()].map((x) => Object.freeze({ id: x.sku, section: 'paid', name: x.name, price: x.price, days: x.days, minLevel: null, sale: x.sale })),
]);
const APP_BY_ID = new Map(APP.map((x) => [x.id, x]));
const APP_SORT = new Map(APP.map((x, i) => [x.id, 1000 + i]));
/** One of the app's own backgrounds as an older app has it, or undefined (an admin's, unknown). */
export const appRoomBg = (id) => APP_BY_ID.get(id);
/** A compiled paid background is on sale unless the panel says otherwise: its picture is in the released app, or this
 *  server sells them all (ROOM_BG_PREVIEW=1, a test or staging server). */
const appSale = (b) => b.sale || (b.section === 'paid' && env.ROOM_BG_PREVIEW === '1');

// --- The table in memory -------------------------------------------------------------------------------------
let snap = { rev: 0, rows: new Map() };
const rowOf = (r) =>
  Object.freeze({
    id: r.id,
    builtin: r.builtin === true,
    section: r.section,
    name: r.name,
    price: num(r.price),
    days: num(r.days),
    minLevel: num(r.min_level),
    sale: r.sale,
    sort: num(r.sort),
    art: r.art_url ? Object.freeze({ url: r.art_url, w: num(r.art_w), h: num(r.art_h) }) : null,
    deleted: !!r.deleted_at,
    deletedAt: r.deleted_at ?? null,
    refunded: num(r.refunded),
    updatedAt: r.updated_at,
  });

/** Every app background has its row (all NULL: as in the app), so a purchase can hold it; added once, never deleted.
 *  rev 0: nothing a phone sees changed, so the catalog's version doesn't move. */
async function ensureAppRows(q = db) {
  const have = await q.query('SELECT id FROM room_bgs WHERE builtin');
  const missing = APP.filter((x) => !have.rows.some((r) => r.id === x.id));
  for (const x of missing) await q.query('INSERT INTO room_bgs (id, builtin, section, rev) VALUES ($1, true, $2, 0) ON CONFLICT (id) DO NOTHING', [x.id, x.section]);
}
/** live.mjs needs LiveKit's keys when it loads: loaded on first use, so features.mjs and gifts.mjs (which read
 *  roomBgsRev) load without them. */
const announceRoom = async (name) => (await import('./live.mjs')).announceRoom(name);
/** Reads the table again (never back to an older copy). */
export async function refreshRoomBgs(q = db) {
  await ensureAppRows(q);
  const r = await q.query('SELECT * FROM room_bgs');
  const rev = r.rows.reduce((m, x) => Math.max(m, Number(x.rev)), 0);
  if (rev >= snap.rev) snap = { rev, rows: new Map(r.rows.map((x) => [x.id, rowOf(x)])) };
  return snap;
}
let timer = null;
/** Picks up another process's changes. */
export function startRoomBgs() {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await db.query('SELECT coalesce(max(rev), 0) AS rev FROM room_bgs');
      if (Number(r.rows[0].rev) !== snap.rev) await refreshRoomBgs();
    } catch (e) {
      console.error('room bgs sync failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  }, POLL_MS);
  timer.unref();
}
export function stopRoomBgs() {
  clearInterval(timer);
  timer = null;
}
/** Added to the catalog's and /api/config's version: grows with every change a phone should see. */
export const roomBgsRev = () => snap.rev;

// --- As they are now ---------------------------------------------------------------------------------------------
const appBgOf = (b, o) =>
  Object.freeze({
    id: b.id,
    builtin: true,
    section: b.section,
    name: o?.name ?? b.name,
    price: b.section === 'paid' ? (o?.price ?? b.price) : 0,
    days: b.section === 'paid' ? (o?.days === null || o?.days === undefined ? b.days : o.days === 0 ? null : o.days) : null,
    minLevel: b.section === 'free' ? (o?.minLevel ?? b.minLevel) : null,
    sale: o?.sale ?? appSale(b),
    sort: o?.sort ?? APP_SORT.get(b.id),
    art: o?.art ?? null,
    deleted: !!o?.deleted,
    row: o ?? null,
  });
const ownBgOf = (r) =>
  Object.freeze({
    id: r.id,
    builtin: false,
    section: r.section,
    name: r.name,
    price: r.section === 'paid' ? r.price : 0,
    days: r.section === 'paid' ? (r.days === 0 ? null : r.days) : null,
    minLevel: r.section === 'free' ? r.minLevel : null,
    sale: r.sale,
    sort: r.sort,
    art: r.art,
    deleted: r.deleted,
    row: r,
  });
const bySort = (a, b) => (a.section === b.section ? 0 : a.section === 'free' ? -1 : 1) || a.sort - b.sort || Number(a.builtin) - Number(b.builtin) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
let memo = { snap: null, all: [], list: [], byId: new Map() };
function views() {
  if (memo.snap === snap) return memo;
  const all = [...APP.map((b) => appBgOf(b, snap.rows.get(b.id))), ...[...snap.rows.values()].filter((r) => !r.builtin).map(ownBgOf)].sort(bySort);
  const list = all.filter((x) => !x.deleted);
  memo = { snap, all, list, byId: new Map(list.map((x) => [x.id, x])) };
  return memo;
}
/** Every background that isn't deleted, free ones first, each section in its order. */
export const allRoomBgs = () => views().list;
/** A background as it is now (on sale or not), or undefined (unknown, deleted). */
export const roomBg = (id) => (typeof id === 'string' ? views().byId.get(id) : undefined);
export const paidRoomBg = (id) => {
  const x = roomBg(id);
  return x?.section === 'paid' ? x : undefined;
};
export const freeRoomBg = (id) => {
  const x = roomBg(id);
  return x?.section === 'free' ? x : undefined;
};
/** A paid background as an entitlement's item (economy.mjs grantInTx). */
export const roomBgItem = (x) => ({ sku: x.id, kind: 'roombg', name: x.name, price: x.price, days: x.days, tier: null, minVip: 0 });
/** The picture phones draw for a background, or null (the app's own art). */
export const roomBgUrl = (id) => roomBg(id)?.art?.url ?? null;

/**
 * GET /api/catalog `roomBgs` (?roombg=1): every background in its order as it is now. A free one has its level, a paid
 * one its price and days (null: for good); `onSale`: offered or on sale; `url`: its picture when it has one.
 */
export const roomBgCatalog = () => ({
  items: allRoomBgs().map((x) => ({
    id: x.id,
    section: x.section,
    name: x.name,
    ...(x.section === 'paid' ? { price: x.price, days: x.days } : { minLevel: x.minLevel }),
    // A seasonal one (calendar.mjs) only in its season; whoever has it keeps it.
    onSale: x.sale && !seasonalOff('roombg', x.id),
    ...(x.art ? { url: x.art.url } : {}),
    ...(x.builtin ? { builtin: true } : {}),
  })),
});

/**
 * In a purchase's transaction, after the buyer's row is locked: holds the background's row so a deletion waits for
 * this purchase (and a purchase after a deletion sees it). False when it is gone.
 */
export async function buyLock(c, id) {
  const r = await c.query('SELECT deleted_at FROM room_bgs WHERE id = $1 FOR SHARE', [id]);
  return r.rowCount > 0 && !r.rows[0].deleted_at;
}

// --- Checking what the panel sends -----------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const writeLimit = (a) => limit(`roombg-admin:${a.id}`, 60, 'Çok fazla değişiklik, biraz bekle');
const audited = (c, a, action, detail, req) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
/** Not sold (Satışta değil) in the caller's transaction (calendar.mjs: taken out of its season). → whether it was. */
export async function closeRoomBg(c, id, actor) {
  const on = (await c.query('SELECT sale FROM room_bgs WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
  if (!on || !(on.sale ?? (APP_BY_ID.has(id) && appSale(APP_BY_ID.get(id))))) return false;
  await setRow(c, id, { sale: false }, actor);
  return true;
}
const L = ROOM_BG_LIMITS;
const sectionOf = (v) => {
  if (!SECTIONS.includes(v)) throw bad('Bölüm ücretsiz (free) ya da ücretli (paid) olmalı');
  return v;
};
const nameOf = (v) => text(v, L.nameMin, L.nameMax, 'Ad').replace(/\s+/g, ' ');
const priceOf = (v) => {
  const n = int(v, 0, L.priceMax);
  if (n === null) throw bad(`Fiyat 0 ile ${fmt(L.priceMax)} jeton arasında tam sayı olmalı (0: ücretsiz)`);
  return n;
};
const daysOf = (v) => {
  const n = int(v, 0, L.daysMax);
  if (n === null) throw bad(`Süre 0–${L.daysMax} gün olmalı (0: süresiz)`);
  return n;
};
const levelOf = (v) => {
  const n = int(v, 1, L.levelMax);
  if (n === null) throw bad(`Oda seviyesi 1–${L.levelMax} olmalı`);
  return n;
};
const boolOf = (v, what) => {
  if (typeof v !== 'boolean') throw bad(`${what} geçersiz`);
  return v;
};
/** No other background with this name (the app's own included, by their name now and in the app). */
function nameFree(name, self) {
  const n = lower(name);
  if (allRoomBgs().some((x) => x.id !== self && lower(x.name) === n) || APP.some((x) => x.id !== self && lower(x.name) === n)) throw new HttpError(409, 'Bu adda bir arka plan zaten var');
}
/** The shape a picture must have to be drawn behind the stage; null when it is fine. */
export function artError(size) {
  if (!size?.width || !size?.height) return 'Görsel JPEG, PNG ya da WebP olmalı';
  const { width, height } = size;
  if (width < L.artWidthMin) return `Görsel en az ${L.artWidthMin} piksel genişlikte olmalı (bu ${width})`;
  if (width > L.artWidthMax || height > L.artWidthMax * 2) return `Görsel çok büyük: en çok ${L.artWidthMax} × ${L.artWidthMax * 2} piksel`;
  const r = height / width;
  if (r < L.artRatioMin || r > L.artRatioMax) return `Görsel dikey olmalı (sahne gibi, ör. 1080 × 1920 ya da 720 × 1080); bu ${width} × ${height}`;
  if (size.animated) return 'Hareketli görsel olmaz: durağan bir JPEG, PNG ya da WebP yükleyin';
  return null;
}
/** An uploaded picture (media.mjs roombgart) checked where it is saved: type and size, then its shape from its bytes. */
async function artOf(url) {
  const key = typeof url === 'string' && url.length <= 500 ? keyOf(url) : null;
  if (!key?.startsWith('roombgart/')) throw bad('Arka plan görselini önce yükle');
  await verifyUpload(url, 'roombgart');
  // A stand-in storage (most tests) has nothing to read: the stage's size is written down.
  if (env.UPLOAD_VERIFY === '0' || !storageOn()) return { url, w: 1080, h: 1920 };
  const buf = await readStored(key, L.artBytes);
  const info = imageInfo(buf) ?? jpegSize(buf);
  const e = artError(info);
  if (e) throw bad(e);
  return { url, w: info.width, h: info.height };
}
const idOf = (v) => {
  if (typeof v !== 'string' || !(APP_BY_ID.has(v) || OWN_ID.test(v))) throw new HttpError(404, 'Arka plan bulunamadı');
  return v;
};
const liveBg = (id) => {
  const x = roomBg(id);
  if (!x) throw new HttpError(404, 'Arka plan bulunamadı');
  return x;
};
async function saving(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e?.code === '23505' && e.constraint === 'room_bgs_name') throw new HttpError(409, 'Bu adda bir arka plan zaten var');
    throw e;
  }
}
const COLUMN = { name: 'name', price: 'price', days: 'days', minLevel: 'min_level', sale: 'sale', sort: 'sort' };
/** UPDATE … SET from a column → value map (undefined left out), the row's rev and who changed it; RETURNING *. */
export async function setRow(c, id, cols, actor) {
  const vals = [id];
  const sets = [];
  for (const [col, v] of Object.entries(cols)) {
    if (v === undefined) continue;
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  }
  vals.push(actor);
  sets.push(`updated_by = $${vals.length}`, 'updated_at = now()', "rev = nextval('room_bg_rev')");
  return (await c.query(`UPDATE room_bgs SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals)).rows[0];
}
const auditOf = (r) => r && Object.fromEntries(Object.entries(r).filter(([k]) => !['created_at', 'updated_at', 'created_by', 'updated_by', 'rev'].includes(k)));
const firstSort = (section) => Math.min(1, ...allRoomBgs().filter((x) => x.section === section).map((x) => x.sort)) - 1;

/** People who have each paid background now, and open rooms that show each one. */
async function counts(ids = null) {
  const r = await db.query(
    `SELECT e.sku AS id, count(DISTINCT e.user_id)::int AS n, 'holders' AS what FROM entitlements e
      WHERE e.kind = 'roombg' AND e.revoked_at IS NULL AND (e.ends_at IS NULL OR e.ends_at > now()) AND ($1::text[] IS NULL OR e.sku = ANY($1::text[]))
      GROUP BY e.sku
     UNION ALL
     SELECT r.bg_id, count(*)::int, 'rooms' FROM rooms r
      WHERE r.closed_at IS NULL AND r.bg_id IS NOT NULL AND ($1::text[] IS NULL OR r.bg_id = ANY($1::text[])) GROUP BY r.bg_id
     UNION ALL
     SELECT d.pick, count(*)::int, 'rooms' FROM room_decor d JOIN rooms r ON r.owner = d.owner AND r.closed_at IS NULL
      WHERE d.pick IS NOT NULL AND d.pick <> 'custom' AND ($1::text[] IS NULL OR d.pick = ANY($1::text[])) GROUP BY d.pick`,
    [ids],
  );
  const out = { holders: new Map(), rooms: new Map() };
  for (const x of r.rows) out[x.what].set(x.id, (out[x.what].get(x.id) ?? 0) + x.n);
  return out;
}
const CHANGED = ['name', 'price', 'days', 'minLevel', 'sale', 'art'];
/** What was changed about one of the app's own. */
export const bgChanged = (x) => (x.row ? CHANGED.filter((k) => (k === 'art' ? !!x.row.art : x.row[k] !== null && x.row[k] !== undefined)) : []);
/** A background as the panel shows it. */
function bgView(x, n) {
  const base = APP_BY_ID.get(x.id);
  const season = panelSeasonOf('roombg', x.id);
  return {
    id: x.id,
    builtin: x.builtin,
    section: x.section,
    name: x.name,
    price: x.price,
    days: x.days,
    minLevel: x.minLevel,
    sale: x.sale,
    sort: x.sort,
    art: x.art ? { url: x.art.url, w: x.art.w, h: x.art.h } : null,
    holders: n.holders.get(x.id) ?? 0,
    rooms: n.rooms.get(x.id) ?? 0,
    ...(base
      ? {
          original: { name: base.name, price: base.price, days: base.days, minLevel: base.minLevel, sale: appSale(base) },
          changed: bgChanged(x),
        }
      : {}),
    updatedAt: x.row?.updatedAt ?? null,
    // Sezonluk: its season (Oda arka planları leaves it to that page).
    ...(season ? { season } : {}),
  };
}
const adminItems = async () => {
  const n = await counts();
  return allRoomBgs().map((x) => bgView(x, n));
};
const oneItem = async (id) => {
  const x = roomBg(id);
  return x ? bgView(x, await counts([id])) : null;
};

/** The phones in each open room of `owners` (and rooms by id) are told to read the room again. */
async function announceRooms(owners, roomIds = []) {
  const r = owners.length ? await db.query('SELECT id FROM rooms WHERE owner = ANY($1::uuid[]) AND closed_at IS NULL', [owners]) : { rows: [] };
  for (const id of new Set([...r.rows.map((x) => x.id), ...roomIds])) await announceRoom(`oda-${id}`);
}

/**
 * The unused part of an entitlement row, in coins: all of it before it starts and for good, else its price for the
 * time left (rounded down). `now` the database's.
 */
export function unusedPart(e, now) {
  const price = Number(e.price);
  if (!(price > 0)) return 0;
  if (!e.ends_at) return price;
  const start = new Date(e.starts_at).getTime();
  const end = new Date(e.ends_at).getTime();
  const t = new Date(now).getTime();
  if (t <= start) return price;
  if (t >= end) return 0;
  return Math.floor((price * (end - t)) / (end - start));
}

/**
 * Takes back every live or coming term of paid background `id` and refunds its unused part (see the top). The
 * background must already be deleted (and that committed), so no purchase of it runs or can start. Holders' rows are
 * locked in id order before anything is written. Returns { holders, refunded, people: [{ user, entitlements, coins }],
 * owners }.
 */
async function takeBack(id, name, actor) {
  return tx(async (c) => {
    const who = await c.query("SELECT DISTINCT user_id FROM entitlements WHERE sku = $1 AND kind = 'roombg' AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now()) ORDER BY user_id", [id]);
    const owners = who.rows.map((x) => x.user_id);
    for (const u of owners) await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u]);
    const now = (await c.query('SELECT now() AS t')).rows[0].t;
    const rows = (
      await c.query(
        "SELECT id, user_id, price, starts_at, ends_at, ref, source FROM entitlements WHERE sku = $1 AND kind = 'roombg' AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now()) AND user_id = ANY($2::uuid[]) ORDER BY user_id, id",
        [id, owners],
      )
    ).rows;
    const people = new Map();
    let refunded = 0;
    for (const e of rows) {
      await c.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'kaldırıldı' WHERE id = $1", [e.id]);
      const back = e.source === 'buy' ? unusedPart(e, now) : 0;
      const p = people.get(e.user_id) ?? { user: e.user_id, entitlements: 0, coins: 0 };
      p.entitlements++;
      if (back > 0) {
        // The lots that paid for it (its charge's ledger row), the coins back on lots like them, in that order.
        const spend = (await c.query("SELECT detail FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2 AND amount < 0", [e.user_id, e.ref])).rows[0];
        const paid = Array.isArray(spend?.detail?.lots) && spend.detail.lots.length ? spend.detail.lots : [{ lot: null, channel: 'legacy', amount: back, lockHours: 0 }];
        const ref = `roombg:${e.id}:iade`;
        const lots = [];
        let left = back;
        for (const part of paid) {
          if (left <= 0) break;
          const amount = Math.min(left, Number(part.amount) || 0);
          if (amount <= 0) continue;
          const lockHours = Math.max(0, Number(part.lockHours) || 0);
          const r = await c.query(
            'INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, source_lot, ref) VALUES ($1, $2, $3, $3, $4, $5, $6) RETURNING id',
            [e.user_id, part.channel ?? 'legacy', amount, lockHours, part.lot ?? null, ref],
          );
          lots.push({ lot: Number(r.rows[0].id), channel: part.channel ?? 'legacy', amount, lockHours });
          left -= amount;
        }
        // More than the charge named (never, unless its row is missing): the rest as coins of unknown source.
        if (left > 0) {
          const r = await c.query("INSERT INTO coin_lots (user_id, channel, amount, remaining, lock_hours, ref) VALUES ($1, 'legacy', $2, $2, 0, $3) RETURNING id", [e.user_id, left, ref]);
          lots.push({ lot: Number(r.rows[0].id), channel: 'legacy', amount: left, lockHours: 0 });
        }
        // No channel: the coins come back, none are created (finance-sync sends nothing, as for a bond's refund).
        await move(c, e.user_id, 'coin', back, `İade: kaldırılan oda süslemesi (${name})`, ref, null, { actor, detail: { sku: id, kind: 'roombg', entitlement: Number(e.id), lots, refund: true } });
        p.coins += back;
        refunded += back;
      }
      people.set(e.user_id, p);
    }
    // Rooms that show it go back to their free background.
    const off = await c.query('UPDATE room_decor SET pick = NULL, updated_at = now() WHERE pick = $1 RETURNING owner', [id]);
    return { holders: people.size, refunded, people: [...people.values()], owners: [...new Set([...owners, ...off.rows.map((x) => x.owner)])] };
  });
}

export const roomBgRoutes = {
  async 'GET /api/admin/room-bgs'(req) {
    await admin(req);
    return { items: await adminItems(), limits: ROOM_BG_LIMITS, storage: storageOn() };
  },

  /** An admin's own background with its picture, first of its section. */
  async 'POST /api/admin/room-bgs'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 4096);
    const section = sectionOf(b.section);
    const name = nameOf(b.name);
    nameFree(name, null);
    // Made for a season (Sezonluk › Ürün ekle): linked in the same transaction, closed unless said.
    const season = b.season ?? null;
    if (season && section !== 'paid') throw bad('Sezona yalnız ücretli arka plan bağlanır');
    const sale = b.sale === undefined ? !season : boolOf(b.sale, 'Satışta / satışta değil');
    let price = null;
    let days = null;
    let minLevel = null;
    if (section === 'paid') {
      if (b.minLevel !== undefined) throw bad('Ücretli arka planın oda seviyesi olmaz; fiyatı ve süresi olur');
      price = priceOf(b.price);
      days = daysOf(b.days ?? 30);
    } else {
      if ((b.price !== undefined && b.price !== 0) || (b.days !== undefined && b.days !== 0)) throw bad('Ücretsiz arka planın fiyatı ve süresi olmaz; oda seviyesiyle açılır');
      minLevel = levelOf(b.minLevel ?? 1);
    }
    if (allRoomBgs().filter((x) => !x.builtin).length >= L.itemsMax) throw bad(`En fazla ${L.itemsMax} arka plan eklenebilir`);
    const art = await artOf(b.art);
    let id;
    try {
      id = await saving(() =>
        tx(async (c) => {
          const id = `rbg${(await c.query("SELECT nextval('room_bg_no') AS n")).rows[0].n}`;
          const r = await c.query(
            `INSERT INTO room_bgs (id, section, name, price, days, min_level, sale, sort, art_url, art_w, art_h, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING *`,
            [id, section, name, price, days, minLevel, sale, firstSort(section), art.url, art.w, art.h, a.id],
          );
          await audited(c, a, 'room_bg.create', { item: id, before: null, after: auditOf(r.rows[0]) }, req);
          if (season) await linkNew(c, req, a, season, 'roombg', id);
          return id;
        }),
      );
    } catch (e) {
      removeFiles([art.url]);
      throw e;
    }
    if (season) await refreshCalendar();
    await refreshRoomBgs();
    return { item: await oneItem(id) };
  },

  /** Changes what the body names; a new picture replaces the old file, which is then deleted. */
  async 'POST /api/admin/room-bgs/update'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 4096);
    const id = idOf(b.id);
    const cur = liveBg(id);
    const cols = {};
    if (b.name !== undefined) {
      cols.name = nameOf(b.name);
      nameFree(cols.name, id);
    }
    if (cur.section === 'paid') {
      if (b.minLevel !== undefined) throw bad('Ücretli arka planın oda seviyesi olmaz; fiyatı ve süresi olur');
      if (b.price !== undefined) cols.price = priceOf(b.price);
      if (b.days !== undefined) cols.days = daysOf(b.days);
    } else {
      if (b.price !== undefined || b.days !== undefined) throw bad('Ücretsiz arka planın fiyatı ve süresi olmaz; oda seviyesiyle açılır');
      if (b.minLevel !== undefined) cols.min_level = levelOf(b.minLevel);
    }
    if (b.sale !== undefined) cols.sale = boolOf(b.sale, 'Satışta / satışta değil');
    let art = null;
    if (b.art !== undefined && b.art !== (cur.art?.url ?? null)) {
      if (b.art === null) {
        if (!cur.builtin) throw bad('Eklenen arka planın görseli kaldırılamaz; yenisini yükle');
        Object.assign(cols, { art_url: null, art_w: null, art_h: null });
      } else {
        art = await artOf(b.art);
        Object.assign(cols, { art_url: art.url, art_w: art.w, art_h: art.h });
      }
    }
    if (!Object.keys(cols).length) throw bad('Değişecek bir şey yok');
    let before;
    try {
      await saving(() =>
        tx(async (c) => {
          before = (await c.query('SELECT * FROM room_bgs WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
          if (!before) throw new HttpError(404, 'Arka plan bulunamadı');
          const r = await setRow(c, id, cols, a.id);
          await audited(c, a, 'room_bg.update', { item: id, before: auditOf(before), after: auditOf(r) }, req);
        }),
      );
    } catch (e) {
      if (art) removeFiles([art.url]);
      throw e;
    }
    if (cols.art_url !== undefined && before.art_url) removeFiles([before.art_url]);
    await refreshRoomBgs();
    // The rooms that show it draw its new picture.
    if (cols.art_url !== undefined) await announceShowing(id);
    return { item: await oneItem(id) };
  },

  /** One of the app's own back to the app's values (all of them but its place, or `fields`); a deleted one comes back. */
  async 'POST /api/admin/room-bgs/reset'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req);
    const id = idOf(b.id);
    const base = APP_BY_ID.get(id);
    if (!base) throw bad('Yalnız uygulamanın kendi arka planı orijinaline döner');
    const all = ['name', 'price', 'days', 'minLevel', 'sale', 'art', 'sort'];
    let fields = all.filter((f) => f !== 'sort');
    if (b.fields !== undefined) {
      if (!Array.isArray(b.fields) || !b.fields.length || !b.fields.every((f) => all.includes(f))) throw bad(`Geri alınabilenler: ${all.join(', ')}`);
      fields = [...new Set(b.fields)];
    }
    if (fields.includes('name')) nameFree(base.name, id);
    let before;
    await tx(async (c) => {
      before = (await c.query('SELECT * FROM room_bgs WHERE id = $1 FOR UPDATE', [id])).rows[0];
      const cols = Object.fromEntries(fields.filter((f) => f !== 'art').map((f) => [COLUMN[f], null]));
      if (fields.includes('art')) Object.assign(cols, { art_url: null, art_w: null, art_h: null });
      // Brought back: on sale again only as the app has it, its takers' refunds stay as they were.
      if (before.deleted_at) Object.assign(cols, { deleted_at: null, refunded: null });
      const r = await setRow(c, id, cols, a.id);
      await audited(c, a, 'room_bg.reset', { item: id, fields, before: auditOf(before), after: auditOf(r) }, req);
    });
    if (fields.includes('art') && before.art_url) removeFiles([before.art_url]);
    await refreshRoomBgs();
    if (fields.includes('art') && before.art_url) await announceShowing(id);
    return { item: await oneItem(id) };
  },

  /**
   * Deletes a background (an app's own too: reset brings it back). Rooms that show it go back to their free
   * background (a free one: to the theme's stage); a paid one's holders get their unused part back (takeBack).
   * Sent again for one already deleted, it finishes what a cut-off delete left (404 when nothing is left).
   */
  async 'POST /api/admin/room-bgs/delete'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req);
    const id = idOf(b.id);
    // 1. Marked deleted, alone: a purchase holds the row while it charges (buyLock), so this waits for any running one
    //    and every later one sees it gone.
    const first = await tx(async (c) => {
      const cur = (await c.query('SELECT * FROM room_bgs WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw new HttpError(404, 'Arka plan bulunamadı');
      if (cur.deleted_at) return { cur, again: true, rooms: [] };
      await unlinkDeleted(c, 'roombg', id);
      await setRow(c, id, { deleted_at: new Date() }, a.id);
      // A free one: the rooms that show it go back to the theme's stage.
      const rooms = cur.section === 'free' ? (await c.query('UPDATE rooms SET bg_id = NULL WHERE bg_id = $1 RETURNING id', [id])).rows.map((x) => x.id) : [];
      return { cur, again: false, rooms };
    });
    const x = views().all.find((y) => y.id === id);
    const name = x?.name ?? first.cur.name ?? id;
    const section = first.cur.section;
    // 2. A paid one: every holder's term taken back and refunded, in one transaction.
    const back = section === 'paid' ? await takeBack(id, name, a.id) : { holders: 0, refunded: 0, people: [], owners: [] };
    if (first.again && !back.holders && !back.owners.length) throw new HttpError(404, 'Arka plan zaten silindi');
    // 3. What was refunded, on the row and in the audit.
    await tx(async (c) => {
      const r = await setRow(c, id, { refunded: Number(first.cur.refunded ?? 0) + back.refunded }, a.id);
      await audited(
        c,
        a,
        'room_bg.delete',
        {
          item: id,
          name,
          before: first.again ? null : auditOf(first.cur),
          after: auditOf(r),
          rooms: first.rooms.length,
          holders: back.holders,
          refunded: back.refunded,
          refunds: back.people.map((p) => ({ user: p.user, entitlements: p.entitlements, coins: p.coins })),
          ...(first.again ? { finished: true } : {}),
        },
        req,
      );
    });
    if (!first.again && first.cur.art_url && !first.cur.builtin) removeFiles([first.cur.art_url]);
    await refreshRoomBgs();
    await refreshCalendar();
    await announceRooms(back.owners, first.rooms);
    return { deleted: true, holders: back.holders, refunded: back.refunded, rooms: first.rooms.length + back.owners.length };
  },

  /** One section's order: `ids` is every background of it, first to last (the seasonal ones may be left out). */
  async 'POST /api/admin/room-bgs/order'(req) {
    const a = await admin(req);
    writeLimit(a);
    const b = await readJson(req, 16_384);
    const section = sectionOf(b.section);
    const now = allRoomBgs().filter((x) => x.section === section).map((x) => x.id);
    const ids = Array.isArray(b.ids) ? b.ids : [];
    const must = now.filter((id) => !panelSeasonOf('roombg', id));
    if (new Set(ids).size !== ids.length || !ids.every((id) => now.includes(id)) || !must.every((id) => ids.includes(id))) throw bad('Sıra, bu bölümün bütün arka planlarını bir kez içermeli');
    await tx(async (c) => {
      for (const [i, id] of ids.entries()) await c.query("UPDATE room_bgs SET sort = $2, rev = nextval('room_bg_rev'), updated_by = $3, updated_at = now() WHERE id = $1", [id, i, a.id]);
      await audited(c, a, 'room_bg.order', { section, before: now, after: ids }, req);
    });
    await refreshRoomBgs();
    return { items: await adminItems() };
  },
};

/** The open rooms that show background `id` now are told to read the room again (its picture changed). */
async function announceShowing(id) {
  const r = await db.query(
    `SELECT id FROM rooms WHERE closed_at IS NULL AND bg_id = $1
     UNION SELECT r.id FROM rooms r JOIN room_decor d ON d.owner = r.owner WHERE r.closed_at IS NULL AND d.pick = $1`,
    [id],
  );
  for (const x of r.rows) await announceRoom(`oda-${x.id}`);
}
