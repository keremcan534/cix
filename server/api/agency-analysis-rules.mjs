// The periods of Ajans / Yayıncı performans analizi (agency-analysis.mjs), without a database.
//
// - Days are Türkiye's (UTC+3 all year), a week runs Monday 00:00 to the next Monday 00:00: the bounds Ajans seviyeleri,
//   the week bonus and Kazanç Detayları count by. The last day of a chosen range is in it.
// - What a period is compared with: a week with the week before, a month with the calendar month before, chosen days with
//   as many days right before them. A period still running is compared with the same time from the previous one's start,
//   so that three days of this week never stand against seven of the last.
import { HttpError } from './core.mjs';
import { isDay, periodOf, trDay } from './diamond-ledger-rules.mjs';
import { addDays, weekStartOf } from './host-bonus-rules.mjs';

/** The longest range of days: a year (and a leap year's extra day). Measured in docs/AJANS_PERFORMANS.md. */
export const MAX_DAYS = 366;
/** The most agencies one call may name; "Tümü" (none named) has no such limit. */
export const MAX_AGENCIES = 100;

const DAY_MS = 86_400_000;
const midnight = (day) => new Date(`${day}T00:00:00+03:00`);
const noon = (day) => Date.parse(`${day}T12:00:00+03:00`);
const bad = (m) => {
  throw new HttpError(400, m);
};
const span = (start, end) => ({ start, end, from: midnight(start), to: midnight(addDays(end, 1)) });
export const daysIn = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1;

/**
 * The period a request names: `period` 'week' or 'month' with any `day` of it (today's without one), or 'range' with
 * `from` and `to` (both days in it). → { period, start, end, from, to, until, running, prev: { start, end, from, to,
 * until } }: `from` inclusive and `to` exclusive instants, `until` where the counting stops (now, while it runs).
 */
export function analysisPeriod({ period = 'week', day = null, from = null, to = null } = {}, now = new Date()) {
  const today = trDay(now);
  let cur;
  let prev;
  if (period === 'week' || period === 'month') {
    const d = day || today;
    if (!isDay(d)) bad('Geçersiz tarih');
    const p = periodOf(period, d);
    cur = span(p.start, p.end);
    const q = periodOf(period, addDays(p.start, -1));
    prev = span(q.start, q.end);
  } else if (period === 'range') {
    if (!from || !to || !isDay(from) || !isDay(to)) bad('Başlangıç ve bitiş gününü seç');
    if (from > to) bad('Bitiş günü başlangıçtan önce olamaz');
    const n = daysIn(from, to);
    if (n > MAX_DAYS) bad(`En çok ${MAX_DAYS} günlük aralık seçilebilir (seçtiğin ${n} gün)`);
    cur = span(from, to);
    prev = span(addDays(from, -n), addDays(from, -1));
  } else bad('Dönem haftalık, aylık ya da serbest tarih olabilir');
  if (cur.start > today) bad('Bu dönem henüz başlamadı');
  const running = +cur.to > +now;
  const until = running ? new Date(+now) : cur.to;
  const prevUntil = running ? new Date(Math.min(+prev.to, +prev.from + (+now - +cur.from))) : prev.to;
  return { period, ...cur, until, running, prev: { ...prev, until: prevUntil } };
}

/** The Mondays of the weeks that touch the days `start`–`end`. */
export function weeksOf(start, end) {
  const out = [];
  for (let w = weekStartOf(noon(start)); w <= end; w = addDays(w, 7)) out.push(w);
  return out;
}

/** The period as the answers carry it; `before`: the days it is compared with (`prev` is their totals). */
export const periodView = (p) => ({ period: p.period, start: p.start, end: p.end, running: p.running, until: p.until, before: { start: p.prev.start, end: p.prev.end, until: p.prev.until } });

/** The kinds of income the two reports show, and what is in each (income_events.source_type). */
export const KINDS = [
  { key: 'gift', label: 'Hediye', types: ['gift'] },
  { key: 'lucky', label: 'Şanslı hediye', types: ['lucky_gift'] },
  { key: 'backpack', label: 'Çanta hediyesi', types: ['bonus'] },
  { key: 'message', label: 'Mesaj', types: ['message'] },
  { key: 'call', label: 'Arama ve eşleşme', types: ['call'] },
  { key: 'other', label: 'Diğer', types: ['campaign', 'task_reward', 'other'] },
  { key: 'refund', label: 'İade', types: ['refund'] },
];
const KIND_OF = new Map(KINDS.flatMap((k) => k.types.map((t) => [t, k.key])));
export const kindOf = (type) => KIND_OF.get(type) ?? 'other';
export const noKinds = () => Object.fromEntries(KINDS.map((k) => [k.key, 0]));
