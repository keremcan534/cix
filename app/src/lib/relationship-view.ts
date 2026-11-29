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
  [4000, 'Uyum'],
  [10000, 'Derin Bağ'],
  [25000, 'Kristal Kalp'],
  [60000, 'Altın Kalp'],
  [150000, 'Elmas Kalp'],
  [350000, 'Sonsuz Bağ'],
  [750000, 'Efsanevi Aşk'],
].map(([xp, title], i) => ({ level: i + 1, title: title as string, xp: xp as number }));
export const RULES_DEFAULT: RelRules = { answerHours: 24, refuseCooldownDays: 3, minAge: 18, minAccountDays: 3, noteMax: 120, free: true, freeName: 'İlk Bağ', proposalGifts: [], levels: HEART_STEPS, looks: {} };

/** The heart (relationship-rules.mjs heartView): level, title, İDP, this level's floor, the next level, progress %. */
export type Heart = { level: number; title: string; xp: number; floor: number; next: { level: number; title: string; xp: number } | null; progress: number; max: boolean };
/** A right of a Kalp Seviyesi (REL_*): `ready` false is coming, never shown as done. */
export type RelPrivilege = { key: string; label: string; level: number; ready: boolean };
export type XpSource = { key: string; label: string; xp: number; cap: number };
export type RelToday = {
  xp: number;
  cap: number;
  sources: XpSource[];
  visit: { me: boolean; partner: boolean };
  messages: { me: number; partner: number; need: number };
  roomMinutes: number;
  voiceMinutes: number;
  unitMinutes: number;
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
};
export type Proposal = { id: number; from: RelPerson; to: RelPerson; gift: { id: string; name: string }; price: number; note: string | null; expiresAt: string | null };
/** Someone's relationship as a profile shows it; `mine`: the viewer is one of the two. */
/** `perks`: the card's level rights (REL_CARD: the special card, REL_LINK_MOTION: the moving link; Lv3, Faz 2). */
export type SeenRelationship = { id: number; a: RelPerson; b: RelPerson; since: string | null; days: number | null; showLevel: boolean; mine: boolean; heart: Heart | null; perks: string[] };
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
      .map((x) => ({ key: x.key as string, label: str(x.label, x.key as string), xp: whole(x.xp), cap: whole(x.cap) })),
    visit: { me: visit.me === true, partner: visit.partner === true },
    messages: { me: whole(messages.me), partner: whole(messages.partner), need: whole(messages.need, 3) },
    roomMinutes: whole(o.roomMinutes),
    voiceMinutes: whole(o.voiceMinutes),
    unitMinutes: whole(o.unitMinutes, 10),
  };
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
  };
}
/** GET /api/relationships/xp: the history, and the next page's offset. */
export const parseXpPage = (v: unknown) => {
  const o = obj(v);
  return { events: parseEvents(o?.events), next: typeof o?.next === 'number' ? o.next : null };
};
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
  return { id: whole(o.id), a, b, since: strOrNull(o.since), days, showLevel: flag(shared.showLevel, true), mine: o.mine === true, heart: parseHeart(o.heart), perks: Array.isArray(o.perks) ? o.perks.filter((k): k is string => typeof k === 'string') : [] };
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
