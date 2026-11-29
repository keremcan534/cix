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

/** The five Rütbe tiers (Şövalye … Dük; their names, prices and days are Seviye ayarları'). R1–R5 are only keys. */
export const TIERS = 5;

/** The page's groups (§39). */
export const CATEGORIES = Object.freeze([
  { key: 'identity', name: 'Kimlik ve Prestij' },
  { key: 'profile', name: 'Profil Kişiselleştirme' },
  { key: 'room', name: 'Sesli Oda Ayrıcalıkları' },
  { key: 'chat', name: 'Sohbet Ayrıcalıkları' },
  { key: 'gifts', name: 'Hediyeler ve Emojiler' },
  { key: 'family', name: 'Aile Ayrıcalıkları' },
  { key: 'collection', name: 'Özel Koleksiyonlar' },
]);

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

// --- Every right -------------------------------------------------------------------------------------------------
const on = (from) => Array.from({ length: TIERS }, (_, i) => i + 1 >= from);
const param = (key, name, value, min, max, unit = '', help = '') => Object.freeze({ key, name, value, min, max, unit, help });
const FEE_HELP = 'Ek jeton ücreti sahiplerin kararıyla açılır; o güne kadar 0 dışında bir değer kaydedilmez.';

/**
 * `defaults`: per tier, true/false (quota none) or the quota (0: closed at that tier; null for catalog: all).
 * `route`: the app's fixed screen for it (§36 routeKey; never a URL). `needs`: what is missing before it can be built.
 */
const LIST = [
  // Kimlik ve Prestij
  { key: 'RANK_BADGE', name: 'Rütbe rozeti', description: 'Adının yanında rütbe rozetin: profil, oda, mesajlar, sıralamalar.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'partial', toggle: true, merge: 'UNION', route: 'rank.badge', linked: 'badge' },
  { key: 'RANK_AVATAR_FRAME', name: 'Özel profil çerçevesi', description: 'Rütbene özel profil çerçevesi; önizle, tak, çıkar.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'soon', needs: 'Kademe başına çerçeve dosyaları', toggle: true, merge: 'EXCLUSIVE', route: 'rank.frame', linked: 'frame' },
  { key: 'RANK_USERNAME_STYLE', name: 'Özel kullanıcı adı stili', description: 'Renkli, altın tonlu ya da gradyan kullanıcı adı.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.name_style' },
  { key: 'RANK_PROFILE_CARD', name: 'Özel profil kartı', description: 'Odada ve mesajlarda açılan kartında rütbe tasarımı.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.profile_card' },
  { key: 'RANK_PRIVILEGE_SETTINGS', name: 'Rütbe ayrıcalık ayarları', description: 'Rütbe Ayrıcalıklarım ekranı: her ayrıcalığı aç, kapat, özelleştir.', category: 'identity', quotaType: 'none', defaults: on(1), status: 'soon', merge: 'OVERRIDE', route: 'rank.settings' },
  // Sesli Oda Ayrıcalıkları
  { key: 'RANK_ENTRY_EFFECT', name: 'Rütbe giriş animasyonu', description: 'Odaya girişinde adın ve rütbenle giriş animasyonu.', category: 'room', quotaType: 'none', defaults: on(1), status: 'partial', toggle: true, merge: 'EXCLUSIVE', route: 'rank.entry', linked: 'entry_greeting', params: [param('cooldownSec', 'Tekrar bekleme', 60, 10, 3600, ' sn', 'Gir-çık ile tekrar oynamasın.')] },
  { key: 'RANK_MEMBER_LIST', name: 'Rütbe kullanıcı listesi', description: 'Oda kullanıcı listesinde Rütbeliler sekmesinde görün.', category: 'room', quotaType: 'none', defaults: on(1), status: 'soon', toggle: true, merge: 'UNION', route: 'rank.member_list' },
  { key: 'RANK_MIC_EFFECT', name: 'Rütbeye özel mikrofon efekti', description: 'Koltukta ve konuşurken rütbene özel efekt.', category: 'room', quotaType: 'none', defaults: on(1), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.mic_effect', needs: 'Efekt dosyaları' },
  { key: 'RANK_DYNAMIC_ROOM_COVER', name: 'Dinamik oda kapağı', description: 'Sahibi olduğun odalarda hareketli kapak; aynı anda en fazla kotan kadar oda.', category: 'room', quotaType: 'active_assignments', defaults: [0, 0, 1, 3, 5], status: 'soon', ownership: true, moderation: true, merge: 'MAX', route: 'rank.room_cover' },
  { key: 'RANK_ROOM_WELCOME_MESSAGE', name: 'Özel oda karşılama mesajı', description: 'Odana girenlere sistem mesajı olarak karşılama.', category: 'room', quotaType: 'none', defaults: on(3), status: 'soon', toggle: true, ownership: true, moderation: true, merge: 'OVERRIDE', route: 'rank.room_welcome', params: [param('maxChars', 'En uzun metin', 120, 20, 300, ' karakter'), param('repeatHours', 'Aynı kişiye tekrar', 24, 1, 168, ' sa')] },
  { key: 'RANK_CUSTOM_ROOM_BACKGROUND', name: 'Özel oda arka planı', description: 'Yetkili olduğun odalara özel arka plan; aynı anda en fazla kotan kadar oda.', category: 'room', quotaType: 'active_assignments', defaults: [0, 0, 0, 1, 3], status: 'soon', ownership: true, moderation: true, merge: 'MAX', route: 'rank.room_background', params: [param('feeCoins', 'Ek jeton ücreti', 0, 0, 0, ' jeton', FEE_HELP)] },
  { key: 'RANK_ROOM_ENTRY_MUSIC', name: 'Özel oda giriş müziği', description: 'Odaya girerken kısa, lisanslı bir giriş müziği.', category: 'room', quotaType: 'none', defaults: on(4), status: 'needs_media', toggle: true, merge: 'EXCLUSIVE', route: 'rank.entry_music', needs: 'Lisanslı sesler', params: [param('maxSeconds', 'En uzun süre', 5, 1, 5, ' sn'), param('cooldownSec', 'Tekrar bekleme', 300, 30, 3600, ' sn')] },
  // Profil Kişiselleştirme
  { key: 'RANK_ANIMATED_AVATAR', name: 'Hareketli profil fotoğrafı', description: 'Kısa, sessiz, döngülü hareketli profil fotoğrafı.', category: 'profile', quotaType: 'none', defaults: on(2), status: 'soon', toggle: true, moderation: true, merge: 'UNION', route: 'rank.animated_avatar', params: [param('maxSeconds', 'En uzun süre', 5, 1, 5, ' sn'), param('maxKb', 'En büyük dosya', 3072, 256, 3072, ' KB'), param('maxPx', 'En büyük boyut', 512, 128, 512, ' px')] },
  { key: 'RANK_PROFILE_BACKGROUND', name: 'Özel profil arka planı', description: 'Profilinde rütbene özel arka plan.', category: 'profile', quotaType: 'none', defaults: on(2), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.profile_background' },
  { key: 'RANK_VISITOR_HISTORY', name: 'Profil ziyaretçi geçmişi', description: 'Profiline bakanları geriye dönük gör (gizli ziyaretler görünmez).', category: 'profile', quotaType: 'days', defaults: [0, 3, 7, 15, 30], status: 'soon', merge: 'MAX', route: 'rank.visitors' },
  { key: 'RANK_PROFILE_ANIMATION', name: 'Özel profil animasyonu', description: 'Profilinde hafif, kontrollü bir rütbe animasyonu.', category: 'profile', quotaType: 'none', defaults: on(3), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.profile_animation', needs: 'Animasyon dosyaları' },
  // Sohbet Ayrıcalıkları
  { key: 'RANK_CHAT_BUBBLE', name: 'Özel mesaj balonu', description: 'Mesajlarda ve aile sohbetinde rütbe balonu.', category: 'chat', quotaType: 'none', defaults: on(2), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.chat_bubble' },
  { key: 'RANK_CHAT_THEME', name: 'Özel sohbet teması', description: 'Mesaj ekranında kendi göreceğin rütbe teması.', category: 'chat', quotaType: 'none', defaults: on(2), status: 'soon', toggle: true, merge: 'EXCLUSIVE', route: 'rank.chat_theme' },
  { key: 'RANK_ROOM_TRANSLATION', name: 'Oda mesaj çevirisi', description: 'Oda mesajlarını "Çevir" ile çevir; günlük ek hak.', category: 'chat', quotaType: 'daily', defaults: [0, 0, 50, 150, 500], status: 'needs_provider', merge: 'SUM', route: 'rank.translation', needs: 'Çeviri sağlayıcısı' },
  // Hediyeler ve Emojiler
  { key: 'RANK_PREMIUM_EMOJI', name: 'Özel hareketli emojiler', description: 'Rütbe Emojileri sekmesi; kademen yükseldikçe daha çok emoji.', category: 'gifts', quotaType: 'catalog', defaults: [3, 6, 10, 15, null], status: 'needs_media', merge: 'UNION', route: 'rank.emoji', needs: '20 hareketli emoji dosyası' },
  { key: 'RANK_EXCLUSIVE_GIFT', name: 'Rütbeye özel hediyeler', description: 'Rütbe Hediyeleri kategorisi; jetonla gönderilir, rütbe ücretsiz yapmaz.', category: 'gifts', quotaType: 'none', defaults: on(1), status: 'needs_media', merge: 'UNION', route: 'rank.gifts', needs: '10 hediye görseli ve fiyatı' },
  // Aile Ayrıcalıkları
  { key: 'RANK_FAMILY_TRANSLATION', name: 'Aile mesaj çevirisi', description: 'Aile sohbetinde "Çevir"; günlük ek hak.', category: 'family', quotaType: 'daily', defaults: [0, 0, 50, 150, 500], status: 'needs_provider', merge: 'SUM', route: 'rank.family_translation', needs: 'Çeviri sağlayıcısı ve aile sohbeti' },
  { key: 'RANK_FAMILY_EMBLEM', name: 'Gelişmiş Aile arması seçimi', description: 'Ailende arma yetkin varsa rütbe armaları.', category: 'family', quotaType: 'none', defaults: on(4), status: 'needs_family', merge: 'UNION', route: 'rank.family_emblem', needs: 'Aile sistemi (arma ve aile yetkileri)' },
  // Özel Koleksiyonlar
  { key: 'RANK_CUSTOM_ENTRY_EFFECT', name: 'Kişiselleştirilmiş giriş efekti', description: 'Hazır şablondan rengini ve yazını seç; onaydan sonra aktif.', category: 'collection', quotaType: 'none', defaults: on(5), status: 'soon', toggle: true, moderation: true, merge: 'EXCLUSIVE', route: 'rank.custom_entry' },
  { key: 'RANK_EXCLUSIVE_GIFT_CATALOG', name: 'Özel Rütbe hediye kataloğu', description: 'En üst kademeye özel hediye kataloğu.', category: 'collection', quotaType: 'none', defaults: on(5), status: 'needs_media', merge: 'UNION', route: 'rank.gift_catalog', needs: 'Hediye görselleri ve fiyatları' },
];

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

/** SQL: no open suspension of `alias`'s Rütbe rights (alias: the column or parameter holding the user's id). */
export const NOT_SUSPENDED = (alias) => `NOT EXISTS (SELECT 1 FROM rank_suspensions rs WHERE rs.user_id = ${alias} AND rs.lifted_at IS NULL)`;

/** A key a feature or the app sends (an operation's id): letters, digits, '-', '_' and ':' (server-made), 8–80. */
export const OP_ID = /^[A-Za-z0-9:_-]{8,80}$/;
