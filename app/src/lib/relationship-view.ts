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
export type RelRules = { answerHours: number; refuseCooldownDays: number; minAge: number; minAccountDays: number; noteMax: number; free: boolean; freeName: string; proposalGifts: ProposalGift[] };
export const RULES_DEFAULT: RelRules = { answerHours: 24, refuseCooldownDays: 3, minAge: 18, minAccountDays: 3, noteMax: 120, free: true, freeName: 'İlk Bağ', proposalGifts: [] };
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
};
export type Proposal = { id: number; from: RelPerson; to: RelPerson; gift: { id: string; name: string }; price: number; note: string | null; expiresAt: string | null };
/** Someone's relationship as a profile shows it; `mine`: the viewer is one of the two. */
export type SeenRelationship = { id: number; a: RelPerson; b: RelPerson; since: string | null; days: number | null; showLevel: boolean; mine: boolean };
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
export function parseRules(v: unknown): RelRules {
  const o = obj(v);
  if (!o) return RULES_DEFAULT;
  const gifts = Array.isArray(o.proposalGifts) ? o.proposalGifts : [];
  return {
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
  };
}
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
  return { id: whole(o.id), a, b, since: strOrNull(o.since), days, showLevel: flag(shared.showLevel, true), mine: o.mine === true };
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
