// Kazanç Detayları (owners, 23 Dec 2026): the periods, rows and totals of a person's diamonds, as the server sends them
// (GET /api/ledger/diamonds, GET /api/ledger/gifts: server/api/diamond-ledger.mjs) and the screens draw them. The kinds and their
// names are the server's: the app knows a few keys for their icons and shows the rest as they come. The demo (no server) builds
// the same answers from the phone's own records. Pure, for node --test.
import { MONTHS, SHORT_MONTHS } from '@/lib/tr';

/** 'all': every day so far (only the pages of Gelir kaynakları, whose own list has it). */
export type Period = 'day' | 'week' | 'month' | 'all';
export const PERIODS: [Period, string][] = [
  ['day', 'Günlük'],
  ['week', 'Haftalık'],
  ['month', 'Aylık'],
];
export const PERIODS_ALL: [Period, string][] = [...PERIODS, ['all', 'Tümü']];

/** in: earned. out: left, was taken back, or came back from leaving. other: not recognised. */
export type KindGroup = 'in' | 'out' | 'other';
export type KindName = { key: string; group: KindGroup; label: string };
export type KindSum = KindName & { in: number; out: number; n: number };
/** all · in (Gelenler) · out (Giderler) · one kind's key. */
export type Filter = string;
export type DaySum = { day: string; in: number; out: number; n: number };
export type Person = { id: string; name: string; avatarUrl?: string | null };
export type RowGift = { id: string | null; name: string; count: number; emoji?: string };

/** A row as the server sends it. */
export type RawRow = {
  id: number;
  kind: string;
  title: string;
  minute?: number | null;
  amount: number;
  balance: number | null;
  at: string;
  from: string | null;
  code: string | null;
  gift?: RowGift;
  place?: string | null;
};
/** The same on the screens: `at` in ms, with its day and clock in Türkiye (the periods are Türkiye's, wherever the phone is). */
export type Row = Omit<RawRow, 'at' | 'minute' | 'gift' | 'place'> & { minute: number | null; gift: RowGift | null; place: string | null; at: number; day: string; clock: string };
export type RowsPage = { rows: RawRow[]; next: number | null; people: Person[] };
export type SenderSum = { id: string; count: number; total: number; n?: number };
export type PeriodPage = RowsPage & { period: Period; start: string; end: string; today: string; first: string | null; kinds: KindSum[]; days: DaySum[]; senders?: SenderSum[]; senderCount?: number };
export type GiftLine = { kind: string; title: string; gift: RowGift; total: number; n: number; last: string; senderCount: number; senders: SenderSum[] };
export type GiftsPage = { period: Period; start: string; end: string; today: string; kinds: KindName[]; gifts: GiftLine[]; people: Person[] };

// ---- Days and periods (Türkiye, UTC+3 all year)
const TR = 3 * 3_600_000;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const dayOf = (at: number) => iso(new Date(at + TR));
export const clockOf = (at: number) => new Date(at + TR).toISOString().slice(11, 16);
export const addDays = (day: string, n: number) => iso(new Date(+utc(day) + n * 86_400_000));

/** Whether a page's parameter is a day written YYYY-MM-DD. */
export const isDayText = (day: string | undefined): day is string => /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && !Number.isNaN(+utc(day!));

/** The first day of the period `day` is in: the day itself, its Monday, the 1st of its month. 'all' is the same whatever its day. */
export function periodStart(period: Period, day: string): string {
  if (period === 'day' || period === 'all') return day;
  if (period === 'week') return addDays(day, -((utc(day).getUTCDay() + 6) % 7));
  return `${day.slice(0, 8)}01`;
}
/** The first day of the period `n` periods after the one that starts on `start`. */
export function stepPeriod(period: Period, start: string, n: number): string {
  if (period !== 'month') return addDays(start, n * (period === 'week' ? 7 : 1));
  const d = utc(start);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}
export const periodEnd = (period: Period, start: string) => addDays(stepPeriod(period, start, 1), -1);
/** The day the period control goes to when `to` replaces `from`: today while today was in it, else the last day that was on screen. */
export function dayFor(from: Period, start: string, today: string): string {
  if (from === 'all') return today;
  const end = periodEnd(from, start);
  return start <= today && today <= end ? today : end;
}

const WEEKDAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const dayMonth = (day: string, year: boolean) => {
  const d = utc(day);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`;
};
/** "23 Aralık Çarşamba" · "21–27 Aralık" · "Aralık 2026": the period's dates; the year only when it isn't today's. */
export function periodDates(period: Period, start: string, today: string): string {
  if (period === 'all') return 'Tüm zamanlar';
  const d = utc(start);
  if (period === 'month') return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const far = start.slice(0, 4) !== today.slice(0, 4);
  if (period === 'day') return `${dayMonth(start, far)} ${WEEKDAYS[d.getUTCDay()]}`;
  const end = periodEnd(period, start);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${d.getUTCDate()}–${dayMonth(end, far)}`;
  return `${dayMonth(start, far && start.slice(0, 4) !== end.slice(0, 4))} – ${dayMonth(end, far)}`;
}
/** "Bugün", "Dün", "Bu hafta", "Geçen hafta", "Bu ay", "Geçen ay", or null for one further back. */
export function periodName(period: Period, start: string, today: string): string | null {
  if (period === 'all') return null;
  const now = periodStart(period, today);
  const names = { day: ['Bugün', 'Dün'], week: ['Bu hafta', 'Geçen hafta'], month: ['Bu ay', 'Geçen ay'] }[period];
  return start === now ? names[0] : start === stepPeriod(period, now, -1) ? names[1] : null;
}
/** What the period control says: "Bugün · 23 Aralık Çarşamba". */
export function periodTitle(period: Period, start: string, today: string): string {
  const name = periodName(period, start, today);
  return name ? `${name} · ${periodDates(period, start, today)}` : periodDates(period, start, today);
}
/**
 * The day of the first diamond: nothing can be before it. Null: there has been none; undefined: not known yet.
 */
export type FirstDay = string | null | undefined;
/** Whether there is a period after this one, and one before it that can hold anything. */
export function canStep(period: Period, start: string, today: string, first: FirstDay) {
  if (period === 'all') return { next: false, back: false };
  return { next: start < periodStart(period, today), back: first === undefined || (first !== null && start > periodStart(period, first)) };
}

/** How far back the list of periods goes; the arrows go on from there. */
const CHOICES: Record<Period, number> = { day: 60, week: 26, month: 24, all: 1 };
/** The periods to pick from, newest first, back to the first diamond's; the one on screen is always among them. */
export function periodChoices(period: Period, start: string, today: string, first: FirstDay): { key: string; label: string }[] {
  const out: string[] = [];
  // Not known yet: as far back as the list goes.
  const last = first === undefined ? '' : periodStart(period, first ?? today);
  for (let s = periodStart(period, today); out.length < CHOICES[period] && s >= last; s = stepPeriod(period, s, -1)) out.push(s);
  if (!out.includes(start)) out.push(start);
  return out.map((s) => ({ key: s, label: periodTitle(period, s, today) }));
}

// ---- Rows
export function toRow(r: RawRow): Row {
  const at = Date.parse(r.at);
  const known = Number.isFinite(at);
  return { ...r, minute: r.minute ?? null, gift: r.gift ?? null, place: r.place ?? null, at: known ? at : 0, day: known ? dayOf(at) : '', clock: known ? clockOf(at) : '' };
}
/** "Sesli arama · 3. dakika" for a call's minute, the row's own name otherwise. */
export const rowTitle = (r: Pick<Row, 'title' | 'minute'>) => (r.minute ? `${r.title} · ${r.minute}. dakika` : r.title);
/** "21 Ara 14:05": a row's moment where no day heads it. */
export function rowStamp(r: Pick<Row, 'day' | 'clock'>, today: string): string {
  if (!r.day) return '';
  if (r.day === today) return r.clock;
  const d = utc(r.day);
  return `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]} ${r.clock}`;
}
const PLACE: Record<string, string> = { room: 'Odada', chat: 'Sohbette', moment: 'Anlarda', profile: 'Profilde', family: 'Aile sohbetinde' };
/** Where a gift was sent, or null when the row doesn't say. */
export const placeName = (place: string | null) => (place && Object.hasOwn(PLACE, place) ? PLACE[place] : null);

/** The rows of the next page after the ones there are; a row that is there already is not added again. */
export function appendRows(rows: Row[], more: Row[]): Row[] {
  const have = new Set(rows.map((r) => r.id));
  return [...rows, ...more.filter((r) => !have.has(r.id))];
}
/**
 * The first page read again while there are rows on screen: it goes on top and the rows after its last one stay, so a list scrolled
 * down doesn't jump back. Null when the two don't meet (too much is new): the list starts over from the new page.
 */
export function refreshRows(rows: Row[], first: Row[]): Row[] | null {
  const at = first.length ? rows.findIndex((r) => r.id === first[first.length - 1].id) : -1;
  return at < 0 ? null : [...first, ...rows.slice(at + 1)];
}

export type ListItem = { type: 'day'; key: string; day: string; sum: DaySum | null } | { type: 'row'; key: string; row: Row; line: boolean };
/** The list as drawn: in a week or a month each day is headed by its date and its own totals. `line`: a row over it to part it from. */
export function listItems(rows: Row[], days: DaySum[], period: Period): ListItem[] {
  const sums = new Map(days.map((d) => [d.day, d]));
  const out: ListItem[] = [];
  let day = '';
  for (const row of rows) {
    if (period !== 'day' && row.day !== day) {
      day = row.day;
      out.push({ type: 'day', key: `g${day}`, day, sum: sums.get(day) ?? null });
    }
    out.push({ type: 'row', key: String(row.id), row, line: out.at(-1)?.type === 'row' });
  }
  return out;
}

// ---- Totals and filters
const has = (filter: Filter, k: KindName) => filter === 'all' || filter === k.key || (filter === 'in' ? k.group !== 'out' : filter === 'out' && k.group === 'out');
/** The period's totals for the filter: earned, spent (or taken back) and what came back from it. */
export function totalsOf(kinds: KindSum[], filter: Filter = 'all') {
  const t = { in: 0, out: 0, back: 0, n: 0 };
  for (const k of kinds) {
    if (!has(filter, k)) continue;
    if (k.group === 'out') t.back += k.in;
    else t.in += k.in;
    t.out += k.out;
    t.n += k.n;
  }
  return t;
}
export type FilterChip = { key: Filter; label: string; n?: number };
/**
 * The filters: Tümü, what can be earned, then Giderler and the kinds of it that the period has. `chosen` stays among them in a period
 * that has none of it.
 */
export function filtersOf(kinds: KindSum[], chosen?: FilterChip): FilterChip[] {
  const chip = (k: KindSum) => ({ key: k.key, label: k.label, n: k.n });
  const out: FilterChip[] = [
    { key: 'all', label: 'Tümü', n: kinds.reduce((t, k) => t + k.n, 0) },
    ...kinds.filter((k) => k.group !== 'out').map(chip),
    { key: 'out', label: 'Giderler', n: kinds.reduce((t, k) => t + (k.group === 'out' ? k.n : 0), 0) },
    ...kinds.filter((k) => k.group === 'out' && k.n > 0).map(chip),
  ];
  return !chosen || out.some((c) => c.key === chosen.key) ? out : [...out, { ...chosen, n: 0 }];
}
/** The breakdown: the kinds with something in the period, the largest first, what was earned before what left. */
export function breakdownOf(kinds: KindSum[]): KindSum[] {
  return kinds.filter((k) => k.in || k.out).sort((a, b) => Number(a.group === 'out') - Number(b.group === 'out') || Math.max(b.in, b.out) - Math.max(a.in, a.out));
}

// ---- Without a server (the demo): the same answers from the phone's own records
/** The kinds the app can name itself: the demo's, and the filters until the server's first answer. */
const DEMO_KINDS: KindName[] = [
  { key: 'gift', group: 'in', label: 'Hediyeler' },
  { key: 'message', group: 'in', label: 'Mesajlar' },
  { key: 'photo', group: 'in', label: 'Ücretli fotoğraf' },
  { key: 'call', group: 'in', label: 'Aramalar' },
  { key: 'bonus', group: 'in', label: 'Bonuslar' },
  { key: 'other_out', group: 'out', label: 'Diğer giderler' },
];
export const FIRST_KINDS: KindSum[] = DEMO_KINDS.filter((k) => k.group === 'in').map((k) => ({ ...k, in: 0, out: 0, n: 0 }));
const sumDays = (rows: Row[]): DaySum[] => {
  const by = new Map<string, DaySum>();
  for (const r of rows) {
    const d = by.get(r.day) ?? { day: r.day, in: 0, out: 0, n: 0 };
    by.set(r.day, { ...d, in: d.in + Math.max(0, r.amount), out: d.out + Math.max(0, -r.amount), n: d.n + 1 });
  }
  return [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
};
const asSent = (r: Row): RawRow => ({ id: r.id, kind: r.kind, title: r.title, amount: r.amount, balance: r.balance, at: new Date(r.at).toISOString(), from: r.from, code: r.code, ...(r.gift && { gift: r.gift }) });
/** The demo's rows of a period, as the server would answer. */
export function demoPage(all: Row[], q: { period: Period; day: string; kind: Filter; gift?: string }, today: string): PeriodPage {
  const start = periodStart(q.period, q.day);
  const end = periodEnd(q.period, start);
  const inPeriod = all.filter((r) => r.day >= start && r.day <= end).sort((a, b) => b.at - a.at);
  const kinds = DEMO_KINDS.map((k) => {
    const mine = inPeriod.filter((r) => r.kind === k.key);
    return { ...k, in: mine.reduce((t, r) => t + Math.max(0, r.amount), 0), out: mine.reduce((t, r) => t + Math.max(0, -r.amount), 0), n: mine.length };
  });
  const rows = inPeriod.filter((r) => kinds.some((k) => k.key === r.kind && has(q.kind, k)) && (q.gift === undefined || r.gift?.name === q.gift));
  const senders = q.gift === undefined ? null : sendersOf(rows);
  const first = all.reduce<string | null>((d, r) => (d === null || r.day < d ? r.day : d), null);
  return { period: q.period, start, end, today, first, kinds, days: sumDays(rows), rows: rows.map(asSent), next: null, people: [], ...(senders && { senders, senderCount: senders.length }) };
}
const sendersOf = (rows: Row[]): SenderSum[] => {
  const by = new Map<string, SenderSum>();
  for (const r of rows) {
    if (!r.from) continue;
    const s = by.get(r.from) ?? { id: r.from, count: 0, total: 0, n: 0 };
    by.set(r.from, { id: r.from, count: s.count + (r.gift?.count ?? 1), total: s.total + r.amount, n: (s.n ?? 0) + 1 });
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
};
/** The demo's gifts of a period, one line per gift. */
export function demoGifts(all: Row[], q: { period: Period; day: string }, today: string): GiftsPage {
  const page = demoPage(all, { ...q, kind: 'gift' }, today);
  const by = new Map<string, Row[]>();
  for (const r of page.rows.map(toRow)) by.set(r.gift?.name ?? r.title, [...(by.get(r.gift?.name ?? r.title) ?? []), r]);
  const gifts = [...by.entries()].map(([title, rows]) => {
    const senders = sendersOf(rows);
    const count = rows.reduce((t, r) => t + (r.gift?.count ?? 1), 0);
    return { kind: 'gift', title, gift: { id: null, name: title, ...rows[0].gift, count }, total: rows.reduce((t, r) => t + r.amount, 0), n: rows.length, last: new Date(rows[0].at).toISOString(), senderCount: senders.length, senders: senders.slice(0, 3) };
  });
  return { period: page.period, start: page.start, end: page.end, today, kinds: DEMO_KINDS.slice(0, 1), gifts: gifts.sort((a, b) => b.total - a.total), people: [] };
}
type DemoEarning = { amount: number; source: string; fromId?: string; time: string; day?: string; gift?: { id: string; name: string; emoji: string; count: number } };
type DemoSpend = { ref: string; currency: string; amount: number; reason: string; time: string; day?: string };
/** The demo's earnings and diamond spends as rows. `name`: what an earning's source is called. */
export function demoRows(earnings: DemoEarning[], ledger: DemoSpend[], today: string, name: (source: string) => string): Row[] {
  const row = (id: number, r: { kind: string; title: string; amount: number; at: number; from?: string; code?: string; gift?: RowGift }): Row => ({ balance: null, minute: null, place: null, ...r, id, from: r.from ?? null, code: r.code ?? null, gift: r.gift ?? null, day: dayOf(r.at), clock: clockOf(r.at) });
  const got = earnings.map((e, i) => {
    const at = demoAt(e.day, e.time, today);
    const kind = e.source === 'Hediye' ? 'gift' : e.source === 'Arama' ? 'call' : 'bonus';
    return row(2 * i, { kind, title: e.gift?.name ?? name(e.source), amount: e.amount, at, from: e.fromId, ...(kind === 'gift' && { gift: e.gift ?? { id: null, name: name(e.source), count: 1 } }) });
  });
  const spent = ledger.filter((l) => l.currency === 'diamond' && l.amount < 0).map((l, i) => row(2 * i + 1, { kind: 'other_out', title: l.reason, amount: l.amount, at: demoAt(l.day, l.time, today), code: l.ref }));
  return [...got, ...spent];
}
/** A demo record's day ("2026-11-2") and time ("14:05") as a moment in Türkiye; a record without a day is today's. */
export function demoAt(day: string | undefined, time: string, today: string): number {
  const [y, m, d] = (day ?? today).split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1, h || 0, min || 0) - TR;
}
