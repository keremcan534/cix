// Profil izleri (docs/PROFIL_IZLERI.md, server/api/profile-marks.mjs), Muzip hediyeler: 💩 Kaka Şakası leaves Kaka İzi
// on the receiver's profile photo for a while (24 hours, Canlı ayarlar) or until someone sends 💧 Temizlik Suyu, which
// costs more; 🩴 Terlik Geldi! leaves Kırık Cam the same way. The kinds are data (server/api/mark-kinds.mjs): a kind's
// name, the overlay picture staff uploaded, its minutes; this app since 1.1.0 reads them (catalog marks=2). One mark at
// a time: while one shows, a gift of another kind leaves none (a plain gift; the sheet says so before, the send's
// answer `markNote` after); the same kind again is the newest sender's and never ends sooner. Someone may limit who marks them in
// Gizlilik ("Kimler profilime iz bırakabilir": everyone, the people they follow — the default —, nobody), and the gift
// sheet says so before anyone taps; the marks they have stay. Pure: the server's answers read defensively (a malformed
// one shows no mark, never throws), the lines the room and the profile say, which picture a mark is drawn with, and
// the sheet's rule. The store and the screens are lib/mark-store and components/profile-mark;
// tests/profile-marks.test.ts.

/** What a gift does to a profile: 'leave' a mark of `kind` (for `minutes`, `hours` from a server before minutes), or 'clean' it. */
export type GiftMark = { role: 'leave' | 'clean'; kind: string; hours?: number; minutes?: number };
/** A mark on someone's photo: its kind, the gift that left it (its badge), until when (ms), on my own profile who. */
export type ProfileMark = { kind: string; gift: string; emoji: string; until: number; from?: { id: string; name: string } | null; /** The short mark (MarkNews 'brief'): only on this phone, gone in seconds. */ brief?: true };
/**
 * A gift packet's (or a send's answer's) `mark`: what that gift just did (`minutes`: how long it shows from now).
 * 'brief' (owners, 2 Jan 2027): a mark on someone who takes marks only from the people they follow, and doesn't follow its
 * sender: it shows `seconds` from when it lands, on the phones alone (the server keeps none).
 */
export type MarkNews = {
  role: 'leave' | 'clean' | 'brief';
  seconds?: number;
  kind: string;
  gift: string;
  emoji: string;
  until?: number;
  hours?: number;
  minutes?: number;
  clean?: string | null;
  /** The gift that cleans it (a server since 30 Nov 2026): its picture and name for the room's line. */
  cleanGift?: string | null;
  again?: boolean;
};
/** A kind as the server says it is now (marks=2): its name, its overlay (url + version), its own minutes. */
export type MarkKind = { name: string; stack: 'refresh' | 'replace'; minutes?: number; art?: { url: string; v: string; px?: number } };

/** The app's own two gifts' rules (server/api/profile-mark-rules.mjs APP_MARKS; tests/server-catalog.test.ts). */
export const APP_MARKS: Readonly<Record<string, GiftMark>> = Object.freeze({
  k1: Object.freeze({ role: 'leave', kind: 'kaka', hours: 24 }),
  k2: Object.freeze({ role: 'clean', kind: 'kaka' }),
});
/** How long a mark stays when nothing else says (the Canlı ayar's default). */
export const MARK_HOURS = 24;
/** The kinds this app has a picture of its own for (components/profile-mark): drawn when the server gives none. */
export const COMPILED_MARKS: ReadonlySet<string> = new Set(['kaka', 'kirik-cam']);

const KIND = /^[a-z][a-z0-9-]{0,23}$/;
const GIFT_ID = /^[A-Za-z0-9_-]{1,32}$/;
const ART_URL = /^https?:\/\/[^\s"'<>\\]{1,600}$/;
const ART_V = /^[0-9a-f]{12}$/;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const emojiOf = (x: unknown, fallback: string) => (typeof x === 'string' && x.trim() && x.length <= 16 ? x.trim() : fallback);
const hoursOf = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 168 ? x : undefined);
const minutesOf = (x: unknown, min = 5) => (typeof x === 'number' && Number.isInteger(x) && x >= min && x <= 10_080 ? x : undefined);
const secondsOf = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 600 ? x : undefined);
const timeOf = (x: unknown) => {
  const t = typeof x === 'string' ? Date.parse(x) : typeof x === 'number' ? x : NaN;
  return Number.isFinite(t) && t > 0 ? t : null;
};

/** A catalog gift's `mark` (GET /api/catalog marks=1, marks=2); null for none or anything malformed. */
export function parseGiftMark(x: unknown): GiftMark | null {
  const m = obj(x);
  if ((m.role !== 'leave' && m.role !== 'clean') || typeof m.kind !== 'string' || !KIND.test(m.kind)) return null;
  const hours = m.role === 'leave' ? hoursOf(m.hours) : undefined;
  const minutes = m.role === 'leave' ? minutesOf(m.minutes) : undefined;
  return { role: m.role, kind: m.kind, ...(hours ? { hours } : {}), ...(minutes ? { minutes } : {}) };
}

/** The catalog's kinds (marks=2 `marks.kinds`): each well-formed one; a malformed picture is left off (the app's own then). */
export function parseMarkKinds(x: unknown): Record<string, MarkKind> {
  const out: Record<string, MarkKind> = {};
  for (const [kind, raw] of Object.entries(obj(x)).slice(0, 100)) {
    const k = obj(raw);
    const name = typeof k.name === 'string' ? k.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (!KIND.test(kind) || !name) continue;
    const a = obj(k.art);
    const art = typeof a.url === 'string' && ART_URL.test(a.url) && typeof a.v === 'string' && ART_V.test(a.v) ? { url: a.url, v: a.v, ...(typeof a.px === 'number' && Number.isInteger(a.px) && a.px >= 64 && a.px <= 1024 ? { px: a.px } : {}) } : undefined;
    const minutes = minutesOf(k.minutes);
    out[kind] = { name, stack: k.stack === 'replace' ? 'replace' : 'refresh', ...(minutes ? { minutes } : {}), ...(art ? { art } : {}) };
  }
  return out;
}

/**
 * Profil izleri as the catalog says: on or off, the hours, each gift's rule, and (marks=2) the kinds. Null from a
 * server before them (no marks there).
 */
export type MarkRules = { on: boolean; hours: number; gifts: Record<string, GiftMark>; kinds: Record<string, MarkKind>; /** The short mark's seconds, from a server that has it. */ brief?: number };
/**
 * The catalog's `marks` ({ on, hours, kinds? }) with the rules on its gift list (`list`: entries with `id` and
 * `mark`), or a saved copy's (`gifts` kept on it). Null when the server said nothing (an older one: no marks there).
 * A server before kinds (marks=1 only) gives none: every mark is drawn with the app's own picture or the gift's badge.
 */
export function parseMarkRules(raw: unknown, list?: unknown): MarkRules | null {
  const m = obj(raw);
  if (typeof m.on !== 'boolean') return null;
  const hours = typeof m.hours === 'number' && Number.isInteger(m.hours) && m.hours >= 0 && m.hours <= 168 ? m.hours : MARK_HOURS;
  const gifts: Record<string, GiftMark> = {};
  const entries: [unknown, unknown][] = Array.isArray(list) ? list.map((g) => [obj(g).id, obj(g).mark]) : Object.entries(obj(m.gifts));
  for (const [id, mark] of entries) {
    const rule = typeof id === 'string' && GIFT_ID.test(id) ? parseGiftMark(mark) : null;
    if (rule && !Object.hasOwn(gifts, id as string)) gifts[id as string] = rule;
  }
  const brief = secondsOf(m.brief);
  return { on: m.on, hours, gifts, kinds: parseMarkKinds(m.kinds), ...(brief ? { brief } : {}) };
}

/** How long a mark `rule` leaves stays, in minutes: the gift's, else its kind's, else the Canlı ayar's (`rules`). */
export function markMinutes(rule: GiftMark, rules?: MarkRules | null): number {
  return rule.minutes ?? (rule.hours ? rule.hours * 60 : (rules?.kinds[rule.kind]?.minutes ?? (rules?.hours || MARK_HOURS) * 60));
}

/** The marks in a look or a profile (`marks`); [] for anything malformed. At most a few, the newest kept per kind. */
export function parseMarks(x: unknown): ProfileMark[] {
  if (!Array.isArray(x)) return [];
  const byKind = new Map<string, ProfileMark>();
  for (const raw of x.slice(0, 20)) {
    const m = obj(raw);
    const until = timeOf(m.until);
    if (typeof m.kind !== 'string' || !KIND.test(m.kind) || typeof m.gift !== 'string' || !GIFT_ID.test(m.gift) || until === null) continue;
    const f = obj(m.from);
    const from = m.from === undefined ? undefined : typeof f.id === 'string' && typeof f.name === 'string' && f.name.trim() ? { id: f.id, name: f.name.trim().slice(0, 40) } : null;
    const mark: ProfileMark = { kind: m.kind, gift: m.gift, emoji: emojiOf(m.emoji, '💩'), until, ...(from !== undefined ? { from } : {}) };
    const had = byKind.get(m.kind);
    if (!had || had.until < until) byKind.set(m.kind, mark);
  }
  return [...byKind.values()];
}

/** A gift packet's `mark` (server/api/gifts.mjs announceGift) or a send's answer's; null for none or malformed. */
export function parseMarkNews(x: unknown): MarkNews | null {
  const m = obj(x);
  if ((m.role !== 'leave' && m.role !== 'clean' && m.role !== 'brief') || typeof m.kind !== 'string' || !KIND.test(m.kind) || typeof m.gift !== 'string' || !GIFT_ID.test(m.gift)) return null;
  const base = { role: m.role, kind: m.kind, gift: m.gift, emoji: emojiOf(m.emoji, m.role === 'clean' ? '💧' : '💩') } as const;
  if (m.role === 'clean') return base;
  if (m.role === 'brief') {
    const seconds = secondsOf(m.seconds);
    return seconds ? { ...base, seconds } : null;
  }
  const until = timeOf(m.until);
  if (until === null) return null;
  const minutes = minutesOf(m.minutes, 1);
  return {
    ...base,
    until,
    hours: hoursOf(m.hours) ?? (minutes ? Math.min(168, Math.ceil(minutes / 60)) : MARK_HOURS),
    ...(minutes ? { minutes } : {}),
    clean: typeof m.clean === 'string' && m.clean.trim() && m.clean.length <= 16 ? m.clean.trim() : null,
    ...(typeof m.cleanGift === 'string' && GIFT_ID.test(m.cleanGift) ? { cleanGift: m.cleanGift } : {}),
    again: m.again === true,
  };
}

/**
 * A send's answer's `markNote` (server/api/gifts.mjs): why a gift that leaves a mark left none (their photo shows a
 * mark of another kind: it went as a plain gift). Null for none or anything malformed.
 */
export function parseMarkNote(x: unknown): string | null {
  const t = typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '';
  return t && t.length <= 300 ? t : null;
}

/** The mark showing on a photo now (the one that lasts longest), or null. */
export function activeMark(marks: readonly ProfileMark[] | undefined, now = Date.now()): ProfileMark | null {
  let best: ProfileMark | null = null;
  for (const m of marks ?? []) if (m.until > now && (!best || m.until > best.until)) best = m;
  return best;
}

/**
 * `marks` after a gift's news: a leave is its kind's mark now (the server sends one only when no other kind shows, so
 * one at a time holds; another kind left from before stays as the server keeps it), a clean takes its kind off.
 */
export function marksAfter(marks: readonly ProfileMark[], news: MarkNews): ProfileMark[] {
  const rest = marks.filter((m) => m.kind !== news.kind);
  if (news.role === 'clean' || news.until === undefined) return rest;
  return [...rest, { kind: news.kind, gift: news.gift, emoji: news.emoji, until: news.until, ...(news.role === 'brief' ? { brief: true as const } : {}) }];
}

/** "24 saat", "90 dakika" → "1 saat 30 dakika", "2 gün": a mark's time (server/api/profile-mark-rules.mjs durationText). */
export function durationText(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} dakika`;
  if (m % 1440 === 0 && m > 1440) return `${m / 1440} gün`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} saat ${m % 60} dakika` : `${h} saat`;
}
/** A news' time in minutes (an older server's packet: its hours). */
const newsMinutes = (n: MarkNews) => n.minutes ?? (n.hours ?? MARK_HOURS) * 60;

/** "24 saat" or, under an hour, "35 dakika": how long is left until `until`. */
export function leftText(until: number, now = Date.now()): string {
  const min = Math.max(1, Math.ceil((until - now) / 60_000));
  return min >= 60 ? `${Math.ceil(min / 60)} saat` : `${min} dakika`;
}

/**
 * The receiver's line (the room, a notice): "X sana 💩 attı; 24 saat kalır ya da biri 💧 gönderene kadar". The name
 * stands alone (no suffix after a name anyone chose); without a cleaning gift only the time.
 */
export const markNotice = (fromName: string, emoji: string, minutes: number, clean: string | null | undefined) =>
  `${fromName} sana ${emoji} attı; ${durationText(minutes)} kalır${clean ? ` ya da biri ${clean} gönderene kadar` : ''}`;

/**
 * How a line names a gift: by its name when it has a picture, else by its emoji. Staff may re-draw a gift in the panel
 * (Kar Topu became Büyülü Meşale, 30 Nov 2026) and its old emoji stays on the row: a line then shows the picture and the
 * name as they are now, never the old emoji.
 */
export const giftWord = (gift: { emoji: string; name?: string | null }, hasArt: boolean) => (hasArt && gift.name?.trim() ? gift.name.trim() : gift.emoji);

/**
 * How the room's line draws its gifts: `lead` the gift's picture goes before the line (no emoji there then), `gift` and
 * `clean` the words for the gift that did it and for the one that cleans (giftWord). None: the emojis, as before.
 */
export type MarkWords = { lead: boolean; gift: string; clean: string | null };

/**
 * The room's chat line for a gift's news, or null when there is nothing to say. `to` is 'me' for my own photo; names
 * stand alone (no suffix after them). `words`: the gifts' pictures and names as this phone has them (MarkWords).
 */
export function markLine(news: MarkNews, fromName: string, to: 'me' | string, toName: string, words?: MarkWords): string | null {
  const head = words?.lead ? '' : `${news.emoji} `;
  if (news.role === 'brief') {
    const gift = words?.gift ?? news.emoji;
    return to === 'me' ? `${fromName} sana ${gift} attı; iz ${news.seconds} saniye kalır` : `${head}${toName}: profilinde ${news.seconds} saniye iz kalır`;
  }
  if (news.role === 'leave') {
    const minutes = newsMinutes(news);
    const gift = words?.gift ?? news.emoji;
    const clean = words ? words.clean : news.clean;
    if (to === 'me') return markNotice(fromName, gift, minutes, clean);
    return `${head}${toName}: profilinde ${durationText(minutes)} iz kalır${clean ? ` ya da biri ${clean} gönderene kadar` : ''}`;
  }
  return to === 'me' ? `${head}${fromName} profilindeki izi temizledi` : `${head}${fromName}, ${toName} kişisinin profilindeki izi temizledi`;
}

/**
 * My own profile's line under my photo while a mark shows: who left it, how long is left and how it comes off. Never
 * a "spend more" nudge, and never a free removal (the owners' decision): it goes by itself or when someone cleans it.
 * `word`: how it names the gift that left it (giftWord: its name when it has a picture).
 */
export function ownMarkNote(mark: ProfileMark, clean: string | null, now = Date.now(), word: string = mark.emoji): string {
  if (mark.brief) return `Profilindeki ${word} izi birkaç saniye içinde gider.`;
  const who = mark.from?.name ? `${mark.from.name} bıraktı. ` : '';
  return `${who}Profilindeki ${word} izi ${leftText(mark.until, now)} sonra gider${clean ? ` ya da biri ${clean} gönderince temizlenir` : ''}.`;
}

// --- Drawing ---------------------------------------------------------------------------------------------------
/**
 * Which picture a mark of `kind` is drawn with (components/profile-mark): the overlay staff uploaded (the catalog's,
 * with its version so a new one is fetched), else the app's own picture for that kind, else none (the gift's badge
 * alone). `badge`: whether the gift's small picture goes on the photo too: always for the badge alone and for the app's
 * own Kaka İzi (as before 1.1.0), never over a drawn overlay (staff design it whole). `failed`: a picture address that
 * didn't load on this phone (the next one down is used).
 */
export type MarkLayer = { art: { uri: string } | null; compiled: string | null; badge: boolean; wash: 'water' | 'sparkle' };
export function markLayerOf(kind: string, kinds: Record<string, MarkKind> | undefined, failed?: string | null): MarkLayer {
  const a = kinds?.[kind]?.art;
  const uri = a ? `${a.url}${a.url.includes('?') ? '&' : '?'}v=${a.v}` : null;
  const wash = kind === 'kaka' ? 'water' : 'sparkle';
  if (uri && uri !== failed) return { art: { uri }, compiled: null, badge: false, wash };
  if (COMPILED_MARKS.has(kind)) return { art: null, compiled: kind, badge: kind === 'kaka', wash };
  return { art: null, compiled: null, badge: true, wash };
}

// --- The gift sheet -------------------------------------------------------------------------------------------
/** Why someone refuses my mark: 'nobody' (they let nobody), 'following' (only the people they follow, and not me). */
export type MarkRefusal = 'nobody' | 'following';
/**
 * The gift sheet's rule for a gift that leaves a mark: the picked people who refuse it from me (Gizlilik), whom it
 * can't go to. `refuses(id)`: whether that person does (their look's noMarks). Each picked person on their own: the
 * others still get it, each paid apart.
 */
export const refusingMarks = (rule: GiftMark | null, targets: readonly string[], refuses: (id: string) => boolean) => (rule?.role === 'leave' ? targets.filter(refuses) : []);

/**
 * The sheet's line when some of the picked people refuse the mark (never a "spend more" nudge). `why(id)`: their
 * reason (none known: nobody, as before 1.1.0).
 */
export function refusalLine(gift: { name: string }, refusing: readonly string[], nameOf: (id: string) => string, all: number, why: (id: string) => MarkRefusal = () => 'nobody'): string {
  const off = refusing.every((id) => why(id) === 'nobody');
  if (refusing.length === 1 && all === 1) {
    return why(refusing[0]) === 'following'
      ? `${nameOf(refusing[0])}, profiline yalnız takip ettiği kişilerin iz bırakmasına izin veriyor. ${gift.name} ona gönderilemez.`
      : `${nameOf(refusing[0])}, profiline iz bırakılmasını kapattı. ${gift.name} ona gönderilemez.`;
  }
  if (refusing.length === all) return off ? `Seçtiğin kişiler profillerine iz bırakılmasını kapattı. ${gift.name} onlara gönderilemez.` : `Seçtiğin kişiler senden iz kabul etmiyor. ${gift.name} onlara gönderilemez.`;
  return off ? `${refusing.length} kişi profiline iz bırakılmasını kapattı; ${gift.name} yalnız diğer ${all - refusing.length} kişiye gider.` : `${refusing.length} kişi senden iz kabul etmiyor; ${gift.name} yalnız diğer ${all - refusing.length} kişiye gider.`;
}

/**
 * The gift sheet's rule for a gift that leaves a mark, among the people it goes to: whose photo shows a mark of another
 * kind now (and none of its own), to whom it goes as a plain gift (the server leaves their mark as it is). `marksOf(id)`:
 * the marks on their photo as this phone has them; `now`: the server's clock.
 */
export const keepingMarks = (rule: GiftMark | null, targets: readonly string[], marksOf: (id: string) => readonly ProfileMark[], now: number) =>
  rule?.role === 'leave'
    ? targets.filter((id) => {
        const showing = marksOf(id).filter((m) => m.until > now && !m.brief);
        return showing.length > 0 && !showing.some((m) => m.kind === rule.kind);
      })
    : [];

/**
 * Among the people a gift that leaves a mark goes to: on whom it shows only the short mark (`brief(id)`: they take marks
 * only from the people they follow, and not me). One whose photo already shows a mark keeps that one: any kind (`kept`).
 */
export function briefMarks(rule: GiftMark | null, targets: readonly string[], brief: (id: string) => boolean, marksOf: (id: string) => readonly ProfileMark[], now: number): { brief: string[]; kept: string[] } {
  const short = rule?.role === 'leave' ? targets.filter(brief) : [];
  const shows = (id: string) => marksOf(id).some((m) => m.until > now && !m.brief);
  return { brief: short.filter((id) => !shows(id)), kept: short.filter(shows) };
}
/** The sheet's line for them: the gift goes, the mark goes by itself after `seconds` (never a nudge). */
export function briefLine(brief: readonly string[], seconds: number, nameOf: (id: string) => string, all: number): string {
  if (brief.length === 1 && all === 1) return `${nameOf(brief[0])} seni takip etmiyor; iz ${seconds} saniye kalır, sonra gider.`;
  if (brief.length === all) return `Seçtiğin kişiler seni takip etmiyor; iz ${seconds} saniye kalır, sonra gider.`;
  return `${brief.length} kişi seni takip etmiyor; onlarda iz ${seconds} saniye kalır, sonra gider.`;
}

/** The sheet's line when some of the people it goes to already show another mark (it still goes; never a nudge). */
export function keptLine(gift: { name: string }, kept: readonly string[], nameOf: (id: string) => string, all: number): string {
  if (kept.length === 1 && all === 1) return `${nameOf(kept[0])}, profilinde zaten bir iz var. ${gift.name} iz bırakmaz, düz hediye olarak gider.`;
  if (kept.length === all) return `Seçtiğin kişilerin profilinde zaten bir iz var. ${gift.name} iz bırakmaz, onlara düz hediye olarak gider.`;
  return `${kept.length} kişinin profilinde zaten bir iz var; ${gift.name} onlara düz hediye olarak gider, diğer ${all - kept.length} kişiye iz bırakır.`;
}

/** The line after a send whose gift went as a plain gift to people who already show a mark (the answers' markNote). */
export function keptAfterLine(gift: { name: string }, notes: readonly string[]): string | null {
  if (!notes.length) return null;
  if (notes.length === 1) return notes[0];
  return `${notes.length} kişinin profilinde zaten bir iz vardı; ${gift.name} onlara düz hediye olarak gitti.`;
}

/**
 * The İz önizleme screen's photo (app/iz-onizleme ?foto=): only a file this app's own server keeps
 * (`<API>/api/media/f/…`), never any other address; null for anything else (the screen uses my own photo then).
 */
export function previewFaceOf(foto: unknown, apiBase: string): string | null {
  if (typeof foto !== 'string' || !apiBase || foto.length > 600) return null;
  const base = apiBase.replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+$/.test(base) || !foto.startsWith(`${base}/api/media/f/`)) return null;
  const rest = foto.slice(base.length + '/api/media/f/'.length);
  return /^[A-Za-z0-9._~%/-]+(\?[A-Za-z0-9=&._~%-]*)?$/.test(rest) && !rest.split('/').includes('..') ? foto : null;
}

/**
 * A pair on the Muzip shelf: the gift that leaves a mark, how long, and the gift that cleans it (none: time alone). An
 * empty emoji: the gift has a picture, named alone (giftWord).
 */
export type MarkPair = { leave: { emoji: string; name: string }; minutes: number; clean: { emoji: string; name: string } | null };
/**
 * The Muzip shelf's note while gifts on it leave a mark: what they do, how long, what cleans them and that anyone may
 * choose who marks them. Null for none. Never a "spend more" nudge.
 */
export function shelfNoteOf(pairs: readonly MarkPair[]): string | null {
  if (!pairs.length) return null;
  const tail = ' Kimlerin iz bırakabileceğini herkes Ayarlar › Gizlilik’ten seçer.';
  const both = (g: { emoji: string; name: string }) => (g.emoji ? `${g.emoji} ${g.name}` : g.name);
  if (pairs.length === 1) {
    const [p] = pairs;
    return `${both(p.leave)} alıcının profil fotoğrafında ${durationText(p.minutes)} iz bırakır${p.clean ? `; ${both(p.clean)} izi temizler` : ''}.${tail}`;
  }
  const shown = pairs.slice(0, 3).map((p) => `${both(p.leave)} (${durationText(p.minutes)}${p.clean ? `, ${p.clean.emoji || p.clean.name} temizler` : ''})`);
  const more = pairs.length > 3 ? ` ve ${pairs.length - 3} hediye daha` : '';
  return `Bazı hediyeler alıcının profil fotoğrafında iz bırakır: ${shown.join(', ')}${more}. Aynı anda tek iz kalır.${tail}`;
}
