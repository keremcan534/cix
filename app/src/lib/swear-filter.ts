// Swear filter (owners, 20 Dec 2026): a text people write for others (a DM, a room's chat and name, a profile, Anlar,
// a family's or agency's chat) is refused when it swears. Only that text is refused: no strike, no automatic mute.
//
// The text is read the way people dodge a word list: NFKC, Turkish lowercase, ş ç ğ ö ü folded to s c g o u,
// leetspeak inside words ('s1kt1r'), letters spaced or dotted apart ('s i k', 'a.m.k') joined, and any letter typed
// many times ('siiiik') read once.
//
// How an entry is written: folded (s c g o u for ş ç ğ ö ü); 'ı' matches ı or i, 'i' only i, so 'sıkıntı', 'sıkıcı' and
// 'sıkıştım' stay fine while 'sik' does not; '*' at the end is a root, any suffix; '=' at the start is the word with
// its own Turkish letters ('=piç' but not the English 'pic', '=göt' but not 'got'). Everyday words that look like one of
// these are in FINE, or the entry is written narrower: people write Turkish without its letters ('cok sikildim',
// 'canimi sikti', 'sikistim' are sıkıldım, sıktı, sıkıştım), and Amina is a name.
//
// The same filter as the server's (server/api/swear-filter.mjs), here too because a room's chat goes phone to phone and
// the server never sees it. tests/swear-filter.test.ts pins the two together: change one side, change the other.
//
// Pure module (no React Native imports), so it is unit tested.
//
//   checkSwear(text) → true when the text is fine, false when it swears

export const SWEAR_MESSAGE = 'Küfür ve hakaret içeren yazı paylaşılamaz.';

export const SWEARS = [
  // am
  'amk', 'amq', 'aq', 'mk', 'mq', '=amına*', '=amını*', '=amım', '=amı', 'amınak*', 'amınas*', 'amınog*', 'amınfer*',
  'amcık*', 'amcıg*', 'amcuk*', 'amck*', 'amsalak*', 'mınako*', 'mınıako*', 'amnako*', 'amnskm', 'amınskm',
  // sik
  'sik', 'siktir*', 'sikdir*', 'siktr*', 'sktr*', 'skdir*', 'hasiktir*', 'hassiktir*', 'hsktr*', 'hassittir*', 'sittir*',
  'sike*', 'sikiyim', 'sikiym', 'sikim', 'sikimi', 'sikimin', 'sikime', 'sikimde', 'sikimden', 'sikimle', 'sikimson*', 'sikimtrak*', 'sikik*',
  'sikis', 'sikisek', 'sikiselim', 'sikicem', 'sikicez', 'sikiiim', 'sikine', 'sikini', 'sikinde', 'sikko*', 'sikler*', 'siklemi*', 'siklemem*', 'siklemez*',
  'siktigim*', 'siksin*', 'sikte', 'sikten', 'siktiler', 'sikme*', 'sikse*', 'skerim', 'skeyim', 'skicem', 'sktgm*', 'sktim', 'ananısik*', 'ananskm', 'ananısk*', 'anasınısik*',
  // yarak, göt, taşak
  'yarak*', 'yarag*', 'yarram*', 'yarra', 'yarrac*', 'yrrak*', 'yrak', 'dalyarak*', '=göt', '=götü', '=götüm', '=götüme', '=götümü', '=götün', '=götüne', '=götünü', '=götünde', '=göte', '=götten',
  '=götler*', '=götlek*', '=götoş*', 'gotveren*', 'gtveren*', 'gotlek*', 'gotunu', 'gotune', 'gotun', 'gotunde*', 'gotos', 'tasak*', 'tasaga*', 'tasagı*', 'daltasak*',
  // insults
  'orospu*', 'orspu*', 'oruspu*', 'orosbu*', 'oropsu*', 'orosp*', 'orostop*', 'huur*', '=oç', '=piç*', 'pezevenk*', 'pezeveng*', 'pezo', 'kahpe*', 'kancık*', 'gavat*', 'gavad*', 'kavat*', 'godos*',
  'ibne*', 'ıbne*', 'ipne*', 'pust', 'pustlar', 'pustun', 'yavsak*', 'serefsiz*', 'kaltak*', 'kaltag*', 'surtuk*', 'sıllık*', 'kevase*', 'fahise*', 'sokuyum', 'kodugumun*', 'avradını*', 'gerizekalı*',
  // Azerbaijani
  'qehbe*', 'qəhbə*', 'gehbe*', 'qancıq*', 'gijdıllaq*', 'gicdıllaq*', 'sikdim', 'sikerem*',
  // English
  'fuck*', 'fck', 'motherfuck*', 'shit', 'bullshit', 'bitch*', 'asshole*', 'bastard*', 'pussy', 'dick', 'cunt*', 'whore*',
];

/** Everyday words an entry above would take. */
export const FINE = ['sikke*', 'siklet*', '=şike*', 'kavata*', '=taşağıl*'];

/** Phrases, on the folded words joined by one space, ı read as i. */
export const SWEAR_PHRASES = [
  'amin[aie]? (?:koy|kod|kom|soka|siki|sici|yala|g[oi]r)\\w*',
  'amin og(?:lu|lan)\\w*',
  'mina ko\\w*',
  'amna ko\\w*',
  'ana[ns]ini? (?:am|sik|s2k|bac|avrad|got)\\w*',
  'anani[nz]in am\\w*',
  'bacini sik\\w*',
  'ag[iz]+[iy]?na sic\\w*',
  'got (?:ver|herif|oglan|deli)\\w*',
  'it ogl[ui] it',
  'or?rospu cocu\\w*',
  'veled ?i ?zina',
  'geri zekali\\w*',
];

// 'am' alone is a swear in Turkish, but an English or German word and the hour's 'am' too.
const AM_FINE = new Set('i ı im you he she we they it is are the a an and to of in on at not my me this that what who where how here so ich du er sie wir der die das den dem ist bin und zum mit montag dienstag mittwoch donnerstag freitag samstag sonntag abend morgen besten ende anfang'.split(' '));

const FOLD: Record<string, string> = { ş: 's', ç: 'c', ğ: 'g', ö: 'o', ü: 'u', â: 'a', î: 'i', û: 'u' };
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const HIDDEN = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF]/g;

/** A word with its own Turkish letters kept → folded, other accents dropped. */
const fold = (w: string) => w.replace(/[şçğöüâîû]/g, (c) => FOLD[c]).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Lowercase words with their Turkish letters: spaced or dotted letters joined, leetspeak read inside words. */
export function swearWords(text: unknown): string[] {
  // İ and I by hand: not every phone's engine lowers them the Turkish way.
  const s = String(text ?? '').normalize('NFKC').replace(HIDDEN, '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  const raw: string[] = [];
  for (const m of s.matchAll(/[\p{L}\p{M}\p{N}@$!]+/gu)) {
    let t = m[0];
    // Leetspeak only in a word that has letters: digits touching a letter ('s1k', '4mk'), @ $ ! between two ('s!k').
    if (/\p{L}/u.test(t)) {
      t = t.replace(/([\p{L}\p{N}])([@$!])(?=[\p{L}\p{N}])/gu, (_, a: string, c: string) => a + LEET[c]);
      t = t.replace(/[013457]+/g, (x: string, at: number, w: string) => (/\p{L}/u.test(w[at - 1] ?? '') || /\p{L}/u.test(w[at + x.length] ?? '') ? [...x].map((c) => LEET[c]).join('') : x));
    }
    t = t.replace(/[@$!]/g, '');
    if (t) raw.push(t);
  }
  // 's i k t i r', 'a.m.k': three or more one-letter words in a row are one word. 'o ç' and 'a q' are two.
  const out: string[] = [];
  for (let i = 0; i < raw.length; ) {
    let j = i;
    while (j < raw.length && /^\p{L}$/u.test(raw[j])) j++;
    if (j - i >= 3 || (j - i === 2 && /^(?:oç|aq)$/.test(raw[i] + raw[i + 1]))) {
      out.push(raw.slice(i, j).join(''));
      i = j;
    } else {
      out.push(raw[i]);
      i++;
    }
  }
  return out;
}

const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 'sik' → s+i+k+ (any letter typed many times); ı → [ıi]+, only ı in an '=' entry. */
function source(entry: string) {
  const own = entry.startsWith('=');
  const root = entry.endsWith('*');
  const w = entry.slice(own ? 1 : 0, root ? -1 : undefined);
  return [...w].map((c) => (c === 'ı' && !own ? '[ıi]+' : `${esc(c)}+`)).join('') + (root ? '.*' : '');
}
/** One expression for the entries read folded, one for those read with their own letters. */
function compile(list: readonly string[]) {
  const of = (own: boolean) => list.filter((e) => e.startsWith('=') === own).map(source);
  const re = (xs: string[]) => new RegExp(xs.length ? `^(?:${xs.join('|')})$` : '(?!)', 'u');
  return { folded: re(of(false)), own: re(of(true)) };
}
const hits = (c: ReturnType<typeof compile>, word: string, folded: string) => c.folded.test(folded) || c.own.test(word);

const BAD = compile(SWEARS);
const OKAY = compile(FINE);
const PHRASES = new RegExp(`(?:^| )(?:${SWEAR_PHRASES.join('|')})(?= |$)`);

/** Whether `text` is free of swearing. */
export function checkSwear(text: unknown): boolean {
  const words = swearWords(text);
  if (!words.length) return true;
  const folded = words.map(fold);
  for (let i = 0; i < words.length; i++) {
    if (hits(BAD, words[i], folded[i]) && !hits(OKAY, words[i], folded[i])) return false;
    if (/^a+m+$/.test(folded[i]) && !amFine(folded, i)) return false;
  }
  return !PHRASES.test(folded.join(' ').replace(/ı/g, 'i'));
}

/** 'I am', '9 am', 'am Samstag', and 'tam' or 'akşam' typed with a space in it. */
const amFine = (words: string[], i: number) => /\d$/.test(words[i - 1] ?? '') || /^(?:t|aks|ax|tam|ad|sag)$/.test(words[i - 1] ?? '') || words.some((w, j) => j !== i && AM_FINE.has(w));
