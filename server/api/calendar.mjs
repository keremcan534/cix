// Takvim ve Özel Günler (docs/TAKVIM.md; owners' "Zodiac Season Engine" and "Special Days & Calendar Event Engine",
// 6 Dec 2026): one calendar for the burç seasons and the special days. Staff define an event (its date model and rule
// in calendar-rules.mjs, the days around its real day, its content profile), link existing gifts and shop items to it
// and set it ready; from then on it runs on its dates every year by itself, and those items are sold only while one of
// their ready events' sale window is open. Nothing is copied: price, media and duration stay the item's own.
//
//   GET  /api/calendar                                   → { now, zodiac, events }   what runs now and is announced
//   GET  /api/admin/calendar                             → { events, categories, profiles, models, zodiac, now, choices }
//   POST /api/admin/calendar        { id?, category, name, description?, model, rule, before?, after?, saleBefore?,
//                                     saleAfter?, announceDays?, profile?, notify?, priority? } → { event }
//                                     (a burç: only its name, description, days around, profile, notify, priority)
//   POST /api/admin/calendar/status { id, status: draft | ready | paused | archived } → { event }
//   POST /api/admin/calendar/items  { id, year?, items: [{ kind: gift | shop | roombg, id }] } → { event }
//                                     a year's whole set, in order (year: the set shown now when it isn't sent)
//   POST /api/admin/calendar/items/add    { id, year, items }        → { event }   those not in it yet, after the rest
//   POST /api/admin/calendar/items/remove { id, year, items, all? }  → { event, closed }   all: from every year's set
//   POST /api/admin/calendar/items/move   { id, year, items, to: { id, year } } → { event, target }
//   POST /api/admin/calendar/items/order  { id, year, items }        → { event }   the set's items, each once, in order
//   POST /api/admin/calendar/dates  { rows: [{ event: id | key, year, startsOn, days?, source, verified }] } → { events }
//                                     a year's day: the bulk import of Diyanet's table, or a manual exception
//   POST /api/admin/calendar/dates/remove { event, year } → { event }
//
// Sets by year (owner, 24 Dec 2026: "her sene aynı şeyleri göndermeyeceğiz"): a season's items belong to one year's set,
// the year of the occurrence they are sold in. Only the running year's set is sold; last year's stays findable, is
// copied into the new year from the panel (add) and is never sold by itself again. A year without a set runs empty.
//
// What is seasonal: an item in any event's set, whatever the event's status or the year. It is sold only while a ready
// event has its sale window open for the set's year (seasonalOff): a draft's items wait, so nothing prepared here is
// sold early by mistake (until 24 Dec 2026 a draft's links didn't count, and an item switched on in one was sold all
// year). Out of it the shop, gift, emoji and background lists leave it out or show it off the shelf (every app, older
// ones too), a purchase or a send is refused after the ref claim (a retry of one that went through gets its replay).
// Yakında (seen greyed, not sold) shows in the current set of a draft or ready event (seasonalHidden). What was bought
// stays with its owner, worn and drawn as before; Çantam's gifts are sent as before (they are already someone's).
// An item taken out of its last set is closed (Kapalı) in the same transaction: it goes back to its own page, never on
// sale by surprise. Only one burç runs at a time by its fixed dates (the 12 are seeded; staff can't add another or move
// their dates).
//
// The state is computed from the clock and the table, never stored by a job, so a restart or a missed minute changes
// nothing; a pause is a state the clock can't undo. A sweep (CALENDAR_SWEEP_MS) notes when the set of open sales
// changed (calendar_state.flips): it is part of the catalog's version, so the phones read the catalog again then.
import { HttpError, auth, clientIp, db, readJson, text, tx } from './core.mjs';
import { live } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';
import { CATEGORIES, LIMITS, MODELS, PROFILES, STATUSES, ZODIAC, checkRule, currentOrNext, occurrenceOf, occurrencesNear, openOccurrence, parseDay, stateOf, trYear, zodiacAt } from './calendar-rules.mjs';

const env = process.env;
const POLL_MS = Math.max(100, Number(env.CALENDAR_POLL_MS) || 10_000);
const SWEEP_MS = Math.max(100, Number(env.CALENDAR_SWEEP_MS) || 60_000);
const nowMs = () => Date.now();

// --- The table, in memory -----------------------------------------------------------------------------------------

/** byItem: 'kind:id' → [{ ev, year, at }], every set it is in and its place there. */
let snap = { rev: 0, flips: 0, events: new Map(), byItem: new Map() };
export const ITEM_KINDS = Object.freeze(['gift', 'shop', 'roombg']);

const evOf = (r) => ({
  id: String(r.id),
  key: r.key,
  category: r.category,
  name: r.name,
  description: r.description,
  model: r.model,
  rule: r.rule,
  before: r.before_days,
  after: r.after_days,
  saleBefore: r.sale_before,
  saleAfter: r.sale_after,
  announceDays: r.announce_days,
  profile: r.profile,
  notify: r.notify,
  priority: r.priority,
  status: r.status,
  dates: new Map(),
  // year → [{ kind, id }] in the panel's order.
  sets: new Map(),
});

/** The tables as `q` sees them: inside a transaction its own changes too, so the result is never kept as the copy. */
async function readCalendar(q) {
  const [e, d, i, s] = await Promise.all([
    q.query('SELECT * FROM calendar_events ORDER BY id'),
    q.query("SELECT event_id, year, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, days, source, verified FROM calendar_dates"),
    q.query('SELECT * FROM calendar_items ORDER BY event_id, year, sort, item_kind, item_id'),
    q.query('SELECT flips FROM calendar_state WHERE id = 1'),
  ]);
  const rev = e.rows.reduce((m, x) => Math.max(m, Number(x.rev)), 0);
  const flips = Number(s.rows[0]?.flips ?? 0);
  const events = new Map(e.rows.map((r) => [String(r.id), evOf(r)]));
  for (const r of d.rows) events.get(String(r.event_id))?.dates.set(r.year, { startsOn: r.starts_on, days: r.days, source: r.source, verified: r.verified });
  const byItem = new Map();
  for (const r of i.rows) {
    const ev = events.get(String(r.event_id));
    if (!ev) continue;
    const set = ev.sets.get(r.year) ?? [];
    const k = `${r.item_kind}:${r.item_id}`;
    byItem.set(k, [...(byItem.get(k) ?? []), { ev, year: r.year, at: set.length }]);
    set.push({ kind: r.item_kind, id: r.item_id });
    ev.sets.set(r.year, set);
  }
  return { rev, flips, events, byItem };
}
/** Reads the tables again (never back to an older copy). */
export async function refreshCalendar(q = db) {
  const next = await readCalendar(q);
  if (next.rev >= snap.rev) snap = { ...next, flips: Math.max(next.flips, snap.flips) };
  return snap;
}

/**
 * The year whose set stands for the event now: the occurrence running (its event or its sale) or the next one; without
 * a date ahead, the last set's year, else the last occurrence's.
 */
export function setYearOf(ev, now = nowMs()) {
  const near = occurrencesNear(ev, now);
  const o = near.find((x) => Math.max(x.end, x.saleEnd) > now);
  if (o) return o.year;
  if (ev.sets?.size) return Math.max(...ev.sets.keys());
  if (ev.model === 'once') return Number(String(ev.rule?.start ?? '').slice(0, 4)) || trYear(now);
  return near.at(-1)?.year ?? trYear(now);
}
const setOf = (ev, year) => ev.sets.get(year) ?? [];

/** Canlı ayarlar › Takvim ve Özel Günler (calendar_on): off, nothing opens and nothing is placed (calendar-rules CALENDAR_AMOUNTS). */
const calendarOn = () => !!live().calendarOn;

/** The year whose set is on sale now (the event is ready and its sale window open), else null. */
const openYear = (ev, now) => (calendarOn() && ev.status === 'ready' ? (openOccurrence(ev, now, 'sale')?.year ?? null) : null);
const saleOpen = (ev, now) => openYear(ev, now) !== null;

/**
 * Whether a seasonal item is out of its season now: true when it is in some event's set and none of its sets is on
 * sale. An item in no set is never off. kind: 'gift' | 'shop' | 'roombg'.
 */
export function seasonalOff(kind, id, now = nowMs()) {
  const sets = snap.byItem.get(`${kind}:${id}`);
  return sets ? !sets.some((x) => openYear(x.ev, now) === x.year) : false;
}
/**
 * Whether the phones don't get a seasonal item at all: out of its season, unless it is Yakında (`soon`) in the set of
 * a draft or ready event's current year, where it waits greyed and isn't sold.
 */
export function seasonalHidden(kind, id, soon = false, now = nowMs()) {
  if (!seasonalOff(kind, id, now)) return false;
  return !(soon && calendarOn() && snap.byItem.get(`${kind}:${id}`).some((x) => (x.ev.status === 'draft' || x.ev.status === 'ready') && x.year === setYearOf(x.ev, now)));
}
/** The set the phones place an item under: a current one of an event not archived; one on sale first, then by priority. */
function placeOf(kind, id, now = nowMs()) {
  if (!calendarOn()) return null;
  let best = null;
  for (const x of snap.byItem.get(`${kind}:${id}`) ?? []) {
    if (x.ev.status === 'archived' || x.year !== setYearOf(x.ev, now)) continue;
    const open = openYear(x.ev, now) === x.year;
    if (!best || Number(open) - Number(best.open) > 0 || (open === best.open && x.ev.priority > best.ev.priority)) best = { ...x, open };
  }
  return best;
}
const keyOf = (ev) => ev.key ?? `e${ev.id}`;
/** Where the app shows an item: under Sezonluk, in its event's group. → { key, name } or null. An older app ignores it. */
export function seasonOf(kind, id) {
  const p = placeOf(kind, id);
  return p ? { key: keyOf(p.ev), name: p.ev.name } : null;
}
/**
 * The season of an item for the panel: whatever its event's status, its year or the calendar's switch, so a seasonal
 * product never shows up among the everyday ones (Hediyeler, Mağaza ürünleri). → { key, name, id, year } or null.
 */
export function panelSeasonOf(kind, id, now = nowMs()) {
  const sets = snap.byItem.get(`${kind}:${id}`);
  if (!sets) return null;
  const rank = (x) => (openYear(x.ev, now) === x.year ? 4 : 0) + (x.year === setYearOf(x.ev, now) ? 2 : 0) + (x.ev.status === 'archived' ? 0 : 1);
  const best = sets.reduce((a, x) => (rank(x) > rank(a) || (rank(x) === rank(a) && x.year > a.year) ? x : a));
  return { key: keyOf(best.ev), name: best.ev.name, id: best.ev.id, year: best.year };
}
/** `rows` with each season's items in their set's order (the panel's), in the places those items had in the list. */
export function inSetOrder(kind, rows, idOf) {
  const groups = new Map();
  rows.forEach((x, i) => {
    const p = placeOf(kind, idOf(x));
    if (!p) return;
    const g = groups.get(p.ev.id) ?? [];
    g.push({ i, at: p.at, x });
    groups.set(p.ev.id, g);
  });
  const out = [...rows];
  for (const g of groups.values()) {
    const sorted = [...g].sort((a, b) => a.at - b.at);
    g.forEach((slot, n) => (out[slot.i] = sorted[n].x));
  }
  return out;
}
/** Added to the catalog's and /api/config's version: grows with every change here and every season opening or closing. */
export const calendarRev = () => snap.rev + snap.flips;

/** What the clock decides for the phones: each event's set on sale (id:year) and the set it stands under (id~year). */
const openIds = (now) =>
  [...snap.events.values()]
    .filter((ev) => ev.sets.size)
    .flatMap((ev) => [...(saleOpen(ev, now) ? [`${ev.id}:${openYear(ev, now)}`] : []), `${ev.id}~${setYearOf(ev, now)}`])
    .sort()
    .join(',');

/** One sweep: notes a change in the set of open sales (once, whichever process sees it first). */
export async function sweepCalendar(now = nowMs()) {
  const ids = openIds(now);
  const r = await db.query('UPDATE calendar_state SET open_ids = $1, flips = flips + 1, changed_at = now() WHERE id = 1 AND open_ids <> $1 RETURNING flips', [ids]);
  if (r.rowCount) snap = { ...snap, flips: Number(r.rows[0].flips) };
}

let timer = null;
let sweeper = null;
export function startCalendar() {
  if (timer) return;
  let busy = false;
  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await db.query('SELECT coalesce((SELECT max(rev) FROM calendar_events), 0) AS rev, (SELECT flips FROM calendar_state WHERE id = 1) AS flips');
      if (Number(r.rows[0].rev) !== snap.rev || Number(r.rows[0].flips ?? 0) !== snap.flips) await refreshCalendar();
    } catch (e) {
      console.error('calendar sync failed', String(e?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  };
  timer = setInterval(poll, POLL_MS);
  timer.unref();
  const sweep = () => void sweepCalendar().catch((e) => console.error('calendar sweep failed', String(e?.message ?? e).slice(0, 200)));
  sweeper = setInterval(sweep, SWEEP_MS);
  sweeper.unref();
  void refreshCalendar()
    .then(sweep)
    .catch((e) => console.error('calendar load failed', String(e?.message ?? e).slice(0, 200)));
}
export function stopCalendar() {
  clearInterval(timer);
  clearInterval(sweeper);
  timer = sweeper = null;
}

// --- Views ---------------------------------------------------------------------------------------------------------

const iso = (t) => new Date(t).toISOString();
const occView = (o) =>
  o && {
    year: o.year,
    realStart: iso(o.realStart),
    realEnd: iso(o.realEnd),
    startsAt: iso(o.start),
    endsAt: iso(o.end),
    saleStartsAt: iso(o.saleStart),
    saleEndsAt: iso(o.saleEnd),
    announceAt: iso(o.announceAt),
  };

/** What is missing for an event to run (Turkish, for the panel). */
function problemsOf(ev, now) {
  const out = [];
  const year = setYearOf(ev, now);
  if (!setOf(ev, year).length) out.push(ev.sets.size ? `${year} seti boş` : 'İçerik bağlanmadı');
  if (!currentOrNext(ev, now)) out.push(ev.model === 'yearly' ? 'Bu yılın doğrulanmış tarihi girilmedi' : 'Önümüzdeki tarihi yok');
  return out;
}

async function adminView(ev, now) {
  const { giftNameOf } = await import('./custom-gifts.mjs');
  const { shopItem } = await import('./shop-items.mjs');
  const { packItem } = await import('./emoji.mjs');
  const { roomBg } = await import('./room-bgs.mjs');
  const nameOf = (x) => (x.kind === 'gift' ? giftNameOf(x.id) : (x.kind === 'roombg' ? roomBg(x.id) : (shopItem(x.id) ?? packItem(x.id, { any: true })))?.name) ?? null;
  const year = setYearOf(ev, now);
  // The next year's set can be prepared while this one runs; a one-off event has only its own.
  const next = ev.model !== 'once' && year < 2100 ? [year + 1] : [];
  return {
    id: ev.id,
    key: ev.key,
    locked: ev.category === 'burc',
    category: ev.category,
    name: ev.name,
    description: ev.description,
    model: ev.model,
    rule: ev.rule,
    before: ev.before,
    after: ev.after,
    saleBefore: ev.saleBefore,
    saleAfter: ev.saleAfter,
    announceDays: ev.announceDays,
    profile: ev.profile,
    notify: ev.notify,
    priority: ev.priority,
    status: ev.status,
    state: stateOf(ev, now),
    occurrence: occView(currentOrNext(ev, now)),
    dates: [...ev.dates.entries()].sort((a, b) => a[0] - b[0]).map(([year, d]) => ({ year, ...d })),
    // The set that stands for the event now, and every year's (`sets`: those with items, this year's and the next).
    year,
    items: setOf(ev, year).map((x) => ({ ...x, name: nameOf(x) })),
    sets: [...new Set([...ev.sets.keys(), year, ...next])].sort((a, b) => a - b).map((y) => ({ year: y, items: setOf(ev, y).map((x) => ({ ...x, name: nameOf(x) })) })),
    problems: problemsOf(ev, now),
  };
}

/** What a phone shows: the ready events running now or announced, most important first, and the burç season now. */
function publicView(now) {
  const events = [];
  if (!calendarOn()) return { now: iso(now), zodiac: null, events };
  for (const ev of snap.events.values()) {
    if (ev.status !== 'ready') continue;
    const o = currentOrNext(ev, now);
    if (!o || o.announceAt > now || !setOf(ev, o.year).length) continue;
    events.push({ id: ev.id, key: ev.key, category: ev.category, name: ev.name, description: ev.description, priority: ev.priority, ...occView(o), onSale: openYear(ev, now) === o.year, items: setOf(ev, o.year) });
  }
  events.sort((a, b) => b.priority - a.priority || Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const z = zodiacAt(now);
  return { now: iso(now), zodiac: z && { key: z.key, name: z.name, symbol: z.symbol, startsAt: iso(z.start), endsAt: iso(z.end) }, events };
}

// --- Checks --------------------------------------------------------------------------------------------------------

const whole = (v, min, max, what) => {
  if (!(Number.isSafeInteger(v) && v >= min && v <= max)) throw new HttpError(400, `${what} ${min}–${max} olmalı`);
  return v;
};
const optDays = (v, what) => (v === null || v === undefined ? null : whole(v, 0, LIMITS.offsetMax, what));

async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audit = (c, req, a, action, detail) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, NULL, $3, $4)', [a.id, action, JSON.stringify({ ...detail, ...panelDetail(a) }), clientIp(req)]);
const plain = (r) => r && Object.fromEntries(Object.entries(r).filter(([k]) => !['created_at', 'updated_at', 'rev'].includes(k)));
const lockEvent = async (c, id) => {
  const r = typeof id === 'string' && /^\d{1,18}$/.test(id) ? await c.query('SELECT * FROM calendar_events WHERE id = $1 FOR UPDATE', [id]) : { rows: [] };
  if (!r.rows[0]) throw new HttpError(404, 'Etkinlik bulunamadı');
  return r.rows[0];
};
const eventRef = (v) => (typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : v);

/** The fields of a save; `prev` the row being changed (its values stay where a field isn't sent). */
function fieldsOf(b, prev) {
  const has = (k) => b[k] !== undefined;
  const locked = prev?.category === 'burc';
  if (locked && (has('category') || has('model') || has('rule'))) throw new HttpError(400, 'Burç sezonlarının tarihi ve türü sabittir');
  const category = has('category') || !prev ? b.category : prev.category;
  if (!Object.hasOwn(CATEGORIES, category)) throw new HttpError(400, `Kategori: ${Object.keys(CATEGORIES).join(', ')}`);
  if (category === 'burc' && !locked) throw new HttpError(400, 'Burç sezonları hazır gelir; yenisi eklenmez');
  const name = has('name') || !prev ? text(b.name, LIMITS.nameMin, LIMITS.nameMax, 'Ad') : prev.name;
  const description = has('description') ? text(b.description ?? '', 0, LIMITS.descMax, 'Açıklama') : (prev?.description ?? '');
  const model = has('model') || !prev ? b.model : prev.model;
  const checked = has('model') || has('rule') || !prev ? checkRule(model, b.rule) : { rule: prev.rule };
  if (checked.error) throw new HttpError(400, checked.error);
  const before = has('before') ? whole(b.before, 0, LIMITS.offsetMax, 'Önceki gün') : (prev?.before_days ?? 0);
  const after = has('after') ? whole(b.after, 0, LIMITS.offsetMax, 'Sonraki gün') : (prev?.after_days ?? 0);
  const saleBefore = has('saleBefore') ? optDays(b.saleBefore, 'Satış öncesi gün') : (prev?.sale_before ?? null);
  const saleAfter = has('saleAfter') ? optDays(b.saleAfter, 'Satış sonrası gün') : (prev?.sale_after ?? null);
  const announceDays = has('announceDays') ? whole(b.announceDays, 0, LIMITS.announceMax, 'Duyuru günü') : (prev?.announce_days ?? 0);
  const profile = has('profile') ? b.profile : (prev?.profile ?? CATEGORIES[category].profile);
  if (!Object.hasOwn(PROFILES, profile)) throw new HttpError(400, `İçerik profili: ${Object.keys(PROFILES).join(', ')}`);
  const notify = has('notify') ? b.notify === true : (prev?.notify ?? PROFILES[profile].notify);
  const priority = has('priority') ? whole(b.priority, 0, LIMITS.priorityMax, 'Öncelik') : (prev?.priority ?? 0);
  return { category, name, description, model, rule: checked.rule, before, after, saleBefore, saleAfter, announceDays, profile, notify, priority };
}

/**
 * The items as sent: each an existing gift (not a bond gift), shop item, emoji pack or paid room background, once, in
 * order. One off the shelves (Kapalı) too: a season's items wait there closed until staff open them.
 */
async function itemsOf(list, profile) {
  if (!Array.isArray(list) || list.length > LIMITS.itemsMax) throw new HttpError(400, `En çok ${LIMITS.itemsMax} ürün bağlanır`);
  const { allGifts } = await import('./custom-gifts.mjs');
  const { shopItem } = await import('./shop-items.mjs');
  const { packItem } = await import('./emoji.mjs');
  const { paidRoomBg } = await import('./room-bgs.mjs');
  const { BOND_GIFTS } = await import('./catalog.mjs');
  const gifts = new Set(allGifts().filter((g) => !BOND_GIFTS.has(g.id)).map((g) => g.id));
  const seen = new Set();
  return list.map((x) => {
    const kind = x?.kind;
    const id = typeof x?.id === 'string' ? x.id : '';
    if (kind === 'gift') {
      if (!PROFILES[profile].gifts) throw new HttpError(400, 'Anma günlerine hediye bağlanmaz; çerçeve ya da bilgi bandı olur');
      if (!gifts.has(id)) throw new HttpError(400, `Hediye bulunamadı: ${id || '?'}`);
    } else if (kind === 'shop') {
      if (!(shopItem(id) ?? packItem(id, { any: true }))) throw new HttpError(400, `Mağaza ürünü bulunamadı: ${id || '?'}`);
    } else if (kind === 'roombg') {
      if (!paidRoomBg(id)) throw new HttpError(400, `Ücretli oda arka planı bulunamadı: ${id || '?'}`);
    } else throw new HttpError(400, `Ürün türü: ${ITEM_KINDS.join(', ')}`);
    const k = `${kind}:${id}`;
    if (seen.has(k)) throw new HttpError(400, `Aynı ürün iki kez: ${id}`);
    seen.add(k);
    return { kind, id };
  });
}

/**
 * What can be linked, for the panel's picker (its staff may not have Hediyeler's or Mağaza's permission): every gift
 * but the bond gifts, every shop item but seat colours, Özel IDs and rides, every emoji pack that can be sold, every paid room
 * background, with the picture and the state each has; one of the app's own also what was changed about it (`changed`).
 */
async function choices() {
  const { allGifts, changedAppGifts } = await import('./custom-gifts.mjs');
  const { allShopItems, seasonLook } = await import('./shop-items.mjs');
  const { allPacks, packChanged } = await import('./emoji.mjs');
  const { allRoomBgs, bgChanged } = await import('./room-bgs.mjs');
  const { artUrl } = await import('./art.mjs');
  const { BOND_GIFTS } = await import('./catalog.mjs');
  const gifts = await changedAppGifts();
  return {
    gifts: allGifts()
      .filter((g) => !BOND_GIFTS.has(g.id))
      .map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, price: g.price, cat: g.cat, enabled: g.enabled, soon: g.soon === true, builtin: g.builtin === true, icon: g.icon ?? (g.builtin ? artUrl('gifts', g.id) : null), ...(g.builtin ? { changed: gifts.get(g.id) ?? [] } : {}) })),
    shop: [
      ...allShopItems()
        .filter((x) => !['seat', 'specialId', 'ride'].includes(x.kind))
        .map((x) => ({ id: x.sku, kind: x.kind, name: x.name, price: x.price, days: x.days, enabled: x.enabled, soon: x.soon === true, builtin: x.builtin === true, ...seasonLook(x) })),
      ...allPacks()
        .filter((p) => !p.roomOnly || p.stage)
        .map((p) => ({ id: `pack-${p.id}`, kind: 'sticker', name: p.name, price: p.price, days: null, enabled: p.enabled, soon: p.soon === true, builtin: p.builtin === true, pic: null, emoji: p.stickers[0]?.emoji ?? null, ...(p.builtin ? { changed: packChanged(p.row) } : {}) })),
    ],
    // Paid backgrounds only (a free one opens with the room's level). They have no Yakında of their own.
    roombg: allRoomBgs()
      .filter((x) => x.section === 'paid')
      .map((x) => ({ id: x.id, name: x.name, price: x.price, days: x.days, enabled: x.sale, soon: false, builtin: x.builtin, pic: x.art?.url ?? null, ...(x.builtin ? { changed: bgChanged(x) } : {}) })),
  };
}

// --- Routes --------------------------------------------------------------------------------------------------------

/** A set's year as sent: the one shown now when it isn't; never a past year's (those are kept as they were). */
function yearOf(v, ev, { past = false } = {}) {
  const now = setYearOf(ev);
  if (v === undefined || v === null) return now;
  const year = whole(v, 2020, 2100, 'Yıl');
  if (!past && year > now + 1) throw new HttpError(400, `En çok ${now + 1} seti hazırlanır`);
  if (past ? !ev.sets.has(year) && year !== now : year < now) throw new HttpError(409, `${year} seti geçmişte kaldı; ${now} setine ekleyin`);
  if (ev.model === 'once' && year > now) throw new HttpError(409, 'Tek seferlik etkinliğin yalnız kendi yılı olur');
  return year;
}
const bump = (c, id) => c.query("UPDATE calendar_events SET rev = nextval('calendar_rev_seq'), updated_at = now() WHERE id = $1", [id]);
/** The event locked for a change to its sets, as the table has it now. */
async function setsLocked(c, id) {
  const row = await lockEvent(c, eventRef(id));
  return (await readCalendar(c)).events.get(String(row.id));
}
/** Puts `items` after what the set has; those already in it stay where they are. → the ones added. */
async function addTo(c, ev, year, items) {
  const had = new Set(setOf(ev, year).map((x) => `${x.kind}:${x.id}`));
  const fresh = items.filter((x) => !had.has(`${x.kind}:${x.id}`));
  if (had.size + fresh.length > LIMITS.itemsMax) throw new HttpError(400, `Bir sette en çok ${LIMITS.itemsMax} ürün olur`);
  for (const x of fresh)
    await c.query(
      'INSERT INTO calendar_items (event_id, year, item_kind, item_id, sort) SELECT $1, $2, $3, $4, coalesce(max(sort), -1) + 1 FROM calendar_items WHERE event_id = $1 AND year = $2',
      [ev.id, year, x.kind, x.id],
    );
  if (fresh.length) await bump(c, ev.id);
  return fresh;
}
/**
 * Closes (Kapalı) those of `items` that are in no set any more, in the transaction that took them out: an item sold
 * only in its season must not become an everyday one by being taken out of it. → the ones closed.
 */
async function closeLoose(c, items, actor) {
  const closers = {
    gift: async () => (await import('./custom-gifts.mjs')).closeGift,
    pack: async () => (await import('./emoji.mjs')).closePack,
    shop: async () => (await import('./shop-items.mjs')).closeShopItem,
    roombg: async () => (await import('./room-bgs.mjs')).closeRoomBg,
  };
  const closed = [];
  for (const x of items) {
    if ((await c.query('SELECT 1 FROM calendar_items WHERE item_kind = $1 AND item_id = $2', [x.kind, x.id])).rowCount) continue;
    const close = await closers[x.kind === 'shop' && x.id.startsWith('pack-') ? 'pack' : x.kind]();
    if (await close(c, x.id, actor)) closed.push(x);
  }
  return closed;
}
/** After a commit that closed items: this process's copies of the lists they are on. */
async function refreshLists(closed) {
  if (closed.some((x) => x.kind === 'gift')) await (await import('./custom-gifts.mjs')).refreshCustomGifts();
  if (closed.some((x) => x.kind === 'roombg')) await (await import('./room-bgs.mjs')).refreshRoomBgs();
  if (closed.some((x) => x.id.startsWith('pack-'))) await (await import('./emoji.mjs')).refreshEmoji();
  if (closed.some((x) => x.kind === 'shop' && !x.id.startsWith('pack-'))) await (await import('./shop-items.mjs')).refreshShopItems();
}
/**
 * In the transaction that makes a gift, shop item, pack or background: puts it into the season it is made for
 * (`season`: { id, year? }), so it is never on sale outside it, not for a moment. Call refreshCalendar after the commit.
 */
export async function linkNew(c, req, a, season, kind, id) {
  const ev = await setsLocked(c, season?.id);
  const year = yearOf(season?.year, ev);
  if (kind === 'gift' && !PROFILES[ev.profile].gifts) throw new HttpError(400, 'Anma günlerine hediye bağlanmaz; çerçeve ya da bilgi bandı olur');
  await addTo(c, ev, year, [{ kind, id }]);
  await audit(c, req, a, 'calendar.items.add', { id: ev.id, year, items: [{ kind, id }], created: true });
}
/** In the transaction that deletes an item: out of every set it was in. Call refreshCalendar after the commit. */
export async function unlinkDeleted(c, kind, id) {
  const r = await c.query('DELETE FROM calendar_items WHERE item_kind = $1 AND item_id = $2 RETURNING event_id', [kind, id]);
  for (const ev of new Set(r.rows.map((x) => String(x.event_id)))) await bump(c, ev);
  return r.rowCount;
}
/** In the transaction that puts one item in another's place (a frame moved to Ses halkası): in its sets too. */
export async function relink(c, kind, from, to) {
  const r = await c.query('UPDATE calendar_items SET item_id = $3 WHERE item_kind = $1 AND item_id = $2 RETURNING event_id', [kind, from, to]);
  for (const ev of new Set(r.rows.map((x) => String(x.event_id)))) await bump(c, ev);
}
/**
 * After a change of an event's dates: its current set moves with them, when they moved to another year (a one-off
 * event put off to next year, a yearly day whose date is entered at last). A set whose year has had its day stays there.
 */
async function followYear(c, id, before, { rule = false } = {}) {
  const ev = (await readCalendar(c)).events.get(String(id));
  const now = nowMs();
  const was = setYearOf(before, now);
  const year = setYearOf(ev, now);
  if (was === year || !setOf(ev, was).length || setOf(ev, year).length) return;
  const waiting = rule && (before.model === 'once' || currentOrNext(before, now) !== null);
  if (!waiting && (occurrenceOf(before, was) || occurrenceOf(ev, was))) return;
  await c.query('UPDATE calendar_items SET year = $3 WHERE event_id = $1 AND year = $2', [ev.id, was, year]);
  await bump(c, ev.id);
}

const viewOf = async (id) => adminView((await refreshCalendar()).events.get(String(id)), nowMs());

export const calendarRoutes = {
  async 'GET /api/calendar'(req) {
    await auth(req);
    return publicView(nowMs());
  },

  async 'GET /api/admin/calendar'(req) {
    await admin(req);
    const now = nowMs();
    await refreshCalendar();
    const events = await Promise.all([...snap.events.values()].map((ev) => adminView(ev, now)));
    const z = zodiacAt(now);
    return { now: new Date(now).toISOString(), on: calendarOn(), events, categories: CATEGORIES, profiles: PROFILES, models: MODELS, statuses: STATUSES, zodiac: ZODIAC.map((x) => ({ key: x.key, name: x.name, symbol: x.symbol, now: x.key === z?.key })), choices: await choices() };
  },

  async 'POST /api/admin/calendar'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = await tx(async (c) => {
      const prev = b.id === undefined ? null : await lockEvent(c, eventRef(b.id));
      const was = prev && (await readCalendar(c)).events.get(String(prev.id));
      const f = fieldsOf(b, prev);
      const cols = [f.category, f.name, f.description, f.model, JSON.stringify(f.rule), f.before, f.after, f.saleBefore, f.saleAfter, f.announceDays, f.profile, f.notify, f.priority];
      const r = prev
        ? await c.query(
            `UPDATE calendar_events SET category = $2, name = $3, description = $4, model = $5, rule = $6, before_days = $7, after_days = $8, sale_before = $9, sale_after = $10,
               announce_days = $11, profile = $12, notify = $13, priority = $14, rev = nextval('calendar_rev_seq'), updated_at = now() WHERE id = $1 RETURNING *`,
            [prev.id, ...cols],
          )
        : await c.query(
            `INSERT INTO calendar_events (category, name, description, model, rule, before_days, after_days, sale_before, sale_after, announce_days, profile, notify, priority)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
            cols,
          );
      if (prev && !PROFILES[f.profile].gifts && (await c.query("SELECT 1 FROM calendar_items WHERE event_id = $1 AND item_kind = 'gift'", [prev.id])).rowCount)
        throw new HttpError(400, 'Bu profilde hediye olmaz; önce bağlı hediyeleri çıkarın');
      await audit(c, req, a, prev ? 'calendar.update' : 'calendar.create', { id: String(r.rows[0].id), before: plain(prev), after: plain(r.rows[0]) });
      if (was) await followYear(c, prev.id, was, { rule: b.model !== undefined || b.rule !== undefined });
      return r.rows[0].id;
    });
    return { event: await viewOf(id) };
  },

  async 'POST /api/admin/calendar/status'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    if (!STATUSES.includes(b.status)) throw new HttpError(400, `Durum: ${STATUSES.join(', ')}`);
    const id = await tx(async (c) => {
      const prev = await lockEvent(c, eventRef(b.id));
      if (b.status === 'ready') {
        // Nothing runs without content and a date: an unverified yearly day never goes live (owners' spec).
        const ev = (await readCalendar(c)).events.get(String(prev.id));
        const problems = problemsOf(ev, nowMs());
        if (problems.length) throw new HttpError(409, `Hazır yapılamaz: ${problems.join('; ')}`);
      }
      const r = await c.query("UPDATE calendar_events SET status = $2, rev = nextval('calendar_rev_seq'), updated_at = now() WHERE id = $1 RETURNING *", [prev.id, b.status]);
      await audit(c, req, a, 'calendar.status', { id: String(prev.id), before: prev.status, after: b.status });
      return r.rows[0].id;
    });
    void sweepCalendar().catch(() => {});
    return { event: await viewOf(id) };
  },

  async 'POST /api/admin/calendar/items'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const ev = await setsLocked(c, b.id);
      const year = yearOf(b.year, ev);
      const items = await itemsOf(b.items, ev.profile);
      const old = setOf(ev, year);
      if (ev.status === 'ready' && !items.length && year === setYearOf(ev)) throw new HttpError(409, 'Hazır etkinliğin içeriği boş kalamaz; önce taslağa alın');
      await c.query('DELETE FROM calendar_items WHERE event_id = $1 AND year = $2', [ev.id, year]);
      for (const [i, x] of items.entries()) await c.query('INSERT INTO calendar_items (event_id, year, item_kind, item_id, sort) VALUES ($1, $2, $3, $4, $5)', [ev.id, year, x.kind, x.id, i]);
      await bump(c, ev.id);
      const closed = await closeLoose(c, old.filter((x) => !items.some((y) => y.kind === x.kind && y.id === x.id)), a.id);
      await audit(c, req, a, 'calendar.items', { id: ev.id, year, before: old, after: items, closed });
      return { id: ev.id, closed };
    });
    await refreshLists(out.closed);
    return { event: await viewOf(out.id) };
  },

  /** Into a year's set, after what is there. The same item may be in another season too: it is sold in both. */
  async 'POST /api/admin/calendar/items/add'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = await tx(async (c) => {
      const ev = await setsLocked(c, b.id);
      const year = yearOf(b.year, ev);
      const items = await itemsOf(b.items, ev.profile);
      if (!items.length) throw new HttpError(400, 'Eklenecek ürünü seçin');
      const added = await addTo(c, ev, year, items);
      if (!added.length) throw new HttpError(409, 'Seçtikleriniz bu sette zaten var');
      await audit(c, req, a, 'calendar.items.add', { id: ev.id, year, items: added });
      return ev.id;
    });
    return { event: await viewOf(id) };
  },

  /** Out of a year's set (`all`: out of every year's of this event). In no set any more, it is closed (closeLoose). */
  async 'POST /api/admin/calendar/items/remove'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const out = await tx(async (c) => {
      const ev = await setsLocked(c, b.id);
      const year = yearOf(b.year, ev, { past: true });
      const want = new Set((Array.isArray(b.items) ? b.items : []).map((x) => `${x?.kind}:${x?.id}`));
      const has = b.all === true ? [...ev.sets.values()].flat() : setOf(ev, year);
      const items = [...new Map(has.filter((x) => want.has(`${x.kind}:${x.id}`)).map((x) => [`${x.kind}:${x.id}`, x])).values()];
      if (!items.length) throw new HttpError(404, 'Bu ürün sette yok; sayfayı yenileyin');
      for (const x of items) await c.query('DELETE FROM calendar_items WHERE event_id = $1 AND item_kind = $2 AND item_id = $3 AND ($4 OR year = $5)', [ev.id, x.kind, x.id, b.all === true, year]);
      await bump(c, ev.id);
      const closed = await closeLoose(c, items, a.id);
      await audit(c, req, a, 'calendar.items.remove', { id: ev.id, year: b.all === true ? 'hepsi' : year, items, closed });
      return { id: ev.id, closed };
    });
    await refreshLists(out.closed);
    return { event: await viewOf(out.id), closed: out.closed.length };
  },

  /** From one season's set into another's; its state (Kapalı, Yakında, Satışta) stays as it is. */
  async 'POST /api/admin/calendar/items/move'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const from = String(eventRef(b.id));
    const to = String(eventRef(b.to?.id));
    if (from === to) throw new HttpError(400, 'Başka bir sezon seçin');
    await tx(async (c) => {
      // Both rows in id order, so two moves the other way round don't wait for each other.
      for (const id of [from, to].sort()) await lockEvent(c, id);
      const evs = (await readCalendar(c)).events;
      const src = evs.get(from);
      const dst = evs.get(to);
      const year = yearOf(b.year, src, { past: true });
      const toYear = yearOf(b.to.year, dst);
      const items = await itemsOf(b.items, dst.profile);
      const has = new Set(setOf(src, year).map((x) => `${x.kind}:${x.id}`));
      if (!items.length || !items.every((x) => has.has(`${x.kind}:${x.id}`))) throw new HttpError(404, 'Bu ürün sette yok; sayfayı yenileyin');
      await addTo(c, dst, toYear, items);
      for (const x of items) await c.query('DELETE FROM calendar_items WHERE event_id = $1 AND year = $2 AND item_kind = $3 AND item_id = $4', [src.id, year, x.kind, x.id]);
      await bump(c, src.id);
      await audit(c, req, a, 'calendar.items.move', { id: src.id, year, to: { id: dst.id, year: toYear }, items });
    });
    return { event: await viewOf(from), target: await viewOf(to) };
  },

  /** The set in a new order: the same items, each once (another's change meanwhile: refused, nothing is lost). */
  async 'POST /api/admin/calendar/items/order'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = await tx(async (c) => {
      const ev = await setsLocked(c, b.id);
      const year = yearOf(b.year, ev);
      const old = setOf(ev, year).map((x) => `${x.kind}:${x.id}`);
      const next = (Array.isArray(b.items) ? b.items : []).map((x) => `${x?.kind}:${x?.id}`);
      if (next.length !== old.length || new Set(next).size !== next.length || !next.every((k) => old.includes(k))) throw new HttpError(409, 'Set bu arada değişti; sayfayı yenileyip yeniden sıralayın');
      for (const [i, x] of b.items.entries()) await c.query('UPDATE calendar_items SET sort = $5 WHERE event_id = $1 AND year = $2 AND item_kind = $3 AND item_id = $4', [ev.id, year, x.kind, x.id, i]);
      await bump(c, ev.id);
      await audit(c, req, a, 'calendar.items.order', { id: ev.id, year, before: old, after: next });
      return ev.id;
    });
    return { event: await viewOf(id) };
  },

  async 'POST /api/admin/calendar/dates'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 500) throw new HttpError(400, '1–500 satır gönderin');
    const ids = await tx(async (c) => {
      const touched = new Set();
      const was = (await readCalendar(c)).events;
      for (const [n, x] of b.rows.entries()) {
        const where = `${n + 1}. satır`;
        const ref = eventRef(x?.event);
        const ev = (await c.query('SELECT * FROM calendar_events WHERE ' + (/^\d{1,18}$/.test(ref ?? '') ? 'id = $1' : 'key = $1') + ' FOR UPDATE', [String(ref ?? '')])).rows[0];
        if (!ev) throw new HttpError(404, `${where}: etkinlik bulunamadı`);
        if (ev.category === 'burc') throw new HttpError(400, `${where}: burç tarihleri sabittir`);
        const year = whole(x.year, 2020, 2100, `${where}: yıl`);
        const t = parseDay(x.startsOn);
        if (t === null) throw new HttpError(400, `${where}: tarih YYYY-AA-GG olmalı`);
        // The year is the real day's (a day of Ramazan starting in the year before is that year's record).
        if (Number(x.startsOn.slice(0, 4)) !== year) throw new HttpError(400, `${where}: tarih ${year} yılında olmalı`);
        const days = x.days === undefined ? (ev.rule.days ?? 1) : whole(x.days, 1, LIMITS.daysMax, `${where}: gün sayısı`);
        const source = text(x.source, 2, 120, `${where}: kaynak`);
        const old = (await c.query("SELECT to_char(starts_on, 'YYYY-MM-DD') AS \"startsOn\", days, source, verified FROM calendar_dates WHERE event_id = $1 AND year = $2", [ev.id, year])).rows[0] ?? null;
        await c.query(
          `INSERT INTO calendar_dates (event_id, year, starts_on, days, source, verified) VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (event_id, year) DO UPDATE SET starts_on = $3, days = $4, source = $5, verified = $6, updated_at = now()`,
          [ev.id, year, x.startsOn, days, source, x.verified === true],
        );
        await c.query("UPDATE calendar_events SET rev = nextval('calendar_rev_seq'), updated_at = now() WHERE id = $1", [ev.id]);
        await audit(c, req, a, 'calendar.date', { id: String(ev.id), year, before: old, after: { startsOn: x.startsOn, days, source, verified: x.verified === true } });
        touched.add(String(ev.id));
      }
      for (const id of touched) await followYear(c, id, was.get(id));
      return [...touched];
    });
    await refreshCalendar();
    const now = nowMs();
    return { events: await Promise.all(ids.map((id) => adminView(snap.events.get(id), now))) };
  },

  async 'POST /api/admin/calendar/dates/remove'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = await tx(async (c) => {
      const prev = await lockEvent(c, eventRef(b.event));
      const year = whole(b.year, 2020, 2100, 'Yıl');
      const r = await c.query('DELETE FROM calendar_dates WHERE event_id = $1 AND year = $2 RETURNING *', [prev.id, year]);
      if (!r.rowCount) throw new HttpError(404, 'Bu yılın kaydı yok');
      await c.query("UPDATE calendar_events SET rev = nextval('calendar_rev_seq'), updated_at = now() WHERE id = $1", [prev.id]);
      await audit(c, req, a, 'calendar.date.remove', { id: String(prev.id), year, before: { days: r.rows[0].days, source: r.rows[0].source, verified: r.rows[0].verified } });
      return prev.id;
    });
    return { event: await viewOf(id) };
  },
};

/** The occurrences near now of an event (tests). */
export const nearOf = (id, now = nowMs()) => occurrencesNear(snap.events.get(String(id)), now);
