// The rules of Kazanç Detayları (diamond-ledger.mjs), without a database: the kinds a person's diamond rows are sorted into, how a
// gift's name and count are read from a row's words, and the periods.
//
// - Periods are the app's (Türkiye, UTC+3 all year): a day from 00:00, a week from Monday 00:00 (host-bonus-rules.mjs, the week
//   bonuses and payouts are counted by), a calendar month.
// - A row's kind comes from its words and its ref, never from `channel`: on a gift's row that names the coins the sender paid
//   with ("oyun" there is a gift bought with game winnings). Only a Coins Bank account's own rows are told by it.
import { addDays, weekStartOf } from './host-bonus-rules.mjs';

/**
 * Every kind, in the order the app lists them. `group`: 'in' (earned), 'out' (left, was taken back, or came back from
 * leaving) or 'other'. `always`: listed even with nothing in the period, so its filter doesn't come and go
 * ('lucky': while that switch is on).
 */
export const DIAMOND_KINDS = [
  { key: 'gift', group: 'in', label: 'Hediyeler', always: true },
  { key: 'lucky', group: 'in', label: 'Şanslı hediyeler', always: 'lucky' },
  { key: 'message', group: 'in', label: 'Mesajlar', always: true },
  { key: 'photo', group: 'in', label: 'Ücretli fotoğraf', always: true },
  { key: 'album', group: 'in', label: 'Özel albüm' },
  { key: 'call', group: 'in', label: 'Aramalar', always: true },
  { key: 'bonus', group: 'in', label: 'Bonuslar', always: true },
  { key: 'agency', group: 'in', label: 'Ajans kazançları', always: true },
  // A Coins Bank account's own: the diamonds people and agencies turned into money with it.
  { key: 'stock', group: 'in', label: 'Bozdurulan elmaslar' },
  { key: 'other', group: 'other', label: 'Diğer' },
  { key: 'withdraw', group: 'out', label: 'Para çekme' },
  { key: 'convert', group: 'out', label: 'Jetona çevirme' },
  { key: 'bank', group: 'out', label: 'Coins Bank aktarımı' },
  { key: 'taken', group: 'out', label: 'Geri alınanlar' },
  { key: 'fine', group: 'out', label: 'Cezalar' },
  { key: 'fee', group: 'out', label: 'Ajans ücretleri' },
  { key: 'other_out', group: 'out', label: 'Diğer giderler' },
];

/** A call's row says which minute it is for (one-on-one.mjs): "Sesli arama · 3. dakika". */
const CALLS = [{ title: 'Sesli arama' }, { title: 'Görüntülü arama' }, { title: 'Sesli eşleşme' }, { title: 'Görüntülü eşleşme' }];

/**
 * The kind of ledger row `l`, from the words its writer gives it (see the list in the test). LIKE, not patterns: a busy month
 * is thousands of rows and a pattern match on each is most of the time it takes.
 */
export const KIND_SQL = `CASE
    WHEN l.reason LIKE 'Hediye alındı%' OR l.reason LIKE 'Çanta hediyesi alındı%' THEN CASE WHEN l.ref LIKE 'lucky:%' THEN 'lucky' ELSE 'gift' END
    WHEN l.reason = 'Mesaj ücreti' THEN 'message'
    WHEN l.reason = 'Ücretli fotoğraf' THEN 'photo'
    WHEN l.reason LIKE 'Özel albüm açıldı%' THEN 'album'
    WHEN ${CALLS.map((c) => `l.reason LIKE '${c.title}%'`).join(' OR ')} THEN 'call'
    WHEN l.reason LIKE 'Ceza: %' OR l.reason LIKE 'Ceza iptal: %' OR l.reason = 'Ceza borcu ödendi' THEN 'fine'
    WHEN l.reason LIKE 'İade: %' OR (l.amount < 0 AND (l.reason LIKE 'Haftalık yayıncı bonusu geri alındı%' OR l.reason LIKE 'Ajans asistanı payı geri alındı%')) THEN 'taken'
    WHEN l.reason = 'Haftalık yayıncı bonusu' OR l.reason LIKE 'Yayıncı görevi: %' THEN 'bonus'
    WHEN l.reason LIKE 'Elmas bozdurma: %' OR l.reason IN ('Elmas bozdurma iade edildi', 'Ajans hak edişi reddedildi')
      OR (l.reason = 'Ajans hak edişi: alınan elmas' AND l.channel = 'bozdurma') THEN 'stock'
    WHEN l.reason = 'Ajans asistanı payı' OR l.reason LIKE 'Ajans hak edişi: %' THEN 'agency'
    WHEN l.reason LIKE 'Para çekme talebi%' THEN 'withdraw'
    WHEN l.reason = 'Jetona çevrildi' THEN 'convert'
    WHEN l.reason = 'Jeton Noktası''na bozduruldu' OR l.reason LIKE 'Elmas bozdurma iadesi%' THEN 'bank'
    WHEN l.reason IN ('Ajanstan ayrılma ücreti', 'Ajans transfer ücreti') THEN 'fee'
    WHEN l.amount < 0 THEN 'other_out'
    ELSE 'other'
  END`;

const IS_GIFT = "(l.reason LIKE 'Hediye alındı%' OR l.reason LIKE 'Çanta hediyesi alındı%')";
const PLACE = "CASE WHEN g.room IS NOT NULL THEN 'room' ELSE coalesce(g.place, 'other') END";
/**
 * Gelir kaynakları's lines (wallet.mjs GET /api/wallet/income, which adds them up from gift_events, paid_events and the assistants'
 * own ledger) as rows of the ledger, so that a line opens on the very rows it adds up. `gift`: read with the row's gift_events row
 * `g` (GIFT_EVENT). A paid photo is a paid message there; what was taken back from an assistant is part of the line.
 */
export const SOURCES = {
  ...Object.fromEntries(['room', 'chat', 'moment', 'profile', 'family', 'other'].map((key) => [key, { gift: true, sql: `${IS_GIFT} AND ${PLACE} = '${key}'` }])),
  message_fee: { sql: "l.reason IN ('Mesaj ücreti', 'Ücretli fotoğraf')" },
  voice_call: { sql: "(l.reason LIKE 'Sesli arama%' OR l.reason LIKE 'Sesli eşleşme%')" },
  video_call: { sql: "(l.reason LIKE 'Görüntülü arama%' OR l.reason LIKE 'Görüntülü eşleşme%')" },
  assistant: { sql: "l.reason LIKE 'Ajans asistanı payı%'" },
};

/** The words of a gift's row begin with one of these; a name follows, then how many, then a Şanslı gift's own mark. */
export const GIFT_STARTS = ['Hediye alındı', 'Çanta hediyesi alındı'];
/** "Hediye alındı: Gül ×25" → { name: 'Gül', count: 25 }. */
export function giftOf(reason, kind) {
  const start = GIFT_STARTS.find((x) => reason.startsWith(x)) ?? '';
  const words = reason.slice(start.length).replace(/^: /, '');
  const m = /^(.*?)(?: ×(\d{1,9}))?$/s.exec(kind === 'lucky' ? words.replace(/ \(Şanslı\)$/, '') : words);
  return { name: m[1] || 'Hediye', count: Number(m[2] ?? 1) };
}
/** The gift_events row a ledger row names, for its picture and where it was sent. */
export const GIFT_EVENT = `CASE WHEN l.detail->>'gift' ~ '^[0-9]{1,18}$' THEN (l.detail->>'gift')::bigint END`;

const TR = 3 * 3_600_000;
export const PERIODS = ['day', 'week', 'month'];
const FIRST_DAY = '2020-01-01';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** 'YYYY-MM-DD', Türkiye's day at `at`. */
export const trDay = (at = Date.now()) => new Date(+at + TR).toISOString().slice(0, 10);
const midnight = (day) => new Date(`${day}T00:00:00+03:00`);

/**
 * The period of `day` ('YYYY-MM-DD'): its first day `start`, its last day `end`, and its bounds as instants, `from` inclusive
 * and `to` exclusive. 'all': everything up to the end of `day`, from the first day the app could have (isDay).
 */
export function periodOf(period, day) {
  if (period === 'all') return { period, start: FIRST_DAY, end: day, from: midnight(FIRST_DAY), to: midnight(addDays(day, 1)) };
  let start = day;
  let next = addDays(day, 1);
  if (period === 'week') {
    start = weekStartOf(midnight(day));
    next = addDays(start, 7);
  } else if (period === 'month') {
    start = `${day.slice(0, 8)}01`;
    next = `${addDays(start, 31).slice(0, 8)}01`;
  }
  return { period, start, end: addDays(next, -1), from: midnight(start), to: midnight(next) };
}

/** Whether `day` is a real day written YYYY-MM-DD, of the years the app has had. */
export const isDay = (day) => DAY.test(day) && day >= FIRST_DAY && !Number.isNaN(+midnight(day)) && addDays(day, 0) === day;

// Where the ledger's own words are of an older name of the place, or name the payer (who is shown beside them).
const RENAMED = [
  [/^Jeton Noktası'na bozduruldu$/, "Coins Bank'a aktarıldı"],
  [/^Özel albüm açıldı.*$/s, 'Özel albüm açıldı'],
];
/** What a row that is no gift is called: { title, minute? }. */
export function wordsOf(kind, reason) {
  const call = kind === 'call' && CALLS.find((c) => reason.startsWith(c.title));
  if (call) return { title: call.title, minute: Number(/ · (\d{1,6})\. dakika$/.exec(reason)?.[1] ?? 0) || null };
  return { title: RENAMED.reduce((t, [re, to]) => t.replace(re, to), reason) };
}
