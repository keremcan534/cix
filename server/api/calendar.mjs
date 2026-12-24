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
//   POST /api/admin/calendar/items  { id, items: [{ kind: gift | shop, id }] } → { event }   the whole list, in order
//   POST /api/admin/calendar/dates  { rows: [{ event: id | key, year, startsOn, days?, source, verified }] } → { events }
//                                     a year's day: the bulk import of Diyanet's table, or a manual exception
//   POST /api/admin/calendar/dates/remove { event, year } → { event }
//
// What is seasonal: an item linked to an event that is ready, paused or archived (a draft's links don't count yet, so
// staff can prepare). Such an item is sold only while one of those events is ready and its sale window is open
// (seasonalOff): the shop and gift lists leave it out or show it off the shelf (every app, older ones too), a purchase
// or a send is refused after the ref claim (a retry of one that went through gets its replay). What was bought stays
// with its owner, worn and drawn as before; Çantam's gifts are sent as before (they are already someone's). Only one
// burç runs at a time by its fixed dates (the 12 are seeded; staff can't add another or move their dates).
//
// The state is computed from the clock and the table, never stored by a job, so a restart or a missed minute changes
// nothing; a pause is a state the clock can't undo. A sweep (CALENDAR_SWEEP_MS) notes when the set of open sales
// changed (calendar_state.flips): it is part of the catalog's version, so the phones read the catalog again then.
import { HttpError, auth, clientIp, db, readJson, text, tx } from './core.mjs';
import { live } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';
import { CATEGORIES, LIMITS, MODELS, PROFILES, STATUSES, ZODIAC, checkRule, currentOrNext, occurrencesNear, openOccurrence, parseDay, stateOf, zodiacAt } from './calendar-rules.mjs';

const env = process.env;
const POLL_MS = Math.max(100, Number(env.CALENDAR_POLL_MS) || 10_000);
const SWEEP_MS = Math.max(100, Number(env.CALENDAR_SWEEP_MS) || 60_000);
const nowMs = () => Date.now();

// --- The table, in memory -----------------------------------------------------------------------------------------

let snap = { rev: 0, flips: 0, events: new Map(), byItem: new Map(), place: new Map() };
const PUBLISHED = new Set(['ready', 'paused', 'archived']);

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
  items: [],
});

/** Reads the tables again (never back to an older copy). */
export async function refreshCalendar(q = db) {
  const [e, d, i, s] = await Promise.all([
    q.query('SELECT * FROM calendar_events ORDER BY id'),
    q.query("SELECT event_id, year, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, days, source, verified FROM calendar_dates"),
    q.query('SELECT * FROM calendar_items ORDER BY sort, item_kind, item_id'),
    q.query('SELECT flips FROM calendar_state WHERE id = 1'),
  ]);
  const rev = e.rows.reduce((m, x) => Math.max(m, Number(x.rev)), 0);
  const flips = Number(s.rows[0]?.flips ?? 0);
  if (rev < snap.rev) return snap;
  const events = new Map(e.rows.map((r) => [String(r.id), evOf(r)]));
  for (const r of d.rows) events.get(String(r.event_id))?.dates.set(r.year, { startsOn: r.starts_on, days: r.days, source: r.source, verified: r.verified });
  const byItem = new Map();
  const place = new Map();
  for (const r of i.rows) {
    const ev = events.get(String(r.event_id));
    if (!ev) continue;
    ev.items.push({ kind: r.item_kind, id: r.item_id });
    // Sezonluk (owner, 8 Dec 2026): an item linked to an event, a draft's too, is shown under the app's Sezonluk place,
    // with the event's name; the highest priority event when it is in several. An archived one no longer places it.
    if (ev.status !== 'archived') {
      const k = `${r.item_kind}:${r.item_id}`;
      const was = place.get(k);
      if (!was || ev.priority > was.priority) place.set(k, ev);
    }
    if (!PUBLISHED.has(ev.status)) continue;
    const k = `${r.item_kind}:${r.item_id}`;
    byItem.set(k, [...(byItem.get(k) ?? []), ev]);
  }
  snap = { rev, flips: Math.max(flips, snap.flips), events, byItem, place };
  return snap;
}

/** Canlı ayarlar › Takvim ve Özel Günler (calendar_on): off, nothing opens and nothing is placed (calendar-rules CALENDAR_AMOUNTS). */
const calendarOn = () => !!live().calendarOn;

const saleOpen = (ev, now) => calendarOn() && ev.status === 'ready' && openOccurrence(ev, now, 'sale') !== null;

/**
 * Whether a seasonal item is out of its season now: true when it is linked to a ready, paused or archived event and no
 * ready one of them has its sale open. An item in no event (or only in drafts) is never off. kind: 'gift' | 'shop'.
 */
export function seasonalOff(kind, id, now = nowMs()) {
  const evs = snap.byItem.get(`${kind}:${id}`);
  return evs ? !evs.some((ev) => saleOpen(ev, now)) : false;
}
/**
 * Where the app shows an item: under Sezonluk, in its event's group, when it is linked to an event that isn't archived
 * (drafts too, so a season's items can wait there as Yakında). → { key, name } or null. An older app ignores it.
 */
export function seasonOf(kind, id) {
  if (!calendarOn()) return null;
  const ev = snap.place.get(`${kind}:${id}`);
  return ev ? { key: ev.key ?? `e${ev.id}`, name: ev.name } : null;
}
/** Added to the catalog's and /api/config's version: grows with every change here and every season opening or closing. */
export const calendarRev = () => snap.rev + snap.flips;

const openIds = (now) => [...snap.events.values()].filter((ev) => saleOpen(ev, now)).map((ev) => ev.id).sort().join(',');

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
  if (!ev.items.length) out.push('İçerik bağlanmadı');
  if (!currentOrNext(ev, now)) out.push(ev.model === 'yearly' ? 'Bu yılın doğrulanmış tarihi girilmedi' : 'Önümüzdeki tarihi yok');
  return out;
}

async function adminView(ev, now) {
  const { giftNameOf } = await import('./custom-gifts.mjs');
  const { shopItem } = await import('./shop-items.mjs');
  const { packItem } = await import('./emoji.mjs');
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
    items: ev.items.map((x) => ({ ...x, name: (x.kind === 'gift' ? giftNameOf(x.id) : (shopItem(x.id) ?? packItem(x.id, { any: true }))?.name) ?? null })),
    problems: problemsOf(ev, now),
  };
}

/** What a phone shows: the ready events running now or announced, most important first, and the burç season now. */
function publicView(now) {
  const events = [];
  if (!calendarOn()) return { now: iso(now), zodiac: null, events };
  for (const ev of snap.events.values()) {
    if (ev.status !== 'ready' || !ev.items.length) continue;
    const o = currentOrNext(ev, now);
    if (!o || o.announceAt > now) continue;
    events.push({ id: ev.id, key: ev.key, category: ev.category, name: ev.name, description: ev.description, priority: ev.priority, ...occView(o), onSale: saleOpen(ev, now), items: ev.items });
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
 * The items as sent: each an existing gift (not a bond gift) or shop item / emoji pack, once, in order. One off the
 * shelves (Kapalı) too: a season's items wait there closed until staff open them.
 */
async function itemsOf(list, profile) {
  if (!Array.isArray(list) || list.length > LIMITS.itemsMax) throw new HttpError(400, `En çok ${LIMITS.itemsMax} ürün bağlanır`);
  const { allGifts } = await import('./custom-gifts.mjs');
  const { shopItem } = await import('./shop-items.mjs');
  const { packItem } = await import('./emoji.mjs');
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
    } else throw new HttpError(400, 'Ürün türü gift ya da shop olmalı');
    const k = `${kind}:${id}`;
    if (seen.has(k)) throw new HttpError(400, `Aynı ürün iki kez: ${id}`);
    seen.add(k);
    return { kind, id };
  });
}

/**
 * What can be linked, for the panel's picker (its staff may not have Hediyeler's or Mağaza's permission): every gift
 * but the bond gifts, every shop item but seat colours, Özel IDs and rides, every emoji pack, with the picture each has.
 */
async function choices() {
  const { allGifts } = await import('./custom-gifts.mjs');
  const { allShopItems } = await import('./shop-items.mjs');
  const { allPacks } = await import('./emoji.mjs');
  const { BOND_GIFTS } = await import('./catalog.mjs');
  return {
    gifts: allGifts()
      .filter((g) => !BOND_GIFTS.has(g.id))
      .map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, price: g.price, cat: g.cat, enabled: g.enabled, icon: g.icon ?? null })),
    shop: [
      ...allShopItems()
        .filter((x) => !['seat', 'specialId', 'ride'].includes(x.kind))
        .map((x) => ({ id: x.sku, kind: x.kind, name: x.name, price: x.price, days: x.days, enabled: x.enabled, pic: x.art?.url ?? x.icon?.url ?? null })),
      ...allPacks().map((p) => ({ id: `pack-${p.id}`, kind: 'sticker', name: p.name, price: p.price, days: null, enabled: p.enabled, pic: null })),
    ],
  };
}

// --- Routes --------------------------------------------------------------------------------------------------------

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
        const ev = (await refreshCalendar(c)).events.get(String(prev.id));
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
    const id = await tx(async (c) => {
      const prev = await lockEvent(c, eventRef(b.id));
      const items = await itemsOf(b.items, prev.profile);
      const old = (await c.query('SELECT item_kind AS kind, item_id AS id FROM calendar_items WHERE event_id = $1 ORDER BY sort', [prev.id])).rows;
      if (prev.status === 'ready' && !items.length) throw new HttpError(409, 'Hazır etkinliğin içeriği boş kalamaz; önce taslağa alın');
      await c.query('DELETE FROM calendar_items WHERE event_id = $1', [prev.id]);
      for (const [i, x] of items.entries()) await c.query('INSERT INTO calendar_items (event_id, item_kind, item_id, sort) VALUES ($1, $2, $3, $4)', [prev.id, x.kind, x.id, i]);
      await c.query("UPDATE calendar_events SET rev = nextval('calendar_rev_seq'), updated_at = now() WHERE id = $1", [prev.id]);
      await audit(c, req, a, 'calendar.items', { id: String(prev.id), before: old, after: items });
      return prev.id;
    });
    return { event: await viewOf(id) };
  },

  async 'POST /api/admin/calendar/dates'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 500) throw new HttpError(400, '1–500 satır gönderin');
    const ids = await tx(async (c) => {
      const touched = new Set();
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

/** For tests and the panel: the events of the item `kind:id` (published ones). */
export const eventsOfItem = (kind, id) => (snap.byItem.get(`${kind}:${id}`) ?? []).map((ev) => ev.id);
/** The occurrences near now of an event (tests). */
export const nearOf = (id, now = nowMs()) => occurrencesNear(snap.events.get(String(id)), now);
