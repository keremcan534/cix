// İlişki (server/api/relationships.mjs, docs/ILISKI_SISTEMI_PLAN.md) as the app reads it: every answer parsed
// defensively (a missing or odd field falls back, never throws), and the words the screens say. Pure, so the unit
// tests run it under Node; lib/live/relationships talks to the server.

export type RelPerson = { id: string; name: string; avatarUrl: string | null };
/** İlişki ayarları (spec §27): each partner's own; in public the stricter of the two wins (`shared`). */
export type RelPrefs = {
  showProfile: boolean;
  showRanking: boolean;
  showLevel: boolean;
  showDays: boolean;
  shareMemories: boolean;
  micEffect: boolean;
  entryEffect: boolean;
  notify: boolean;
};
export const PREF_DEFAULTS: RelPrefs = { showProfile: true, showRanking: true, showLevel: true, showDays: true, shareMemories: false, micEffect: true, entryEffect: true, notify: true };
/** The settings screen's rows: key, title, the line under it. */
export const PREF_ROWS: readonly (readonly [keyof RelPrefs, string, string | null])[] = [
  ['showProfile', 'Profilde ilişkimi göster', 'Kapatırsan kart ikinizin profilinden de kalkar'],
  ['showRanking', 'Sıralamada görün', 'İkinizin de açık olması gerekir'],
  ['showLevel', 'Kalp seviyemi göster', null],
  ['showDays', 'Gün sayısını göster', null],
  ['shareMemories', 'Ortak anıları paylaş', 'Anılar varsayılan olarak yalnız ikinize açık'],
  ['micEffect', 'Mikrofon bağlantı efektini göster', 'Kapalıysa odada ikinizin arasında çizilmez'],
  ['entryEffect', 'Çift giriş animasyonunu oynat', null],
  ['notify', 'İlişki bildirimleri', null],
];
export type ProposalGift = { id: string; name: string; price: number; emoji: string | null; icon: string | null };
/** A Kalp Seviyesi step (Canlı ayarlar rel_levels, rel_level_titles). */
export type HeartStep = { level: number; title: string; xp: number };
/** A heart staff designed in the panel (Bağ işaretleri › Kalp Seviyesi): its still and moving pictures. */
export type HeartLook = { art: string | null; motion: string | null; size: number };
export type RelRules = {
  answerHours: number;
  refuseCooldownDays: number;
  minAge: number;
  minAccountDays: number;
  noteMax: number;
  free: boolean;
  freeName: string;
  proposalGifts: ProposalGift[];
  levels: HeartStep[];
  looks: Record<number, HeartLook>;
};
/** The spec's ten levels (relationship-rules.mjs REL_LEVELS, REL_TITLES): until the server says otherwise. */
export const HEART_STEPS: HeartStep[] = [
  [0, 'İlk Kıvılcım'],
  [500, 'Yakınlaşma'],
  [1500, 'Gönül Bağı'],
  [5000, 'Uyum'],
  [15000, 'Derin Bağ'],
  [45000, 'Kristal Kalp'],
  [60000, 'Altın Kalp'],
  [90000, 'Elmas Kalp'],
  [135000, 'Sonsuz Bağ'],
  [200000, 'Efsanevi Aşk'],
].map(([xp, title], i) => ({ level: i + 1, title: title as string, xp: xp as number }));
export const RULES_DEFAULT: RelRules = { answerHours: 24, refuseCooldownDays: 3, minAge: 18, minAccountDays: 3, noteMax: 120, free: true, freeName: 'İlk Bağ', proposalGifts: [], levels: HEART_STEPS, looks: {} };

/** The heart (relationship-rules.mjs heartView): level, title, İDP, this level's floor, the next level, progress %. */
export type Heart = { level: number; title: string; xp: number; floor: number; next: { level: number; title: string; xp: number } | null; progress: number; max: boolean };
/** A right of a Kalp Seviyesi (REL_*): `ready` false is coming, never shown as done. */
export type RelPrivilege = { key: string; label: string; level: number; ready: boolean };
/** A source of today: its points and cap; `goal` the day's goal, `loss` what missing it loses tonight (0: nothing), `losing` not reached yet. */
export type XpSource = { key: string; label: string; xp: number; cap: number; goal: number; loss: number; losing: boolean };
/** İlişki Merkezi's "?": the rules as the server has them now (relationship.mjs relHelp). */
export type RelHelp = { title: string; sections: { title: string; lines: string[] }[] };
export type RelToday = {
  xp: number;
  cap: number;
  sources: XpSource[];
  visit: { me: boolean; partner: boolean };
  messages: { me: number; partner: number; need: number };
  roomMinutes: number;
  voiceMinutes: number;
  callMinutes: number;
  unitMinutes: number;
  /** Tonight's losses if nothing more is done today (an older server: 0). */
  atRisk: number;
  help: RelHelp | null;
};
export type XpEvent = { id: number; source: string; label: string; xp: number; coins: number | null; day: string | null; at: string | null };
export type Celebrate = { from: number; to: number; title: string; opened: RelPrivilege[] };
export type MyRelationship = {
  id: number;
  since: string | null;
  days: number;
  partner: RelPerson;
  proposedByMe: boolean;
  proposalGift: { id: string; name: string };
  note: string | null;
  score: number;
  shared: RelPrefs;
  /** Faz 2 (an older server sends none: Lv1 at 0). */
  heart: Heart;
  privileges: RelPrivilege[];
  nextPrivileges: RelPrivilege[];
  celebrate: Celebrate | null;
  today: RelToday | null;
  recent: XpEvent[];
  /** Faz 3: this week's place (null: an older server), and the award on show. */
  weekRank: RankMine | null;
  award: RelAward | null;
  /** Faz 4: the shared tasks, the anniversaries, the couple's cover and motto (null: an older server). */
  tasks: RelTasks | null;
  anniversary: Anniversaries | null;
  profile: RelProfile | null;
  /** Faz 5: Bizim Hikâyemiz's chapters (null: an older server). */
  story: RelStory | null;
};
export type Proposal = { id: number; from: RelPerson; to: RelPerson; gift: { id: string; name: string }; price: number; note: string | null; expiresAt: string | null };
/** Someone's relationship as a profile shows it; `mine`: the viewer is one of the two. */
/** `perks`: the card's level rights (REL_CARD: the special card, REL_LINK_MOTION: the moving link; Lv3, Faz 2). */
export type SeenRelationship = { id: number; a: RelPerson; b: RelPerson; since: string | null; days: number | null; showLevel: boolean; mine: boolean; heart: Heart | null; perks: string[]; award: RelAward | null; cover: string | null; motto: string | null; memories: boolean };
export type EndPreview = { id: number; partner: RelPerson; days: number; cooldownDays: number; ends: string[]; keeps: string[] };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null);
const whole = (v: unknown, d = 0) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : d);
const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

export function parsePerson(v: unknown): RelPerson | null {
  const o = obj(v);
  if (!o || typeof o.id !== 'string' || !o.id) return null;
  return { id: o.id, name: str(o.name, 'Kullanıcı'), avatarUrl: strOrNull(o.avatarUrl) };
}
export function parsePrefs(v: unknown, d: RelPrefs = PREF_DEFAULTS): RelPrefs {
  const o = obj(v) ?? {};
  return Object.fromEntries(Object.entries(d).map(([k, x]) => [k, flag(o[k], x)])) as RelPrefs;
}
/** The level steps from the server, kept only when sound (from 0, each higher): else the spec's. */
export function parseSteps(v: unknown): HeartStep[] {
  if (!Array.isArray(v) || v.length < 2 || v.length > 20) return HEART_STEPS;
  const out = v.map((x, i) => {
    const o = obj(x);
    return { level: i + 1, title: str(o?.title, `Lv.${i + 1}`) || `Lv.${i + 1}`, xp: typeof o?.xp === 'number' && Number.isSafeInteger(o.xp) && o.xp >= 0 ? o.xp : -1 };
  });
  return out[0].xp === 0 && out.every((s, i) => i === 0 || s.xp > out[i - 1].xp) ? out : HEART_STEPS;
}
/** Designed hearts by level: a still and/or moving picture's address, and the size (1–3). */
export function parseLooks(v: unknown): Record<number, HeartLook> {
  const out: Record<number, HeartLook> = {};
  for (const [k, x] of Object.entries(obj(v) ?? {})) {
    const lv = Number(k);
    const o = obj(x);
    if (!o || !Number.isInteger(lv) || lv < 1 || lv > 20) continue;
    const url = (y: unknown) => {
      const u = obj(y);
      return u && typeof u.url === 'string' && /^(https?:\/\/|\/)/.test(u.url) ? `${u.url}${typeof u.v === 'string' ? `${u.url.includes('?') ? '&' : '?'}v=${u.v}` : ''}` : null;
    };
    const art = url(o.art);
    const motion = url(o.motion);
    if (!art && !motion) continue;
    const size = typeof o.size === 'number' && o.size >= 1 && o.size <= 3 ? o.size : 1;
    out[lv] = { art, motion, size };
  }
  return out;
}
/** The design a level shows: its own, else the nearest lower level's; null: the app's own heart. */
export function lookAt(looks: Record<number, HeartLook>, level: number): HeartLook | null {
  for (let lv = level; lv >= 1; lv--) if (looks[lv]) return looks[lv];
  return null;
}
/** A heart from the server, or the one `xp` makes with `steps` (an older server, a missing field). */
export function parseHeart(v: unknown, steps: HeartStep[] = HEART_STEPS): Heart | null {
  const o = obj(v);
  if (!o || typeof o.level !== 'number' || !Number.isInteger(o.level) || o.level < 1) return null;
  const next = obj(o.next);
  return {
    level: o.level,
    title: str(o.title, steps[o.level - 1]?.title ?? `Lv.${o.level}`),
    xp: whole(o.xp),
    floor: whole(o.floor),
    next: next && typeof next.level === 'number' && typeof next.xp === 'number' ? { level: next.level, title: str(next.title, `Lv.${next.level}`), xp: next.xp } : null,
    progress: Math.max(0, Math.min(100, whole(o.progress))),
    max: o.max === true,
  };
}
/** The heart `xp` makes (the demo, a fallback). */
export function heartOf(xp: number, steps: HeartStep[] = HEART_STEPS): Heart {
  const x = Math.max(0, Math.floor(xp));
  let i = 0;
  while (i + 1 < steps.length && x >= steps[i + 1].xp) i++;
  const next = steps[i + 1] ?? null;
  return { level: i + 1, title: steps[i].title, xp: x, floor: steps[i].xp, next, progress: next ? Math.floor(((x - steps[i].xp) * 100) / (next.xp - steps[i].xp)) : 100, max: !next };
}
export const parsePrivileges = (v: unknown): RelPrivilege[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => obj(x))
    .filter((o): o is Obj => !!o && typeof o.key === 'string' && typeof o.label === 'string' && typeof o.level === 'number')
    .map((o) => ({ key: o.key as string, label: o.label as string, level: o.level as number, ready: o.ready === true }));
function parseToday(v: unknown): RelToday | null {
  const o = obj(v);
  if (!o) return null;
  const visit = obj(o.visit) ?? {};
  const messages = obj(o.messages) ?? {};
  return {
    xp: whole(o.xp),
    cap: whole(o.cap),
    sources: (Array.isArray(o.sources) ? o.sources : [])
      .map((x) => obj(x))
      .filter((x): x is Obj => !!x && typeof x.key === 'string')
      .map((x) => ({ key: x.key as string, label: str(x.label, x.key as string), xp: whole(x.xp), cap: whole(x.cap), goal: whole(x.goal, whole(x.cap)), loss: whole(x.loss), losing: x.losing === true })),
    visit: { me: visit.me === true, partner: visit.partner === true },
    messages: { me: whole(messages.me), partner: whole(messages.partner), need: whole(messages.need, 3) },
    roomMinutes: whole(o.roomMinutes),
    voiceMinutes: whole(o.voiceMinutes),
    callMinutes: whole(o.callMinutes),
    unitMinutes: whole(o.unitMinutes, 10),
    atRisk: whole(o.atRisk),
    help: parseHelp(o.help),
  };
}
/** The "?" text, or null when it's missing or unreadable (the screen then shows none). */
export function parseHelp(v: unknown): RelHelp | null {
  const o = obj(v);
  if (!o || !Array.isArray(o.sections)) return null;
  const sections = o.sections
    .map((x) => obj(x))
    .filter((x): x is Obj => !!x && typeof x.title === 'string' && Array.isArray(x.lines))
    .map((x) => ({ title: x.title as string, lines: (x.lines as unknown[]).filter((l): l is string => typeof l === 'string' && l.length > 0) }))
    .filter((x) => x.lines.length > 0);
  return sections.length ? { title: str(o.title, 'İlişki puanı nasıl işler?'), sections } : null;
}
const parseEvents = (v: unknown): XpEvent[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => obj(x))
    .filter((o): o is Obj => !!o && typeof o.id === 'number' && typeof o.xp === 'number')
    .map((o) => ({ id: o.id as number, source: str(o.source), label: str(o.label, 'İDP'), xp: o.xp as number, coins: typeof o.coins === 'number' ? o.coins : null, day: strOrNull(o.day), at: strOrNull(o.at) }));
function parseCelebrate(v: unknown): Celebrate | null {
  const o = obj(v);
  if (!o || typeof o.to !== 'number' || typeof o.from !== 'number' || o.to <= o.from) return null;
  return { from: o.from, to: o.to, title: str(o.title, `Lv.${o.to}`), opened: parsePrivileges(o.opened) };
}

export function parseRules(v: unknown): RelRules {
  const o = obj(v);
  if (!o) return RULES_DEFAULT;
  const gifts = Array.isArray(o.proposalGifts) ? o.proposalGifts : [];
  return {
    levels: parseSteps(o.levels),
    looks: parseLooks(o.looks),
    answerHours: whole(o.answerHours, RULES_DEFAULT.answerHours) || RULES_DEFAULT.answerHours,
    refuseCooldownDays: whole(o.refuseCooldownDays, RULES_DEFAULT.refuseCooldownDays),
    minAge: whole(o.minAge, RULES_DEFAULT.minAge) || RULES_DEFAULT.minAge,
    minAccountDays: whole(o.minAccountDays, RULES_DEFAULT.minAccountDays),
    noteMax: whole(o.noteMax, RULES_DEFAULT.noteMax),
    free: flag(o.free, RULES_DEFAULT.free),
    freeName: str(o.freeName, RULES_DEFAULT.freeName) || RULES_DEFAULT.freeName,
    proposalGifts: gifts
      .map((g) => obj(g))
      .filter((g): g is Obj => !!g && typeof g.id === 'string' && typeof g.name === 'string' && whole(g.price, 0) > 0)
      .map((g) => ({ id: g.id as string, name: g.name as string, price: whole(g.price), emoji: strOrNull(g.emoji), icon: strOrNull(g.icon) })),
  };
}
const giftOf = (v: unknown) => {
  const o = obj(v);
  return o && typeof o.id === 'string' && typeof o.name === 'string' ? { id: o.id, name: o.name } : { id: 'bag-cift', name: 'Teklif hediyesi' };
};
export function parseMine(v: unknown): MyRelationship | null {
  const o = obj(v);
  const partner = parsePerson(o?.partner);
  if (!o || !partner || !whole(o.id)) return null;
  return {
    id: whole(o.id),
    since: strOrNull(o.since),
    days: whole(o.days, 1) || 1,
    partner,
    proposedByMe: o.proposedByMe === true,
    proposalGift: giftOf(o.proposalGift),
    note: strOrNull(o.note),
    score: whole(o.score),
    shared: parsePrefs(o.shared),
    heart: parseHeart(o.heart) ?? heartOf(0),
    privileges: parsePrivileges(o.privileges),
    nextPrivileges: parsePrivileges(o.nextPrivileges),
    celebrate: parseCelebrate(o.celebrate),
    today: parseToday(o.today),
    recent: parseEvents(o.recent),
    weekRank: parseRankMine(o.weekRank),
    award: parseAward(o.award),
    tasks: parseTasks(o.tasks),
    anniversary: parseAnniversaries(o.anniversary),
    profile: parseProfile(o.profile),
    story: parseStory(o.story),
  };
}
/** GET /api/relationships/xp: the history, and the next page's offset. */
export const parseXpPage = (v: unknown) => {
  const o = obj(v);
  return { events: parseEvents(o?.events), next: typeof o?.next === 'number' ? o.next : null };
};
/**
 * İlişki Merkezi › Tüm geçmiş: a page joined to what is shown. The server pages by offset, so points earned meanwhile
 * push rows down and a row may come again: it is shown once, in the newest-first order.
 */
export function appendXpPage(shown: readonly XpEvent[], page: readonly XpEvent[]): XpEvent[] {
  const seen = new Set(shown.map((e) => e.id));
  return [...shown, ...page.filter((e) => !seen.has(e.id) && (seen.add(e.id), true))];
}
/** A row's day in the history: "4 Aralık 2026" (the server's day, else its time in Türkiye, UTC+3), or "" without either. */
export function xpDayText(e: Pick<XpEvent, 'day' | 'at'>): string {
  const day = e.day && /^\d{4}-\d{2}-\d{2}$/.test(e.day) ? Date.parse(`${e.day}T00:00:00Z`) : NaN;
  const t = Number.isFinite(day) ? day : e.at ? Date.parse(e.at) + 3 * 3_600_000 : NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export function parseProposal(v: unknown): Proposal | null {
  const o = obj(v);
  const from = parsePerson(o?.from);
  const to = parsePerson(o?.to);
  if (!o || !from || !to || !whole(o.id)) return null;
  return { id: whole(o.id), from, to, gift: giftOf(o.gift), price: whole(o.price), note: strOrNull(o.note), expiresAt: strOrNull(o.expiresAt) };
}
export function parseSeen(v: unknown): SeenRelationship | null {
  const o = obj(v);
  const a = parsePerson(o?.a);
  const b = parsePerson(o?.b);
  if (!o || !a || !b || !whole(o.id)) return null;
  const shared = obj(o.shared) ?? {};
  const days = typeof o.days === 'number' && Number.isSafeInteger(o.days) && o.days > 0 ? o.days : null;
  return { id: whole(o.id), a, b, since: strOrNull(o.since), days, showLevel: flag(shared.showLevel, true), mine: o.mine === true, heart: parseHeart(o.heart), perks: Array.isArray(o.perks) ? o.perks.filter((k): k is string => typeof k === 'string') : [], award: parseAward(o.award), cover: coverOf(o.cover), motto: strOrNull(o.motto), memories: o.memories === true };
}
export function parsePreview(v: unknown): EndPreview | null {
  const o = obj(v);
  const partner = parsePerson(o?.partner);
  if (!o || !partner || !whole(o.id)) return null;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
  return { id: whole(o.id), partner, days: whole(o.days, 1), cooldownDays: whole(o.cooldownDays, 7), ends: list(o.ends), keeps: list(o.keeps) };
}

/** What ending ends (spec §26), in the server's order; an unknown key is left out. */
export const END_TEXTS: Record<string, string> = {
  level: 'Kalp seviyesi sona erer, deneyim yeni ilişkiye taşınmaz',
  card: 'İlişki kartı iki profilden de kalkar',
  privileges: 'Ortak ayrıcalıklar kapanır',
  days: 'Gün sayacı durur',
  effects: 'Giriş ve mikrofon efektleri kalkar',
  ranking: 'Güncel sıralama kaydınız kalkar',
};
export const KEEP_TEXTS: Record<string, string> = {
  purchases: 'satın aldığın ürünler',
  history: 'hediye, jeton ve elmas geçmişin',
  block_report: 'engelleme ve şikâyet hakkın',
};

/** "23 sa", "45 dk": what is left of a proposal's time, for its row. */
export function timeLeft(expiresAt: string | null, now = Date.now()) {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return 'süresi doldu';
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h} sa ${Math.floor((ms % 3_600_000) / 60_000)} dk` : `${Math.max(1, Math.floor(ms / 60_000))} dk`;
}

/** The proposal sheet's conditions (spec §3), with the numbers of Canlı ayarlar. */
export function proposalConditions(r: RelRules, partnerName: string, paid: boolean) {
  return [
    `İkiniz de ${r.minAge} yaşını geçmiş olmalısınız ve ikinizin de aktif ilişkisi olmamalı.`,
    `${partnerName} ${r.answerHours} saat içinde kabul eder ya da reddeder. Aynı anda tek teklifin olur.`,
    paid ? 'Ücretli hediyede jeton bekletilir; reddedilir, geri alınır ya da süresi dolarsa hesabına döner.' : 'Ücretsiz teklifte jeton harcanmaz.',
  ];
}

/** "12.480 / 25.000 İDP" or "750.000 İDP · en yüksek seviye". */
export function heartProgressText(h: Heart) {
  const f = (n: number) => n.toLocaleString('tr-TR');
  return h.next ? `${f(h.xp)} / ${f(h.next.xp)} İDP` : `${f(h.xp)} İDP · en yüksek seviye`;
}

// --- Çift Sıralaması (Faz 3; server/api/relationship-ranks.mjs) -------------------------------------------------
export type RankBoard = 'week' | 'month' | 'all' | 'rising' | 'long';
export const RANK_TABS: { key: RankBoard; label: string; how: string }[] = [
  { key: 'week', label: 'Haftalık', how: 'Bu haftanın İlişki Sıralama Puanı (100 üzerinden): aktif günler, birlikte oda, sohbet, görevler, etkinlikler ve hediye. Pazartesi 00:00 yenilenir.' },
  { key: 'month', label: 'Aylık', how: 'Bu ayın İlişki Sıralama Puanı: haftalıkla aynı hesap, ayın günlerine göre. Ayın 1’inde yenilenir.' },
  { key: 'all', label: 'Tüm Zamanlar', how: 'İlişkinin bugüne kadar kazandığı İlişki Deneyimi (İDP).' },
  { key: 'rising', label: 'Yükselen', how: 'Son 7 günde kazanılan İDP.' },
  { key: 'long', label: 'En Uzun', how: 'En uzun süredir birlikte olan çiftler.' },
];
/** The weekly score's parts, in the spec's order (§12). */
export const RANK_PARTS: { key: 'days' | 'room' | 'chat' | 'task' | 'event' | 'gift'; label: string }[] = [
  { key: 'days', label: 'Karşılıklı aktif günler' },
  { key: 'room', label: 'Birlikte sesli odada' },
  { key: 'chat', label: 'Karşılıklı sohbet günleri' },
  { key: 'task', label: 'Ortak görevler' },
  { key: 'event', label: 'İlişki etkinlikleri' },
  { key: 'gift', label: 'Hediye' },
];
export type RankParts = Partial<Record<(typeof RANK_PARTS)[number]['key'], number>>;
/** A couple on a board. `change`: places moved since today began (+ up), null: new today. */
export type RankRow = { rank: number; id: number; a: RelPerson; b: RelPerson; level: number | null; score: number; change: number | null };
export type RankMine = { id: number; rank: number | null; score: number; change: number | null; hidden: boolean; parts: RankParts | null };
/** An award on show (Haftanın Zirve Çifti…): `kind` gold | silver | bronze | tag. */
export type RelAward = { board: 'week' | 'month'; rank: number; kind: 'gold' | 'silver' | 'bronze' | 'tag'; title: string; endsAt: string | null };
export type RankPage = {
  board: RankBoard;
  period: { start: string; end: string } | null;
  rows: RankRow[];
  next: number | null;
  mine: RankMine | null;
  weights: RankParts | null;
  last: { start: string; rows: (RankRow & { title: string | null })[] } | null;
};

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const intOrNull = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
function parseParts(v: unknown): RankParts | null {
  const o = obj(v);
  if (!o) return null;
  const out: RankParts = {};
  for (const { key } of RANK_PARTS) if (typeof o[key] === 'number' && Number.isFinite(o[key] as number)) out[key] = o[key] as number;
  return out;
}
export function parseRankMine(v: unknown): RankMine | null {
  const m = obj(v);
  return m && whole(m.id) ? { id: whole(m.id), rank: intOrNull(m.rank), score: num(m.score), change: intOrNull(m.change), hidden: m.hidden === true, parts: parseParts(m.parts) } : null;
}
export function parseRankRow(v: unknown): RankRow | null {
  const o = obj(v);
  const a = parsePerson(o?.a);
  const b = parsePerson(o?.b);
  if (!o || !a || !b || !whole(o.id) || !whole(o.rank)) return null;
  const level = intOrNull(o.level);
  return { rank: whole(o.rank), id: whole(o.id), a, b, level: level && level >= 1 ? level : null, score: num(o.score), change: intOrNull(o.change) };
}
export function parseAward(v: unknown): RelAward | null {
  const o = obj(v);
  if (!o || typeof o.title !== 'string' || !o.title) return null;
  const kind = ['gold', 'silver', 'bronze', 'tag'].includes(o.kind as string) ? (o.kind as RelAward['kind']) : 'tag';
  return { board: o.board === 'month' ? 'month' : 'week', rank: whole(o.rank, 0), kind, title: o.title, endsAt: strOrNull(o.endsAt) };
}
export function parseRankPage(v: unknown, asked: RankBoard): RankPage {
  const o = obj(v) ?? {};
  const rows = (Array.isArray(o.rows) ? o.rows : []).map(parseRankRow).filter((r): r is RankRow => !!r);
  const period = obj(o.period);
  const last = obj(o.last);
  return {
    board: RANK_TABS.some((t) => t.key === o.board) ? (o.board as RankBoard) : asked,
    period: period && typeof period.start === 'string' && typeof period.end === 'string' ? { start: period.start, end: period.end } : null,
    rows,
    next: whole(o.next, -1) >= 0 ? whole(o.next) : null,
    mine: parseRankMine(o.mine),
    weights: parseParts(o.weights),
    last:
      last && typeof last.start === 'string'
        ? {
            start: last.start,
            rows: (Array.isArray(last.rows) ? last.rows : [])
              .map((x) => {
                const r = parseRankRow(x);
                return r ? { ...r, title: strOrNull(obj(x)?.title) } : null;
              })
              .filter((r): r is RankRow & { title: string | null } => !!r),
          }
        : null,
  };
}
/** "64,5 puan", "12.384 İDP" or "128 gün", as the board counts. */
export function rankScoreText(board: RankBoard, score: number) {
  if (board === 'week' || board === 'month') return `${score.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} puan`;
  if (board === 'long') return `${Math.round(score).toLocaleString('tr-TR')} gün`;
  return `${Math.round(score).toLocaleString('tr-TR')} İDP`;
}
/** "▲3", "▼1", "–" or "yeni". */
export const rankChangeText = (change: number | null) => (change === null ? 'yeni' : change > 0 ? `▲${change}` : change < 0 ? `▼${-change}` : '–');

// --- İlişki Merkezi's contents (Faz 4; server/api/relationship-life.mjs) -----------------------------------------
/** A shared task (spec §18): its target, our progress, each partner's part (null: shared only), done once. */
export type RelTask = {
  key: string;
  period: 'day' | 'week';
  title: string;
  text: string;
  target: number;
  progress: number;
  me: number | null;
  partner: number | null;
  done: boolean;
  /** false: listed as coming (its source isn't built). */
  ready: boolean;
  /** Needs Lv3's Anı defteri. */
  locked: boolean;
};
export type RelTasks = { today: string; week: string; reward: number; on: boolean; tasks: RelTask[] };
export type Anniversaries = { days: number[]; reached: number[]; next: { days: number; left: number } | null; recent: number | null };
export type RelProfile = { cover: string | null; motto: string | null; pending: { cover: string | null; motto: string | null; mine: boolean } | null };
export type Memory = { id: number; kind: 'text' | 'start' | 'level' | 'anniversary' | 'award' | 'story'; by: 'me' | 'partner' | null; body: string | null; cover: string; data: Record<string, unknown>; approved: boolean; at: string | null };
export type RingEvent = { gift: string; count: number; price: number; from: 'me' | 'partner'; at: string | null };
export type Collection = { rings: RingEvent[]; awards: RelAward[]; anniversaries: { days: number; at: string | null }[]; story: { chapter: number; title: string }[] };
/** Bizim Hikâyemiz (spec §19): five chapters opened by shared tasks. */
export type RelStory = { done: number; chapters: { chapter: number; title: string; need: number; open: boolean }[] };
export function parseStory(v: unknown): RelStory | null {
  const o = obj(v);
  if (!o || !Array.isArray(o.chapters)) return null;
  const chapters = o.chapters
    .map((x) => obj(x))
    .filter((c): c is Obj => !!c && whole(c.chapter) > 0 && typeof c.title === 'string')
    .map((c) => ({ chapter: whole(c.chapter), title: c.title as string, need: whole(c.need, 1), open: c.open === true }));
  return { done: whole(o.done), chapters };
}

/** The covers a couple can pick (server REL_COVERS), named. */
export const COVERS: { key: string; label: string }[] = [
  { key: 'gul', label: 'Gül' },
  { key: 'gece', label: 'Gece' },
  { key: 'deniz', label: 'Deniz' },
  { key: 'gunbatimi', label: 'Gün Batımı' },
  { key: 'altin', label: 'Altın' },
  { key: 'kar', label: 'Kar' },
];
const coverOf = (v: unknown) => (typeof v === 'string' && COVERS.some((c) => c.key === v) ? v : null);

export function parseTasks(v: unknown): RelTasks | null {
  const o = obj(v);
  if (!o || !Array.isArray(o.tasks)) return null;
  const tasks = o.tasks
    .map((x) => obj(x))
    .filter((t): t is Obj => !!t && typeof t.key === 'string' && typeof t.title === 'string')
    .map((t) => ({
      key: t.key as string,
      period: (t.period === 'week' ? 'week' : 'day') as RelTask['period'],
      title: t.title as string,
      text: str(t.text),
      target: Math.max(1, whole(t.target, 1)),
      progress: whole(t.progress),
      me: typeof t.me === 'number' ? whole(t.me) : null,
      partner: typeof t.partner === 'number' ? whole(t.partner) : null,
      done: t.done === true,
      ready: t.ready !== false,
      locked: t.locked === true,
    }));
  return { today: str(o.today), week: str(o.week), reward: whole(o.reward), on: o.on !== false, tasks };
}
export function parseAnniversaries(v: unknown): Anniversaries | null {
  const o = obj(v);
  if (!o) return null;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d > 0) : []);
  const next = obj(o.next);
  return {
    days: list(o.days),
    reached: list(o.reached),
    next: next && whole(next.days) ? { days: whole(next.days), left: whole(next.left) } : null,
    recent: typeof o.recent === 'number' && Number.isInteger(o.recent) && o.recent > 0 ? o.recent : null,
  };
}
export function parseProfile(v: unknown): RelProfile | null {
  const o = obj(v);
  if (!o) return null;
  const p = obj(o.pending);
  return { cover: coverOf(o.cover), motto: strOrNull(o.motto), pending: p ? { cover: coverOf(p.cover), motto: typeof p.motto === 'string' ? p.motto : null, mine: p.mine === true } : null };
}
export function parseMemory(v: unknown): Memory | null {
  const o = obj(v);
  const kinds = ['text', 'start', 'level', 'anniversary', 'award', 'story'];
  if (!o || !whole(o.id) || !kinds.includes(o.kind as string)) return null;
  return {
    id: whole(o.id),
    kind: o.kind as Memory['kind'],
    by: o.by === 'me' || o.by === 'partner' ? o.by : null,
    body: strOrNull(o.body),
    cover: coverOf(o.cover) ?? 'gul',
    data: obj(o.data) ?? {},
    approved: o.approved === true,
    at: strOrNull(o.at),
  };
}
export const parseMemoryPage = (v: unknown) => {
  const o = obj(v);
  return { memories: (Array.isArray(o?.memories) ? o.memories : []).map(parseMemory).filter((m): m is Memory => !!m), next: typeof o?.next === 'number' ? o.next : null };
};
export function parseCollection(v: unknown): Collection {
  const o = obj(v) ?? {};
  return {
    rings: (Array.isArray(o.rings) ? o.rings : [])
      .map((x) => obj(x))
      .filter((r): r is Obj => !!r && typeof r.gift === 'string')
      .map((r) => ({ gift: r.gift as string, count: Math.max(1, whole(r.count, 1)), price: whole(r.price), from: (r.from === 'me' ? 'me' : 'partner') as RingEvent['from'], at: strOrNull(r.at) })),
    awards: (Array.isArray(o.awards) ? o.awards : []).map(parseAward).filter((a): a is RelAward => !!a),
    anniversaries: (Array.isArray(o.anniversaries) ? o.anniversaries : [])
      .map((x) => obj(x))
      .filter((a): a is Obj => !!a && whole(a.days) > 0)
      .map((a) => ({ days: whole(a.days), at: strOrNull(a.at) })),
    story: (Array.isArray(o.story) ? o.story : [])
      .map((x) => obj(x))
      .filter((c): c is Obj => !!c && whole(c.chapter) > 0 && typeof c.title === 'string')
      .map((c) => ({ chapter: whole(c.chapter), title: c.title as string })),
  };
}
/** What a card says: "İlişkiniz başladı", "Kalp Seviyesi 5: Derin Bağ", "100. gününüz", "Haftanın Zirve Çifti". */
export function memoryTitle(m: Memory) {
  const d = m.data;
  if (m.kind === 'start') return 'İlişkiniz başladı';
  if (m.kind === 'level') return `Kalp Seviyesi ${typeof d.level === 'number' ? d.level : ''}${typeof d.title === 'string' ? `: ${d.title}` : ''}`;
  if (m.kind === 'anniversary') return `${typeof d.days === 'number' ? d.days : ''}. gününüz`;
  if (m.kind === 'award') return typeof d.title === 'string' ? d.title : 'Sıralama ödülü';
  if (m.kind === 'story') return `Bizim Hikâyemiz ${typeof d.chapter === 'number' ? `${d.chapter}. bölüm` : ''}${typeof d.title === 'string' ? `: ${d.title}` : ''}`;
  return m.body ?? '';
}
/** "2/3" for a task, "✓" when done. */
export const taskProgressText = (t: RelTask) => (t.done ? '✓' : `${t.progress.toLocaleString('tr-TR')}/${t.target.toLocaleString('tr-TR')}`);
