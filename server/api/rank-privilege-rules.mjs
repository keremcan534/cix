// Rütbe ayrıcalıkları, the rules (docs/RUTBE_MOTORU.md; the owners' "Rütbe Sistemi Şartnamesi v1.0", §4, §5, §33,
// §36, §37): every Rütbe right the app may give, what each tier gets of it, and how someone's state reads. Pure: no
// database (rank-privileges.mjs reads the settings, the person's membership and usage, and calls privilegeState).
//
// A right is one row of PRIVILEGES. What staff change (the matrix in the finance panel) is a document:
//   { privileges: { RANK_X: { enabled, tiers: [{ on, quota } × 5], params: { … } } } }
// What they can't change is in the code: the key, its kind of quota, whether it is built (`status`), the user's own
// on/off (`toggle`), its merge rule with VIP. A new key in a document is refused: a name doesn't build a feature.
//
// Three rights the app already gives (Rütbe nişanı, Profil çerçevesi, Giriş ekranı) open at the tier Seviye ayarları
// give their perk (levels.mjs `badge`, `frame`, `entry_greeting`): `linked`, read there, not set twice.

import { HttpError, int } from './core.mjs';
import { CATEGORIES, CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX, CUSTOM_ENTRY_TEMPLATES, ENTRY_MUSICS, FEE_HELP, NAME_STYLES, PRIVILEGE_LIST as LIST, TIERS } from './rank-catalog.mjs';

export { CATEGORIES, CUSTOM_ENTRY_COLORS, CUSTOM_ENTRY_MAX, CUSTOM_ENTRY_TEMPLATES, NAME_STYLES, TIERS };

/**
 * How far a right is built (§2's states, as the engine uses them). Only `ready` and `partial` (works where it is built
 * so far) can be someone's now; every other one reads `soon` to the person and is never sold as working.
 */
export const STATUSES = Object.freeze({
  ready: 'Tamamlandı',
  partial: 'Kısmen var',
  soon: 'Yapılıyor',
  needs_media: 'Medya dosyası bekliyor',
  needs_provider: 'Harici servis bekliyor',
  needs_family: 'Aile sistemi bekliyor',
});
export const BUILT = Object.freeze(['ready', 'partial']);

/**
 * Kinds of quota (§5 quotaType). `none`: on or off. `catalog`: how many of the tier's items open (null: all of them).
 * `days`: how far back a history reaches. `daily`: uses a day, back at 00:00 Europe/Istanbul. `active_assignments`:
 * how many rooms may carry it at once.
 */
export const QUOTA_TYPES = Object.freeze({
  none: { name: 'Yok', max: 0 },
  catalog: { name: 'Katalogdan açılan adet', max: 500, all: true },
  days: { name: 'Geriye dönük gün', max: 90 },
  daily: { name: 'Günlük kullanım', max: 100_000 },
  active_assignments: { name: 'Aynı anda aktif atama', max: 20 },
});
/** Quotas that are used up (and come back); the others are only a number the feature reads. */
export const CONSUMED = Object.freeze(['daily']);
/** How a Rütbe right adds up with the same right from VIP or Abonelik (§37). */
export const MERGES = Object.freeze({
  MAX: 'En yüksek hak geçerli',
  SUM: 'Haklar toplanır',
  OVERRIDE: 'Öncelikli üyeliğin hakkı',
  UNION: 'Uygun koleksiyonların hepsi açılır',
  EXCLUSIVE: 'Aynı anda tek ürün',
});

export const PRIVILEGES = Object.freeze(
  LIST.map((p) =>
    Object.freeze({
      toggle: false,
      ownership: false,
      moderation: false,
      linked: null,
      needs: null,
      ...p,
      defaults: Object.freeze([...p.defaults]),
      params: Object.freeze(p.params ?? []),
    }),
  ),
);
export const PRIVILEGE = new Map(PRIVILEGES.map((p) => [p.key, p]));

/** A right's compiled rule: on at the tiers its defaults say, with their quotas. */
const ruleOf = (p) => ({
  enabled: true,
  tiers: p.defaults.map((d) => (p.quotaType === 'none' ? { on: d === true, quota: null } : { on: d === null || d > 0, quota: d })),
  params: Object.fromEntries(p.params.map((x) => [x.key, x.value])),
});
/** Today's values: the owners' matrix (§4). Linked rights aren't in the document (Seviye ayarları hold them). */
export const DEFAULT_DOC = Object.freeze({ privileges: Object.fromEntries(PRIVILEGES.filter((p) => !p.linked).map((p) => [p.key, ruleOf(p)])) });

// --- Checking a document the panel sends -----------------------------------------------------------------------
const bad = (message) => new HttpError(400, message);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/** One right's rule from the panel, checked; missing parts keep today's values. */
function ruleIn(p, v) {
  const base = ruleOf(p);
  const x = obj(v);
  if (!x) throw bad(`${p.name}: ayar gerekli`);
  const enabled = x.enabled === undefined ? base.enabled : x.enabled;
  if (typeof enabled !== 'boolean') throw bad(`${p.name}: açık / kapalı seçimi geçersiz`);
  const list = x.tiers === undefined ? base.tiers : x.tiers;
  if (!Array.isArray(list) || list.length !== TIERS) throw bad(`${p.name}: ${TIERS} kademenin her biri için ayar gerekli`);
  const kind = QUOTA_TYPES[p.quotaType];
  const tiers = list.map((t, i) => {
    const y = obj(t) ?? {};
    if (typeof y.on !== 'boolean') throw bad(`${p.name}, ${i + 1}. kademe: açık / kapalı seçimi geçersiz`);
    if (p.quotaType === 'none') return { on: y.on, quota: null };
    if (kind.all && y.quota === null) return { on: y.on, quota: null };
    const q = int(y.quota, 0, kind.max);
    if (q === null) throw bad(`${p.name}, ${i + 1}. kademe: kota 0 ile ${kind.max.toLocaleString('tr-TR')} arasında tam sayı olmalı${kind.all ? ' (boş: tümü)' : ''}`);
    if (y.on && q === 0) throw bad(`${p.name}, ${i + 1}. kademe: açık bir kademenin kotası 0 olamaz; kademeyi kapat`);
    return { on: y.on, quota: q };
  });
  const given = obj(x.params) ?? {};
  for (const k of Object.keys(given)) if (!p.params.some((d) => d.key === k)) throw bad(`${p.name}: bilinmeyen ayar ${k}`);
  const params = {};
  for (const d of p.params) {
    const val = given[d.key] === undefined ? base.params[d.key] : int(given[d.key], d.min, d.max);
    if (val === null) throw bad(d.key === 'feeCoins' ? `${p.name}: ${FEE_HELP}` : `${p.name}, ${d.name}: ${d.min}–${d.max}${d.unit} arasında olmalı`);
    params[d.key] = val;
  }
  return { enabled, tiers, params };
}

/**
 * The panel's matrix, checked and in its stored shape (every right that isn't linked, today's values for one it left
 * out); a 400 that says what to fix. A key the code doesn't know, or a linked one, is refused.
 */
export function validateDoc(input) {
  const doc = obj(input);
  const given = obj(doc?.privileges);
  if (!given) throw bad('Ayrıcalık ayarları gerekli');
  for (const k of Object.keys(given)) {
    const p = PRIVILEGE.get(k);
    if (!p) throw bad(`Bilinmeyen ayrıcalık: ${k}. Yeni bir ad eklemek o özelliği çalıştırmaz; önce uygulamada yapılması gerekir.`);
    if (p.linked) throw bad(`${p.name} Seviye ayarlarından (Rütbe › ${p.linked}) yönetilir`);
  }
  return { privileges: Object.fromEntries(PRIVILEGES.filter((p) => !p.linked).map((p) => [p.key, given[p.key] === undefined ? ruleOf(p) : ruleIn(p, given[p.key])])) };
}

/**
 * A linked right's rule from the Seviye ayarları tier its perk opens at (`from`; null: that perk is off there).
 * Those rights have no quota and no params beyond their defaults.
 */
export function linkedRule(p, from) {
  const base = ruleOf(p);
  return { enabled: from !== null, tiers: base.tiers.map((t, i) => ({ on: from !== null && i + 1 >= from, quota: null })), params: base.params };
}

/** The lowest tier a rule opens at, or null (§5 minimumRank). */
export const minTierOf = (rule) => {
  if (!rule?.enabled) return null;
  const i = rule.tiers.findIndex((t) => t.on);
  return i < 0 ? null : i + 1;
};

// --- Someone's state -----------------------------------------------------------------------------------------
/**
 * What a right is for someone now (§6, §36). `member`: { tier (0 none), status: active | none | expired | suspended }.
 * `pref`: their own on/off (undefined: on). `used`: what they used of a daily or assignment quota.
 * status, in this order:
 *   soon             not built (or waiting for media, a provider, the family system): "Yakında"
 *   disabled         staff closed it: "Geçici Olarak Kullanılamıyor"
 *   suspended        staff suspended their Rütbe: "Geçici Olarak Kullanılamıyor"
 *   expired          no Rütbe now, one ended before: "Rütbeni Yenile"
 *   rank_required    no Rütbe, or their tier doesn't open it: "Rütbeni Yükselt"
 *   quota_exhausted  a used-up quota: "Kullanım Hakkın Doldu"
 *   off              they turned it off: "Etkinleştir"
 *   available        theirs and on: "Kullan" / "Aktif"
 * `available`: their tier gives it (off and quota_exhausted too); `active`: it applies now.
 */
export function privilegeState(p, rule, member, { pref, used = 0 } = {}) {
  const tier = member?.status === 'active' ? Number(member.tier) || 0 : 0;
  const t = tier > 0 ? rule.tiers[tier - 1] : null;
  const quota = p.quotaType === 'none' ? null : t?.on ? t.quota : 0;
  const counted = CONSUMED.includes(p.quotaType) || p.quotaType === 'active_assignments';
  const usedQuota = counted ? Math.max(0, Number(used) || 0) : null;
  const remainingQuota = counted ? Math.max(0, (quota ?? 0) - usedQuota) : null;
  let status;
  if (!BUILT.includes(p.status)) status = 'soon';
  else if (!rule.enabled) status = 'disabled';
  else if (member?.status === 'suspended') status = 'suspended';
  else if (!tier) status = member?.status === 'expired' ? 'expired' : 'rank_required';
  else if (!t?.on) status = 'rank_required';
  else if (counted && remainingQuota <= 0) status = 'quota_exhausted';
  else if (p.toggle && pref === false) status = 'off';
  else status = 'available';
  return {
    status,
    available: ['available', 'off', 'quota_exhausted'].includes(status),
    active: status === 'available',
    quota: status === 'soon' ? null : quota,
    usedQuota,
    remainingQuota: status === 'soon' ? null : remainingQuota,
  };
}

/**
 * The same right from several memberships (Rütbe, VIP, Abonelik), by its merge rule (§37). `values` in priority order
 * (the first is the one OVERRIDE keeps); null and undefined are "not given". Numbers for quotas, booleans for on/off,
 * arrays for collections. EXCLUSIVE: one at a time, the first given.
 */
export function mergeQuota(policy, values) {
  const given = values.filter((v) => v !== null && v !== undefined);
  if (!given.length) return null;
  if (policy === 'OVERRIDE' || policy === 'EXCLUSIVE') return given[0];
  if (given.every((v) => typeof v === 'boolean')) return given.some(Boolean);
  if (given.every(Array.isArray)) return [...new Set(given.flat())];
  const nums = given.map(Number).filter(Number.isFinite);
  if (policy === 'SUM') return nums.reduce((a, b) => a + b, 0);
  if (policy === 'MAX' || policy === 'UNION') return Math.max(...nums);
  throw new Error(`mergeQuota: unknown policy ${policy}`);
}

/** An entry tune by key, or undefined. */
export const ENTRY_MUSIC = new Map(ENTRY_MUSICS.map((x) => [x.key, x]));
/** A username style by key, or undefined. */
export const NAME_STYLE = new Map(NAME_STYLES.map((x) => [x.key, x]));

/**
 * What others see of someone's Rütbe (GET /api/looks `rank`; §7, §10, §11, §12), for a running, unsuspended `tier`:
 * whether their badge shows, their username style, whether they are listed under Rütbeliler, whether their card wears
 * the Rütbe design. Each follows its right (built, on at their tier, not turned off by them). `ruleOf(p)`: a right's
 * rule now. The caller shows nothing of their Rütbe when they hid their badge (`prefs.RANK_BADGE === false`).
 */
export function rankLook(tier, prefs, choices, ruleOf, defOf = (p) => p, custom = null) {
  const member = { tier, status: 'active' };
  const on = (key) => {
    const p = PRIVILEGE.get(key);
    return privilegeState(defOf(p), ruleOf(p), member, { pref: prefs?.[key] }).active;
  };
  const style = NAME_STYLE.get(choices?.nameStyle);
  const entry = on('RANK_ENTRY_EFFECT');
  return {
    tier,
    badge: on('RANK_BADGE'),
    style: style && style.minTier <= tier && on('RANK_USERNAME_STYLE') ? style.key : null,
    listed: on('RANK_MEMBER_LIST'),
    card: on('RANK_PROFILE_CARD'),
    // Rütbe giriş animasyonu (§9): their entrance shows their tier, at most once every `entryWait` seconds per room.
    entry,
    entryWait: ruleOf(PRIVILEGE.get('RANK_ENTRY_EFFECT')).params?.cooldownSec ?? 60,
    // Faz 4 (§16, §18, §19): their messages in their tier's bubble, their own chat screen in its tint (the app uses
    // it on its own look only), their profile's tier band and its light. Drawn by the app, nothing to load.
    bubble: on('RANK_CHAT_BUBBLE'),
    chatTheme: on('RANK_CHAT_THEME'),
    profileBg: on('RANK_PROFILE_BACKGROUND'),
    profileAnim: on('RANK_PROFILE_ANIMATION'),
    // Oda giriş müziği (§25): the tune they picked, played as they come in (sound effects on, the room's entry
    // effects on), at most once every `musicWait` seconds per room; null without one.
    music: on('RANK_ROOM_ENTRY_MUSIC') && ENTRY_MUSIC.has(choices?.entryMusic) ? choices.entryMusic : null,
    musicWait: ruleOf(PRIVILEGE.get('RANK_ROOM_ENTRY_MUSIC')).params?.cooldownSec ?? 300,
    // Kişiselleştirilmiş giriş efekti: their approved entrance (template, banner colours, line); left out without one.
    ...withCustom(customEntryOf(custom, on('RANK_CUSTOM_ENTRY_EFFECT'))),
  };
}
const withCustom = (customEntry) => (customEntry ? { customEntry } : {});

const TEMPLATE = new Set(CUSTOM_ENTRY_TEMPLATES.map((x) => x.key));
const COLOR = new Map(CUSTOM_ENTRY_COLORS.map((x) => [x.key, x]));
/** An approved custom entrance as rooms draw it: only while the right applies and every part is still known. */
export function customEntryOf(custom, active) {
  if (!active || !custom || !TEMPLATE.has(custom.template) || !COLOR.has(custom.color) || typeof custom.line !== 'string') return null;
  return { template: custom.template, color: custom.color, colors: COLOR.get(custom.color).colors, line: custom.line };
}

/** SQL: no open suspension of `alias`'s Rütbe rights (alias: the column or parameter holding the user's id). */
export const NOT_SUSPENDED = (alias) => `NOT EXISTS (SELECT 1 FROM rank_suspensions rs WHERE rs.user_id = ${alias} AND rs.lifted_at IS NULL)`;

/** A key a feature or the app sends (an operation's id): letters, digits, '-', '_' and ':' (server-made), 8–80. */
export const OP_ID = /^[A-Za-z0-9:_-]{8,80}$/;
