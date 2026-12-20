// The phone's language (docs/DIL.md). The server writes every sentence in Turkish; a phone that names another language
// ('X-App-Lang: en' or 'az') gets refusals, notices and labels in that language on the way out, and its pushes too
// (push_tokens.lang). An app that names none (every app before 1.2.8, the panel, the website) gets the Turkish words
// exactly as before. Rows in the database stay in Turkish: the same notice is read in each reader's language.
//
// A sentence is found whole, or by its pattern: "{0} seni takip etmeye başladı" in i18n/en.json, with the parts in the
// holes kept (a part that is itself one of our words is translated too). What is found nowhere goes out in Turkish.
// Only fields the server writes are read (FIELD, and the routes in ROUTES): never a message, a bio or a room's name.
import { readFileSync } from 'node:fs';

const read = (lang) => JSON.parse(readFileSync(new URL(`./i18n/${lang}.json`, import.meta.url), 'utf8'));
const LANGS = new Set(['en', 'az']);

/** The language a request asks for: 'en' or 'az', else 'tr'. */
export const langOf = (req) => {
  const v = String(req.headers['x-app-lang'] ?? '').toLowerCase();
  return LANGS.has(v) ? v : 'tr';
};
export const cleanLang = (v) => (LANGS.has(v) ? v : 'tr');

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const MONTHS_IN = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  az: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'],
};
const DATE = new RegExp(`(\\d{1,2}) (${MONTHS.join('|')})(?![\\p{L}])`, 'gu');

const HOLE = /\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A pattern this short ("{0} ({1})") would fit anything. */
const MIN_LETTERS = 4;

function load(lang) {
  const words = new Map(Object.entries(read(lang)));
  const patterns = [];
  for (const [key, text] of words) {
    if (!/\{\d+\}/.test(key)) continue;
    const bare = key.replace(/\{\d+\}/g, '');
    if ((bare.match(/\p{L}/gu) ?? []).length < MIN_LETTERS) continue;
    const order = [];
    const re = key
      .split(/(\{\d+\})/)
      .map((p) => {
        const h = /^\{(\d+)\}$/.exec(p);
        if (!h) return escape(p);
        order.push(Number(h[1]));
        return '([^\\n]*?)';
      })
      .join('');
    patterns.push({ re: new RegExp(`^${re}$`, 'u'), order, text, bare, size: bare.length, start: key.slice(0, key.indexOf('{')) });
  }
  // The most particular sentence first.
  patterns.sort((a, b) => b.size - a.size);
  return { words, patterns, seen: new Map() };
}
const loaded = {};
const book = (lang) => (loaded[lang] ??= load(lang));
const KEEP = 4000;

/** What staff wrote in the panel and its translations (auto-words.mjs): the Turkish text → { en, az }. */
let ownWords = new Map();
export function setOwnWords(map) {
  ownWords = map;
  for (const b of Object.values(loaded)) b.seen.clear();
}
/** Whether `text` has its words already, whole. */
export const known = (text) => ownWords.has(text) || book('en').words.has(text);
/** A sentence that names a gift or an item: only there is a part read as one, since a person may be called "Zeus". */
const NAMES_ITEM = /hediye|mağaza|çerçeve|giriş|çanta/i;

/** One sentence (or several lines) of the server in `lang`; the Turkish text itself when the dictionary lacks it. */
export function say(text, lang) {
  if (typeof text !== 'string' || !text || !LANGS.has(lang)) return text;
  const b = book(lang);
  const had = b.seen.get(text);
  if (had !== undefined) return had;
  const out = find(text, lang, b, 0) ?? (text.includes('\n') ? text.split('\n').map((l) => find(l, lang, b, 0) ?? l).join('\n') : text);
  if (b.seen.size >= KEEP) b.seen.clear();
  b.seen.set(text, out);
  return out;
}

function find(text, lang, b, depth, items = true) {
  const key = text.trim();
  if (!key) return null;
  const mine = items ? ownWords.get(key)?.[lang] : undefined;
  if (mine) return text.replace(key, () => mine);
  const whole = b.words.get(key);
  if (whole !== undefined) return text.replace(key, () => whole);
  if (key.length > 1000) return null;
  for (const p of b.patterns) {
    if (p.start && !key.startsWith(p.start)) continue;
    const m = p.re.exec(key);
    if (!m) continue;
    const args = [];
    p.order.forEach((n, i) => (args[n] = part(m[i + 1], lang, b, depth, NAMES_ITEM.test(p.bare))));
    return p.text.replace(HOLE, (h, n, one, many) => (args[n] === undefined ? h : one === undefined ? args[n] : args[n] === '1' ? one : many));
  }
  return null;
}

/** What stood in a hole: one of our own words, a date or a number is written as the language does; a name stays. */
function part(s, lang, b, depth, items) {
  const own = depth < 2 ? find(s, lang, b, depth + 1, items) : null;
  let out = own ?? s;
  out = out.replace(DATE, (_, d, m) => `${d} ${MONTHS_IN[lang][MONTHS.indexOf(m)]}`);
  // 1.234,5 → 1,234.5
  if (lang === 'en') out = out.replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+(?:,\d+)?(?![\d.,]*\d)|(?<![\d.,])\d+,\d+(?![\d.,]*\d)/g, (n) => n.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.')));
  return out;
}

/** The routes whose answers hold the server's own words besides a refusal, and the fields they are in. */
const ROUTES = /^\/api\/(team|room-banners|intro|ranks|levels|wallet|ledger|relationships|bonds|guards|verify|withdraw|payoneer|support|sanctions|appeals|vip|noble|bag|backpack|events|families|family|agency|agencies|rooms\/(modlog|level|rank|xp|decor|rocket)|privacy|profile-marks|tasks|economy|streamer|host-bonus|referrals|me|notify-prefs|calls?)(\/|$)/;
/** The lists in GET /api/catalog whose names staff give. */
const NAMED = ['gifts', 'shop', 'roomBgs', 'marks', 'emoji', 'relationship'];
const catalogIn = (data, lang) => {
  const out = { ...data };
  for (const k of NAMED) if (data[k]) out[k] = JSON.parse(JSON.stringify(data[k], (key, v) => (key === 'name' && typeof v === 'string' ? say(v, lang) : v)));
  return JSON.stringify(out);
};
const FIELD = new Set(['title', 'body', 'label', 'cta', 'countdownLabel', 'description', 'subtitle', 'note', 'why', 'what', 'origin', 'kindName', 'reasonTitle', 'publicText', 'detail', 'lock', 'hint', 'unit']);

/**
 * The answer as JSON in the phone's language. Nothing in `data` is changed (answers are cached and shared). A refusal
 * also keeps its Turkish words in `errorTr`, for an app that looks into them.
 */
export function answer(data, lang, path) {
  if (lang === 'tr' || !data || typeof data !== 'object') return JSON.stringify(data);
  if (typeof data.error === 'string') return JSON.stringify({ ...data, error: say(data.error, lang), errorTr: data.error });
  if (path === '/api/catalog') return catalogIn(data, lang);
  if (!ROUTES.test(path)) return JSON.stringify(data);
  return JSON.stringify(data, function (key, value) {
    // A wallet row's reason is read by the apps ("Hediye alındı: Gül ×5"), so it stays and its words go beside it.
    if (value && typeof value === 'object' && typeof value.reason === 'string' && 'ref' in value && 'balance' in value) return { ...value, reasonShown: say(value.reason, lang) };
    if (typeof value !== 'string') return value;
    // A name is the server's own only beside a code (a rank, a right, a level), not a person's or a room's.
    if (FIELD.has(key) || (key === 'name' && (typeof this.key === 'string' || typeof this.code === 'string'))) return say(value, lang);
    return value;
  });
}

/** A push's words for phones in `lang`. A person's own message goes out as they wrote it. */
export function pushIn({ title, body, data, ...rest }, lang) {
  const own = data?.type === 'message' && !/^\p{Extended_Pictographic}/u.test(String(body ?? ''));
  return { ...rest, data, title: say(title, lang), body: own ? body : say(body, lang) };
}
