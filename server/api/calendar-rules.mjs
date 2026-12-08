// Takvim ve Özel Günler (docs/TAKVIM.md): the pure rules of the calendar engine — the burç seasons, the date models,
// an event's real day and its windows (event, sale, announcement) in a given year, and the content profiles. No
// database, no clock: every function takes `now` (ms). calendar.mjs keeps the events and applies these.
//
// Time is Turkey's: Europe/Istanbul has been UTC+3 all year since 2016, so a day starts at 21:00 UTC the day before.
// A window starts inclusive at 00.00 of its first day and ends exclusive at 00.00 after its last day.
//
// Date models (an event's `model` and `rule`):
//   fixed  { month, day, days? }                  the same day every year (29 Ekim; a yıldönümü too)
//   nth    { month, weekday, nth, days? }         the nth weekday of a month (Anneler Günü: May, Sunday (0), 2nd);
//                                                 nth -1: the last one
//   range  { from: { month, day }, to: { month, day } }   the same span every year, `to` inclusive; it may cross
//                                                 the new year (Oğlak: 22 Dec – 19 Jan): its year is its start's
//   yearly { days? }                              a day that moves every year (bayramlar, kandiller): only from a
//                                                 verified yearly date record, never guessed
//   once   { start: 'YYYY-MM-DD', days? }         one time (a campaign, a SimilarClub event)
// A verified yearly record (calendar_dates) replaces the computed day of any model for that year: the manual
// exception, a postponed or moved day. An unverified one counts for nothing.
//
// Around the real day: the event begins `before` days earlier and ends `after` days later (Sevgililer Günü 14 Şubat,
// its event 7–16 Şubat: before 7, after 2); the sale its own `saleBefore` / `saleAfter` (null: the event's); the
// announcement `announceDays` before the event begins. Changing these never changes the real day.

export const DAY = 24 * 60 * 60 * 1000;
/** Europe/Istanbul: UTC+3 all year (no summer time since 2016). */
export const TR_OFFSET = 3 * 60 * 60 * 1000;

/** 00.00 Turkey time of a calendar day (month 1–12; day may overflow, Date.UTC rolls it). */
export const trDay = (y, m, d) => Date.UTC(y, m - 1, d) - TR_OFFSET;
/** Turkey's calendar year at `now`. */
export const trYear = (now) => new Date(now + TR_OFFSET).getUTCFullYear();
/** 'YYYY-MM-DD' of a Turkey midnight. */
export const isoDay = (t) => new Date(t + TR_OFFSET).toISOString().slice(0, 10);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A 'YYYY-MM-DD' that is a real day → its Turkey midnight, else null. */
export function parseDay(s) {
  const m = typeof s === 'string' ? DATE.exec(s) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = trDay(y, mo, d);
  return isoDay(t) === s ? t : null;
}

// --- Burçlar ---------------------------------------------------------------------------------------------------------

/** The 12 burç seasons (owners' spec, 6 Dec 2026): key, name, symbol, first day, last day (inclusive). */
export const ZODIAC = Object.freeze(
  [
    ['koc', 'Koç', '♈', [3, 21], [4, 19]],
    ['boga', 'Boğa', '♉', [4, 20], [5, 20]],
    ['ikizler', 'İkizler', '♊', [5, 21], [6, 20]],
    ['yengec', 'Yengeç', '♋', [6, 21], [7, 22]],
    ['aslan', 'Aslan', '♌', [7, 23], [8, 22]],
    ['basak', 'Başak', '♍', [8, 23], [9, 22]],
    ['terazi', 'Terazi', '♎', [9, 23], [10, 22]],
    ['akrep', 'Akrep', '♏', [10, 23], [11, 21]],
    ['yay', 'Yay', '♐', [11, 22], [12, 21]],
    ['oglak', 'Oğlak', '♑', [12, 22], [1, 19]],
    ['kova', 'Kova', '♒', [1, 20], [2, 18]],
    ['balik', 'Balık', '♓', [2, 19], [3, 20]],
  ].map(([key, name, symbol, [fm, fd], [tm, td]]) => Object.freeze({ key, name, symbol, rule: Object.freeze({ from: { month: fm, day: fd }, to: { month: tm, day: td } }) })),
);
/** The burç season covering `now`: { key, name, symbol, start, end }. Exactly one, always. */
export function zodiacAt(now) {
  const y = trYear(now);
  for (const z of ZODIAC)
    for (const year of [y - 1, y]) {
      const r = realOf('range', z.rule, year);
      if (r.start <= now && now < r.end) return { key: z.key, name: z.name, symbol: z.symbol, start: r.start, end: r.end };
    }
  return null;
}

// --- Categories and content profiles ------------------------------------------------------------------------------

/**
 * Content profiles: what an event of the kind does by default. `gifts`: gifts may be linked (an anma günü has none:
 * owners, 6 Dec 2026, a frame and an info band only); `notify`: its "başladı" and "son gün" notices (owners: on for
 * burç and celebrations, off for religious and anma days).
 */
export const PROFILES = Object.freeze({
  celebration: { label: 'Kutlama', gifts: true, notify: true },
  commercial: { label: 'Kampanya', gifts: true, notify: true },
  cultural: { label: 'Kültürel', gifts: true, notify: true },
  community: { label: 'Topluluk', gifts: true, notify: true },
  religious: { label: 'Dinî', gifts: true, notify: false },
  commemoration: { label: 'Anma', gifts: false, notify: false },
});
/** Categories, each with the profile it starts with. */
export const CATEGORIES = Object.freeze({
  burc: { label: 'Burç sezonu', profile: 'celebration' },
  resmi: { label: 'Resmî tatil', profile: 'celebration' },
  milli: { label: 'Millî bayram', profile: 'celebration' },
  anma: { label: 'Anma günü', profile: 'commemoration' },
  dini: { label: 'Dinî gün', profile: 'religious' },
  uluslararasi: { label: 'Uluslararası gün', profile: 'celebration' },
  kulturel: { label: 'Kültürel etkinlik', profile: 'cultural' },
  festival: { label: 'Mevsim festivali', profile: 'celebration' },
  similar: { label: 'SimilarClub etkinliği', profile: 'community' },
  yildonumu: { label: 'Yıldönümü', profile: 'community' },
  kampanya: { label: 'Kampanya', profile: 'commercial' },
});
export const MODELS = Object.freeze({
  fixed: 'Her yıl aynı gün',
  nth: 'Ayın belirli haftası (ör. Mayıs 2. pazar)',
  range: 'Her yıl aynı aralık',
  yearly: 'Her yıl değişen gün (yıllık kayıttan)',
  once: 'Tek seferlik',
});
/** Who an event is for: draft (being prepared), ready (runs on its dates), paused, archived. */
export const STATUSES = Object.freeze(['draft', 'ready', 'paused', 'archived']);
export const LIMITS = Object.freeze({ nameMin: 2, nameMax: 60, descMax: 300, daysMax: 62, offsetMax: 60, announceMax: 30, itemsMax: 60, priorityMax: 100 });

// --- Rules ---------------------------------------------------------------------------------------------------------

const whole = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : null);
const monthDay = (o) => {
  const month = whole(o?.month, 1, 12);
  const day = whole(o?.day, 1, 31);
  // 29 Şubat is refused as a yearly day: it has no day three years out of four.
  return month && day && day <= [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ? { month, day } : null;
};

/** A rule as sent, checked for its model: the clean rule, or a Turkish sentence of what is wrong. */
export function checkRule(model, rule) {
  const r = rule && typeof rule === 'object' ? rule : {};
  const days = r.days === undefined || r.days === null ? 1 : whole(r.days, 1, LIMITS.daysMax);
  if (!days) return { error: `Süre 1–${LIMITS.daysMax} gün olmalı` };
  switch (model) {
    case 'fixed': {
      const md = monthDay(r);
      return md ? { rule: { ...md, days } } : { error: 'Ay ve gün geçerli olmalı (29 Şubat olmaz)' };
    }
    case 'nth': {
      const month = whole(r.month, 1, 12);
      const weekday = whole(r.weekday, 0, 6);
      const nth = r.nth === -1 ? -1 : whole(r.nth, 1, 5);
      return month && weekday !== null && nth ? { rule: { month, weekday, nth, days } } : { error: 'Ay, haftanın günü (0 pazar … 6 cumartesi) ve kaçıncı olduğu (1–5, son için -1) gerekli' };
    }
    case 'range': {
      const from = monthDay(r.from);
      const to = monthDay(r.to);
      if (!from || !to) return { error: 'Başlangıç ve bitiş ayı ve günü geçerli olmalı' };
      const span = (realOf('range', { from, to }, 2027).end - realOf('range', { from, to }, 2027).start) / DAY;
      return span <= 366 ? { rule: { from, to } } : { error: 'Aralık en çok bir yıl olabilir' };
    }
    case 'yearly':
      return { rule: { days } };
    case 'once': {
      const t = parseDay(r.start);
      return t !== null ? { rule: { start: r.start, days } } : { error: 'Tarih YYYY-AA-GG biçiminde gerçek bir gün olmalı' };
    }
    default:
      return { error: `Tarih türü: ${Object.keys(MODELS).join(', ')}` };
  }
}

/** The weekday (0 Sunday … 6 Saturday) of a Turkey day. */
const weekdayOf = (t) => new Date(t + TR_OFFSET).getUTCDay();

/**
 * The real day(s) of a model in `year` (no records): { start, end } (end exclusive), or null when the model has none
 * that year (yearly; once in another year).
 */
export function realOf(model, rule, year) {
  const days = rule.days ?? 1;
  switch (model) {
    case 'fixed': {
      const start = trDay(year, rule.month, rule.day);
      return { start, end: start + days * DAY };
    }
    case 'nth': {
      let start;
      if (rule.nth > 0) {
        const first = trDay(year, rule.month, 1);
        start = first + (((rule.weekday - weekdayOf(first) + 7) % 7) + (rule.nth - 1) * 7) * DAY;
        // A 5th that the month doesn't have: none that year.
        if (isoDay(start).slice(5, 7) !== String(rule.month).padStart(2, '0')) return null;
      } else {
        const last = trDay(year, rule.month + 1, 0);
        start = last - ((weekdayOf(last) - rule.weekday + 7) % 7) * DAY;
      }
      return { start, end: start + days * DAY };
    }
    case 'range': {
      const start = trDay(year, rule.from.month, rule.from.day);
      const crosses = rule.to.month < rule.from.month || (rule.to.month === rule.from.month && rule.to.day < rule.from.day);
      return { start, end: trDay(crosses ? year + 1 : year, rule.to.month, rule.to.day + 1) };
    }
    case 'once': {
      const start = parseDay(rule.start);
      return start !== null && trYear(start) === year ? { start, end: start + days * DAY } : null;
    }
    default:
      return null;
  }
}

/**
 * An event's occurrence in `year`: the real day and the windows, or null when it has none (a yearly day without a
 * verified record, a once in another year). `ev`: { model, rule, before, after, saleBefore, saleAfter, announceDays,
 * dates: Map year → { startsOn, days, verified } }.
 */
export function occurrenceOf(ev, year) {
  const rec = ev.dates?.get(year);
  let real;
  if (rec?.verified) {
    const start = parseDay(rec.startsOn);
    real = start === null ? null : { start, end: start + (rec.days ?? ev.rule.days ?? 1) * DAY, recorded: true };
  } else real = realOf(ev.model, ev.rule, year);
  if (!real) return null;
  const start = real.start - (ev.before ?? 0) * DAY;
  const end = real.end + (ev.after ?? 0) * DAY;
  const saleStart = real.start - (ev.saleBefore ?? ev.before ?? 0) * DAY;
  const saleEnd = real.end + (ev.saleAfter ?? ev.after ?? 0) * DAY;
  return { year, realStart: real.start, realEnd: real.end, start, end, saleStart, saleEnd, announceAt: start - (ev.announceDays ?? 0) * DAY, recorded: real.recorded === true };
}

/** The occurrences that may touch `now` or come next: last year's (a span crossing the new year), this year's, the next two. */
export const occurrencesNear = (ev, now) => {
  const y = trYear(now);
  return [y - 1, y, y + 1, y + 2].map((year) => occurrenceOf(ev, year)).filter(Boolean);
};

/** The occurrence whose `kind` window ('event' or 'sale') holds `now`, else null. */
export function openOccurrence(ev, now, kind = 'sale') {
  for (const o of occurrencesNear(ev, now)) {
    const [s, e] = kind === 'sale' ? [o.saleStart, o.saleEnd] : [o.start, o.end];
    if (s <= now && now < e) return o;
  }
  return null;
}

/** The next occurrence whose event hasn't ended (running or to come), else null. */
export const currentOrNext = (ev, now) => occurrencesNear(ev, now).find((o) => o.end > now) ?? null;

/**
 * Where an event stands for the panel: draft, paused, archived, or (ready) active, announced, upcoming, ended,
 * nodate (no occurrence this year or the next: a yearly day still unrecorded).
 */
export function stateOf(ev, now) {
  if (ev.status !== 'ready') return ev.status;
  const o = currentOrNext(ev, now);
  if (!o) return occurrencesNear(ev, now).length ? 'ended' : 'nodate';
  if (o.start <= now) return 'active';
  return o.announceAt <= now ? 'announced' : 'upcoming';
}

/**
 * Canlı ayarlar (live-registry.mjs roomEntries): the whole calendar's switch. Off (owners, 8 Dec 2026: merged now, opened
 * later): no season opens, an item linked to a ready event isn't sold, nothing is placed under the app's Sezonluk (it
 * says Yakında) and GET /api/calendar shows nothing. The panel's Takvim page still prepares everything.
 */
export const CALENDAR_AMOUNTS = {
  calendar_on: {
    group: 'Takvim ve Özel Günler',
    field: 'calendarOn',
    label: 'Takvim ve Özel Günler',
    default: 0,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: '1: burç sezonları ve özel günler tarihlerinde kendiliğinden açılır; hazır etkinliklere bağlı hediye ve ürünler yalnız satış tarihlerinde satılır, uygulamada Sezonluk bölümlerinde görünür. 0: takvim kapalı; hazır etkinliklere bağlı ürünler satılmaz, uygulamada Sezonluk “Yakında” yazar. Panelde Takvim sayfası her iki durumda da hazırlanabilir.',
    text: (a, b) => `Takvim ve Özel Günler: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
};
