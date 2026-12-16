// Rütbe ayrıcalıkları on the phone, pure (tests/rank.test.ts): the server's answers read defensively (GET
// /api/ranks/me/privileges, /api/ranks/me/preferences, a look's `rank`), the words each state shows (the owners'
// şartname §6), the demo's own view without a server, and the order of the room's Rütbeliler list (§11). The server
// decides every right; this only shows what it said.
import { CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX, CUSTOM_ENTRY_TEMPLATES, ENTRY_MUSICS, NAME_STYLES, RANK_PRIVILEGES, type RankCategory, type RankQuotaType } from '@/data/rank';

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const tierOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 15 ? v : 0);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * What others see of someone's Rütbe (a look's `rank`): their tier, whether their badge shows, their name style, the
 * Rütbeliler list, their card, and their entrance (`entry`; shown at most once every `entryWait` seconds).
 */
export type RankLook = {
  tier: number;
  badge: boolean;
  style: string | null;
  listed: boolean;
  card: boolean;
  entry: boolean;
  entryWait: number;
  /** Faz 4: their messages in their tier's bubble, my chat screen in my tier's tint, their profile's band and light. */
  bubble: boolean;
  chatTheme: boolean;
  profileBg: boolean;
  profileAnim: boolean;
  /** Oda giriş müziği: the tune they picked (null: none), played at most once every `musicWait` seconds per room. */
  music: string | null;
  musicWait: number;
  /** Kişiselleştirilmiş giriş efekti, approved by staff: the template's banner in their colours with their line. */
  customEntry?: CustomEntry | null;
};
export type CustomEntry = { template: string; colors: readonly [string, string]; line: string };
const HEX = /^#[0-9a-fA-F]{6}$/;
/** A look's `rank.customEntry`, or null (none, an unknown template, malformed). */
export function customEntryOf(x: unknown): CustomEntry | null {
  const o = obj(x);
  if (!o || typeof o.template !== 'string' || !CUSTOM_ENTRY_TEMPLATES.some((t) => t.key === o.template)) return null;
  const line = typeof o.line === 'string' ? o.line.trim().slice(0, CUSTOM_ENTRY_MAX) : '';
  if (!line) return null;
  const c = Array.isArray(o.colors) && o.colors.length === 2 && o.colors.every((v) => typeof v === 'string' && HEX.test(v)) ? (o.colors as [string, string]) : CUSTOM_ENTRY_COLORS.find((k) => k.key === o.color)?.colors;
  if (!c) return null;
  return { template: o.template, colors: [c[0], c[1]], line };
}
/** What each look's `rank` was read as: the same answer gives the same value, so a memoised row is not drawn again. */
const readLooks = new WeakMap<object, RankLook | null>();

/** A look's `rank`, or null (none, an older server, or a malformed answer). */
export function rankLookOf(x: unknown): RankLook | null {
  const o = obj(x);
  if (!o) return null;
  if (readLooks.has(o)) return readLooks.get(o) ?? null;
  const look = readRankLook(o);
  readLooks.set(o, look);
  return look;
}

function readRankLook(o: Record<string, unknown>): RankLook | null {
  const tier = tierOf(o.tier);
  if (!tier) return null;
  const style = str(o.style);
  const wait = num(o.entryWait);
  const musicWait = num(o.musicWait);
  return {
    tier,
    badge: o.badge === true,
    style: style && NAME_STYLES.some((s) => s.key === style) ? style : null,
    listed: o.listed === true,
    card: o.card === true,
    // A server before the entry rules says nothing: the tier's entrance shows, as it did.
    entry: o.entry === undefined ? true : o.entry === true,
    entryWait: wait !== null && wait >= 10 && wait <= 3600 ? Math.round(wait) : 60,
    bubble: o.bubble === true,
    chatTheme: o.chatTheme === true,
    profileBg: o.profileBg === true,
    profileAnim: o.profileAnim === true,
    music: typeof o.music === 'string' && ENTRY_MUSICS.some((m) => m.key === o.music) ? o.music : null,
    musicWait: musicWait !== null && musicWait >= 30 && musicWait <= 3600 ? Math.round(musicWait) : 300,
    customEntry: customEntryOf(o.customEntry),
  };
}

export type RankStatus = 'available' | 'off' | 'rank_required' | 'expired' | 'quota_exhausted' | 'suspended' | 'disabled' | 'soon';
const STATUSES: RankStatus[] = ['available', 'off', 'rank_required', 'expired', 'quota_exhausted', 'suspended', 'disabled', 'soon'];
export type MembershipStatus = 'active' | 'suspended' | 'expired' | 'none';
export type RankPrivilege = {
  key: string;
  displayName: string;
  description: string;
  category: RankCategory;
  requiredRank: number | null;
  status: RankStatus;
  available: boolean;
  active: boolean;
  quotaType: RankQuotaType;
  quota: number | null;
  remainingQuota: number | null;
  toggle: boolean;
};
export type MyRank = { tier: number; tierName: string | null; status: MembershipStatus; expiresAt: string | null; privileges: RankPrivilege[] };

const CATEGORY_KEYS = new Set<string>(['identity', 'profile', 'room', 'chat', 'gifts', 'family', 'collection']);
const QUOTA_KEYS = new Set<string>(['none', 'catalog', 'days', 'daily', 'active_assignments']);
const MEMBER_KEYS = new Set<string>(['active', 'suspended', 'expired', 'none']);

/** GET /api/ranks/me/privileges, or null when it isn't one (an older server answers 404 before this is called). */
export function parseMyRank(x: unknown): MyRank | null {
  const o = obj(x);
  if (!o || !Array.isArray(o.privileges)) return null;
  const cur = obj(o.currentRank);
  const status = MEMBER_KEYS.has(String(o.membershipStatus)) ? (o.membershipStatus as MembershipStatus) : 'none';
  const privileges: RankPrivilege[] = [];
  for (const p of o.privileges) {
    const r = obj(p);
    const key = str(r?.key);
    if (!r || !key || !/^RANK_[A-Z_]{2,40}$/.test(key)) continue;
    const st = STATUSES.includes(r.status as RankStatus) ? (r.status as RankStatus) : 'soon';
    privileges.push({
      key,
      displayName: str(r.displayName) ?? key,
      description: str(r.description) ?? '',
      category: CATEGORY_KEYS.has(String(r.category)) ? (r.category as RankCategory) : 'identity',
      requiredRank: tierOf(r.requiredRank) || null,
      status: st,
      available: r.available === true,
      active: r.active === true,
      quotaType: QUOTA_KEYS.has(String(r.quotaType)) ? (r.quotaType as RankQuotaType) : 'none',
      quota: num(r.quota),
      remainingQuota: num(r.remainingQuota),
      toggle: r.toggle === true,
    });
  }
  return { tier: tierOf(cur?.level), tierName: str(cur?.name), status, expiresAt: str(o.expiresAt), privileges };
}

/**
 * The demo's view (no server): my local tier, the compiled matrix, my own on/off. A built right my tier opens is
 * available (or off when I turned it off), one above it locked, one not built "Yakında".
 */
export function demoRank(tier: number, prefs: Record<string, boolean>): MyRank {
  return {
    tier,
    tierName: null,
    status: tier > 0 ? 'active' : 'none',
    expiresAt: null,
    privileges: RANK_PRIVILEGES.map((p) => {
      const has = p.built && p.from !== null && tier >= p.from;
      const status: RankStatus = !p.built ? 'soon' : !has ? 'rank_required' : p.toggle && prefs[p.key] === false ? 'off' : 'available';
      return {
        key: p.key,
        displayName: p.switchName ?? p.name,
        description: p.switchDescription ?? p.description,
        category: p.category,
        requiredRank: p.from,
        status,
        available: status === 'available' || status === 'off',
        active: status === 'available',
        quotaType: p.quotaType,
        quota: null,
        remainingQuota: null,
        toggle: p.toggle,
      };
    }),
  };
}

/** The words a state shows and the button it offers (şartname §6); no button where there is nothing to do. */
export const STATUS_TEXT: Record<RankStatus, { label: string; action: string | null }> = {
  available: { label: 'Aktif', action: null },
  off: { label: 'Kapalı', action: 'Etkinleştir' },
  rank_required: { label: 'Kilitli', action: 'Rütbeni Yükselt' },
  expired: { label: 'Süresi bitti', action: 'Rütbeni Yenile' },
  quota_exhausted: { label: 'Kullanım Hakkın Doldu', action: null },
  suspended: { label: 'Geçici Olarak Kullanılamıyor', action: null },
  disabled: { label: 'Geçici Olarak Kullanılamıyor', action: null },
  soon: { label: 'Yakında', action: null },
};

/** Whole days left until `expiresAt` (rounded up; 0 when ended or unknown). */
export function daysLeftOf(expiresAt: string | null, now = Date.now()): number {
  const t = expiresAt ? Date.parse(expiresAt) : NaN;
  return Number.isFinite(t) && t > now ? Math.ceil((t - now) / 86_400_000) : 0;
}

/** One right of GET /api/ranks/privilege-matrix as the Rütbe page needs it. */
export type RankMatrixRight = { key: string; soon: boolean; enabled: boolean; requiredRank: number | null };
/** GET /api/ranks/privilege-matrix's rights by key, or null when it isn't one. */
export function parseRankMatrix(x: unknown): Map<string, RankMatrixRight> | null {
  const o = obj(x);
  if (!o || !Array.isArray(o.privileges)) return null;
  const out = new Map<string, RankMatrixRight>();
  for (const p of o.privileges) {
    const r = obj(p);
    const key = str(r?.key);
    if (r && key) out.set(key, { key, soon: r.soon !== false, enabled: r.enabled === true, requiredRank: tierOf(r.requiredRank) || null });
  }
  return out;
}
/**
 * The Rütbe page's rights with the server's word on those the engine runs (`engine`): the tier it opens at and
 * whether it is built; one staff closed at every tier is left out. Without an answer (the demo, an older server) the
 * compiled list stays as it is.
 */
export function withEngine<T extends { engine?: string; level: number; soon?: boolean }>(rights: T[], m: Map<string, RankMatrixRight> | null): T[] {
  if (!m) return rights;
  return rights.flatMap((r) => {
    const e = r.engine ? m.get(r.engine) : undefined;
    if (!r.engine || !e) return [r];
    if (!e.soon && (!e.enabled || e.requiredRank === null)) return [];
    return [{ ...r, level: e.requiredRank ?? r.level, soon: e.soon }];
  });
}

/** A username style as the server lists it for me: whether my tier wears it now. */
export type NameStyleChoice = { key: string; name: string; minTier: number; unlocked: boolean };
export type RankPrefs = {
  prefs: Record<string, boolean>;
  nameStyle: string | null;
  nameStyles: NameStyleChoice[];
  /** Oda giriş müziği: the tune picked, whether my tier may pick one now and from which tier it opens. */
  entryMusic: string | null;
  musicOpen: boolean;
  musicFrom: number | null;
};
/** GET /api/ranks/me/preferences (and the PATCH's answer, which has no style list: `fallback` keeps the last one). */
export function parseRankPrefs(x: unknown, fallback?: RankPrefs | null): RankPrefs | null {
  const o = obj(x);
  if (!o) return null;
  const raw = obj(o.prefs) ?? {};
  const prefs: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) if (/^RANK_[A-Z_]{2,40}$/.test(k) && typeof v === 'boolean') prefs[k] = v;
  const picked = str(obj(o.choices)?.nameStyle);
  const list = Array.isArray(o.nameStyles)
    ? o.nameStyles.flatMap((s): NameStyleChoice[] => {
        const r = obj(s);
        const key = str(r?.key);
        const known = NAME_STYLES.find((n) => n.key === key);
        return r && known ? [{ key: known.key, name: known.name, minTier: known.minTier, unlocked: r.unlocked === true }] : [];
      })
    : (fallback?.nameStyles ?? []);
  const tune = str(obj(o.choices)?.entryMusic);
  const musics = Array.isArray(o.entryMusics) ? o.entryMusics : null;
  const from = num(o.entryMusicFrom);
  return {
    prefs,
    nameStyle: picked && NAME_STYLES.some((n) => n.key === picked) ? picked : null,
    nameStyles: list,
    entryMusic: tune && ENTRY_MUSICS.some((m) => m.key === tune) ? tune : null,
    musicOpen: musics ? musics.some((m) => obj(m)?.unlocked === true) : (fallback?.musicOpen ?? false),
    musicFrom: from !== null && from >= 1 && from <= 5 ? from : from === null && musics === null ? (fallback?.musicFrom ?? null) : null,
  };
}
/** The demo's style list: what my tier opens. */
export const demoNameStyles = (tier: number): NameStyleChoice[] => NAME_STYLES.map((s) => ({ key: s.key, name: s.name, minTier: s.minTier, unlocked: tier >= s.minTier }));

/**
 * The room's Rütbeliler list (§11): only those with a running Rütbe who chose to be listed, by tier (highest first),
 * then who came in first, then a fixed id, so the list doesn't jump around. The room's own order is not touched.
 */
export function rankedPeople<T extends { id: string; rank: RankLook | null; joinedAt?: number | null }>(people: T[]): T[] {
  return people
    .filter((p) => p.rank && p.rank.listed)
    .sort((a, b) => (b.rank?.tier ?? 0) - (a.rank?.tier ?? 0) || (a.joinedAt ?? Infinity) - (b.joinedAt ?? Infinity) || a.id.localeCompare(b.id));
}

// --- Kişiselleştirilmiş giriş efekti (server/api/rank-custom-entry.mjs) -----------------------------------------------
export type CustomEntryPart = { template: string; color: string; line: string };
export type CustomEntryState = {
  /** May send a request now (the right applies); else the tier it opens at. */
  open: boolean;
  requiredRank: number | null;
  /** What rooms show (approved), and the request waiting or turned down (with why). */
  live: CustomEntryPart | null;
  draft: (CustomEntryPart & { status: 'pending' | 'rejected'; reason: string | null }) | null;
};
const partOf = (x: unknown): CustomEntryPart | null => {
  const o = obj(x);
  if (!o || typeof o.template !== 'string' || typeof o.color !== 'string' || typeof o.line !== 'string') return null;
  if (!CUSTOM_ENTRY_TEMPLATES.some((t) => t.key === o.template) || !CUSTOM_ENTRY_COLORS.some((c) => c.key === o.color)) return null;
  return { template: o.template, color: o.color, line: o.line.slice(0, CUSTOM_ENTRY_MAX) };
};
/** GET /api/ranks/me/custom-entry, read defensively (null: malformed or an older server). */
export function parseCustomEntryState(x: unknown): CustomEntryState | null {
  const o = obj(x);
  const right = obj(o?.right);
  if (!o || !right) return null;
  const entry = obj(o.entry);
  const draft = obj(entry?.draft);
  const d = partOf(draft);
  return {
    open: right.active === true,
    requiredRank: tierOf(right.requiredRank) || null,
    live: partOf(entry?.live),
    draft: d && draft ? { ...d, status: draft.status === 'rejected' ? 'rejected' : 'pending', reason: str(draft.reason) } : null,
  };
}
