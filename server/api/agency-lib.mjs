// Agency network engine shared by agency.mjs (agency panels, streamers) and agency-admin.mjs (the centre):
// settings with history, the permission catalog and access checks, the audit log, dated lookups (parent,
// rate, settings at a moment), the commission calculation and commission periods. docs/AJANS_HIYERARSI.md.
//
// Money: commissions are in diamonds with 4 decimals (numeric(20,4)), computed with integers in units of
// 1/10,000 diamond so a split never loses or invents a fraction. Rates are numeric(6,4). 1,000 diamonds = 1 USD (owners, 24 Nov 2026; fixed).
import crypto from 'node:crypto';

import { HttpError, PLAN_PER_CALL, db, move } from './core.mjs';
import { live } from './live-settings.mjs';
import { LOCK_HOURS, diamondState } from './wallet.mjs';
import { WEEKLY_LEVELS_DEFAULT, cleanWeeklyLevels, isNewAgency, levelFor } from './agency-level-rules.mjs';
import { weekBounds, weekStartOf } from './host-bonus-rules.mjs';

/** 1 USD = ? 💎 now (Canlı ayarlar › diamonds_per_usd; owners, 24 Nov 2026: 1.000). */
export const diamondsPerUsd = () => live().diamondsPerUsd;
/** The first release runs two agency levels (top, sub). The data model allows more; settings can't exceed this. */
export const MAX_LEVELS_V1 = 2;
// 'message' and 'call': 1v1 paid messages and call or match minutes (one-on-one.mjs).
export const INCOME_TYPES = ['gift', 'lucky_gift', 'campaign', 'bonus', 'task_reward', 'refund', 'other', 'message', 'call'];
export const CRITERIA = ['volume', 'active', 'average', 'growth', 'retention', 'acquisition', 'operations', 'reliability'];

// --- Permission catalog (action types the code enforces; roles that bundle them are data) --------------------
export const AGENCY_PERMS = {
  'streamers.view': 'Yayıncıları görüntüleme',
  'streamers.invite': 'Yayıncı daveti gönderme',
  'streamers.approve': 'Yayıncı başvurusu onaylama',
  'subagencies.view': 'Alt ajansları görüntüleme',
  'subagencies.manage': 'Alt ajans başvurusu yönetme',
  'subagencies.earnings': 'Alt ajans kazançlarını görüntüleme',
  'reports.performance': 'Performans raporlarını görüntüleme',
  'reports.commission': 'Komisyon raporlarını görüntüleme',
  'reports.export': 'Finansal raporları dışa aktarma',
  'payouts.request': 'Ödeme talebi oluşturma',
  'transfers.manage': 'Transfer taleplerini onaylama',
  'leaves.manage': 'Ayrılma taleplerine karar verme',
  'staff.manage': 'Personel yönetimi',
};
export const PLATFORM_PERMS = {
  'agencies.view': 'Bütün ajansları ve ağacı görüntüleme',
  'agencies.manage': 'Ajans oluşturma, onay, askıya alma, kapatma, ilişki değişikliği',
  'agencies.rates': 'Komisyon oranı ve kademe düzeltme',
  'agencies.settings': 'Komisyon, performans ve transfer değişkenleri',
  'agencies.performance': 'Performans değerlendirmesi, operasyon puanı, ihlal kaydı',
  'agencies.transfers': 'Transfer, bağımsızlaşma ve üst ajans değişikliği kararları',
  'agencies.payouts.approve': 'Ödeme onayı',
  'agencies.payouts.pay': 'Ödendi olarak işaretleme',
  'agencies.ledger': 'Gelir kaydı, düzeltme, ters kayıt, dönem kapama',
  'agencies.audit': 'Denetim kayıtları',
  'agencies.roles': 'Rol ve izin yönetimi',
  'agencies.appeals': 'İtirazları değerlendirme',
  'bd.assigned': 'BD: sorumlu olduğu ajansları ve performanslarını görme',
  'bd.acquire': 'BD: üst ve alt ajans kazanımı (başvuru oluşturma)',
  'bd.reports': 'BD: büyüme ve BD komisyon raporu',
};
/** What anyone allowed to look at an agency (centre viewers) may see; never write actions. */
const VIEW_PERMS = ['streamers.view', 'subagencies.view', 'subagencies.earnings', 'reports.performance', 'reports.commission'];
const BD_VIEW_PERMS = ['streamers.view', 'subagencies.view', 'reports.performance'];

// --- Settings ------------------------------------------------------------------------------------------------
export const DEFAULTS = {
  pool_cap: 0.4,
  top_rate: 0.4,
  max_levels: 2,
  subagency_policy: { enabled: true, approval: 'center', min_active_streamers: 0 },
  join_policy: { requires_approval: true },
  // Who may be a streamer and how they move (docs/AJANS_HIYERARSI.md, "Yayıncı kuralları"): only women's accounts
  // (men take part through Aile); a code or link joins at once in the first pick_days days after sign-up (0 = no
  // limit), later or once out of an agency only by a transfer the centre approves; no leaving without one; a second
  // account on the same device goes to the agency of the first.
  streamer_policy: { women_only: true, pick_days: 3, can_leave: false, one_agency_per_person: true },
  income_types: { gift: true, lucky_gift: true, campaign: false, bonus: false, task_reward: false, refund: true, other: false, message: true, call: true },
  commission_period: 'month',
  period_close_days: 7,
  // Owners, 25 Nov 2026: an agency is paid from 10 USD (10.000 💎 at 1.000 💎 = 1 USD), as a streamer is.
  // bank_sale (owners, 6 Dec 2026): the owner may send the payable diamonds to a Jeton Noktası (agency.mjs payouts/bank).
  payout_policy: { min_diamonds: 10000, currencies: ['USD', 'TRY'], two_person: true, bank_sale: true },
  // enabled (owners, 10 Dec 2026): off by default, a streamer moves to another agency only through Destek and the centre
  // (the transfer route answers 409); leaving goes through leave_policy instead.
  transfer_policy: { enabled: false, decision_days: 7, require_center: false, free_below_diamonds: 50000, fee_rate: 0.1, fee_payer: 'to_agency', fee_account: 'from_agency', agency_fee_rate: 0.1, owner_choice: true },
  // Ajanstan ayrılma: a streamer asks to leave; at most one request per cooldown_hours, the agency has decision_days to answer.
  leave_policy: { enabled: false, cooldown_hours: 48, decision_days: 7 },
  performance: { window_months: 3, cadence: 'month', promotion_min_periods: 2, demotion_min_periods: 2, max_step: 1, min_active_streamers: 3, active_days: 30, require_verified: false, decline_drop: 15, effective: 'next_period' },
  weights: { volume: 20, active: 15, average: 10, growth: 15, retention: 15, acquisition: 10, operations: 5, reliability: 10 },
  tiers: [
    { key: 'start', name: 'Başlangıç', min_score: 0, sub_rate: 0.25, min_active: 0, overtake: false },
    { key: 'growing', name: 'Gelişen', min_score: 40, sub_rate: 0.3, min_active: 3, overtake: false },
    { key: 'successful', name: 'Başarılı', min_score: 60, sub_rate: 0.35, min_active: 5, overtake: false },
    { key: 'overtook', name: 'Üst ajansı geçmiş', min_score: 60, sub_rate: 0.38, min_active: 5, overtake: true },
    { key: 'elite', name: 'Çok yüksek performans', min_score: 80, sub_rate: 0.39, min_active: 10, overtake: true },
  ],
  parent_min_rate: 0.01,
  parent_zero: { enabled: false, tier: 'elite' },
  parent_sees_sub_earnings: true,
  // Referans ajans gizliliği (owners, 22 Nov 2026): off, an agency's own people see only their sub-agencies' names,
  // never their streamers, counts, earnings or scores (subsHidden); the centre and its BD always see them.
  parent_sees_subs: false,
  // BD komisyonu (owners, 25 Nov 2026): a BD brings agencies in and supports them, and gets 5% of those agencies' total
  // commission only ('pool'), never of their streamers' diamonds; the platform pays it (the agencies keep theirs).
  bd_policy: { rate: 0.05, basis: 'pool' },
  suspension_policy: { reliability_below: 40, inactive_days: 90 },
  // Ajans asistanı (docs/AJANS_ASISTANI.md): how many assistants an agency may have at once.
  assistant_policy: { max: 1 },
  // Ajans seviyeleri (owners, 24 Nov 2026; agency-level-rules.mjs, agency-levels.mjs): the commission by the week's
  // level. They replace the pool, the tiers, the performance engine and the parent's difference (calcEvent).
  weekly_levels: WEEKLY_LEVELS_DEFAULT,
  // Referans ajans (owners, 25 Nov 2026; agency-levels.mjs payReferral): the parent gets nothing for the week the
  // referral agency joined it (free_weeks), then `pct` of the referral agency's whole commission for each of the next
  // `weeks` weeks, paid when each week closes and on top: the referral agency keeps all of its own. Nothing after.
  referral_policy: { pct: 0.05, free_weeks: 1, weeks: 4 },
};

const bad = (msg) => {
  throw new HttpError(400, msg);
};
const num = (v, min, max, f) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : bad(`${f} ${min}–${max} arasında olmalı`));
const rate4 = (v, max, f) => {
  num(v, 0, max, f);
  if (Math.abs(Math.round(v * 1e4) - v * 1e4) > 1e-6) bad(`${f} en fazla 4 ondalık basamak olabilir`);
  return Math.round(v * 1e4) / 1e4;
};
const whole = (v, min, max, f) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : bad(`${f} ${min}–${max} arasında tam sayı olmalı`));
const bool = (v, f) => (typeof v === 'boolean' ? v : bad(`${f} evet/hayır olmalı`));
const oneOf = (v, list, f) => (list.includes(v) ? v : bad(`${f}: ${list.join(', ')}`));
const obj = (v, f) => (v && typeof v === 'object' && !Array.isArray(v) ? v : bad(`${f} nesne olmalı`));

/** Checks one setting's new value against the others; returns the cleaned value. */
export function validateSetting(key, value, cur) {
  switch (key) {
    case 'pool_cap':
      return rate4(value, 1, 'Toplam ajans komisyon sınırı');
    case 'top_rate':
      return rate4(value, cur.pool_cap, 'Üst ajans oranı (havuz sınırını aşamaz)');
    case 'max_levels':
      return whole(value, 1, MAX_LEVELS_V1, 'Ajans katmanı');
    case 'subagency_policy': {
      const v = { ...cur.subagency_policy, ...obj(value, key) };
      return { enabled: bool(v.enabled, 'Alt ajans oluşturma'), approval: oneOf(v.approval, ['center', 'auto'], 'Onay politikası'), min_active_streamers: whole(v.min_active_streamers, 0, 100000, 'Asgari aktif yayıncı') };
    }
    case 'join_policy':
      return { requires_approval: bool(obj(value, key).requires_approval ?? cur.join_policy.requires_approval, 'Katılım onayı') };
    case 'streamer_policy': {
      const v = { ...cur.streamer_policy, ...obj(value, key) };
      return {
        women_only: bool(v.women_only, 'Yalnız kadın yayıncı'),
        pick_days: whole(v.pick_days, 0, 365, 'Ajans seçme süresi (gün)'),
        can_leave: bool(v.can_leave, 'Transfersiz ayrılma'),
        one_agency_per_person: bool(v.one_agency_per_person, 'Aynı cihazdaki hesaplar tek ajansta'),
      };
    }
    case 'income_types': {
      const v = { ...DEFAULTS.income_types, ...cur.income_types, ...obj(value, key) };
      return Object.fromEntries(INCOME_TYPES.map((t) => [t, bool(v[t], t)]));
    }
    case 'commission_period':
      return oneOf(value, ['month', 'week'], 'Komisyon dönemi');
    case 'period_close_days':
      return whole(value, 0, 90, 'Dönem kapanış süresi');
    case 'payout_policy': {
      const v = { ...cur.payout_policy, ...obj(value, key) };
      if (!Array.isArray(v.currencies) || !v.currencies.length || v.currencies.some((x) => !['USD', 'TRY'].includes(x))) bad('Para birimleri USD ve/veya TRY');
      return { min_diamonds: whole(v.min_diamonds, 0, 1e12, 'Ödeme alt limiti'), currencies: [...new Set(v.currencies)], two_person: bool(v.two_person, 'İki kişili onay'), bank_sale: bool(v.bank_sale ?? true, "Jeton Noktası'na aktarım") };
    }
    case 'transfer_policy': {
      const v = { ...cur.transfer_policy, ...obj(value, key) };
      return {
        enabled: bool(v.enabled ?? false, 'Transfer açık'),
        decision_days: whole(v.decision_days, 1, 60, 'Karar süresi'),
        require_center: bool(v.require_center, 'Merkez onayı'),
        free_below_diamonds: whole(v.free_below_diamonds, 0, 1e12, 'Ücretsiz transfer sınırı'),
        fee_rate: rate4(v.fee_rate, 1, 'Transfer ücreti oranı'),
        fee_payer: oneOf(v.fee_payer, ['to_agency', 'streamer', 'none'], 'Ücreti ödeyen'),
        fee_account: oneOf(v.fee_account, ['platform', 'from_agency'], 'Ücretin aktarıldığı hesap'),
        agency_fee_rate: rate4(v.agency_fee_rate, 1, 'Ajans transfer ücreti oranı'),
        owner_choice: bool(v.owner_choice, 'Ajans sahibi ücretsiz bırakabilir'),
      };
    }
    case 'leave_policy': {
      const v = { ...cur.leave_policy, ...obj(value, key) };
      return {
        enabled: bool(v.enabled ?? true, 'Ayrılma talebi açık'),
        cooldown_hours: whole(v.cooldown_hours, 0, 720, 'İki talep arası süre (saat)'),
        decision_days: whole(v.decision_days, 1, 60, 'Ajansın karar süresi (gün)'),
      };
    }
    case 'performance': {
      const v = { ...cur.performance, ...obj(value, key) };
      return {
        window_months: whole(v.window_months, 1, 12, 'Değerlendirme dönemi (ay)'),
        cadence: oneOf(v.cadence, ['month', 'quarter'], 'Komisyon güncelleme sıklığı'),
        promotion_min_periods: whole(v.promotion_min_periods, 1, 12, 'Terfi için art arda dönem'),
        demotion_min_periods: whole(v.demotion_min_periods, 1, 12, 'Düşüş için art arda dönem'),
        max_step: whole(v.max_step, 1, 10, 'Bir seferde en fazla kademe'),
        min_active_streamers: whole(v.min_active_streamers, 0, 100000, 'Asgari aktif yayıncı'),
        active_days: whole(v.active_days, 1, 365, 'Aktiflik penceresi (gün)'),
        require_verified: bool(v.require_verified, 'Doğrulanmış yayıncı şartı'),
        decline_drop: num(v.decline_drop, 0, 100, 'Performans düşüş eşiği'),
        effective: oneOf(v.effective, ['next_period', 'immediate'], 'Yürürlük'),
      };
    }
    case 'weights': {
      const v = { ...cur.weights, ...obj(value, key) };
      const out = Object.fromEntries(CRITERIA.map((k) => [k, num(v[k], 0, 100, `Ağırlık (${k})`)]));
      if (!Object.values(out).some((x) => x > 0)) bad('En az bir kriterin ağırlığı olmalı');
      return out;
    }
    case 'tiers': {
      if (!Array.isArray(value) || value.length < 1 || value.length > 10) bad('1–10 kademe olmalı');
      const keys = new Set();
      const out = value.map((t, i) => {
        obj(t, 'Kademe');
        if (typeof t.key !== 'string' || !/^[a-z_]{2,20}$/.test(t.key) || keys.has(t.key)) bad('Kademe anahtarı benzersiz olmalı (a-z, _)');
        keys.add(t.key);
        const name = typeof t.name === 'string' ? t.name.trim() : '';
        if (name.length < 2 || name.length > 40) bad('Kademe adı 2–40 karakter');
        return {
          key: t.key,
          name,
          min_score: i === 0 ? 0 : num(t.min_score, 0, 100, 'Asgari puan'),
          sub_rate: rate4(t.sub_rate, cur.pool_cap, `Alt ajans payı (${name}) havuz sınırını aşamaz`),
          min_active: whole(t.min_active ?? 0, 0, 100000, 'Asgari aktif yayıncı'),
          overtake: bool(t.overtake ?? false, 'Üst ajansı geçme şartı'),
        };
      });
      for (let i = 1; i < out.length; i++) if (out[i].sub_rate < out[i - 1].sub_rate) bad('Üst kademenin payı alttakinden düşük olamaz');
      return out;
    }
    case 'parent_min_rate':
      return rate4(value, cur.pool_cap, 'Üst ajansın asgari payı');
    case 'parent_zero': {
      const v = { ...cur.parent_zero, ...obj(value, key) };
      if (!cur.tiers.some((t) => t.key === v.tier)) bad('Kademe bulunamadı');
      return { enabled: bool(v.enabled, 'Üst ajans payını sıfırlama'), tier: v.tier };
    }
    case 'parent_sees_sub_earnings':
      return bool(value, 'Üst ajans alt ajans kazancını görür');
    case 'parent_sees_subs':
      return bool(value, 'Üst ajans referans ajanslarının yayıncılarını ve rakamlarını görür');
    case 'bd_policy': {
      const v = { ...cur.bd_policy, ...obj(value, key) };
      return { rate: rate4(v.rate, 1, 'BD oranı'), basis: oneOf(v.basis, ['base', 'pool', 'base_plus_pool'], 'BD matrahı') };
    }
    case 'suspension_policy': {
      const v = { ...cur.suspension_policy, ...obj(value, key) };
      return { reliability_below: num(v.reliability_below, 0, 100, 'Güvenilirlik eşiği'), inactive_days: whole(v.inactive_days, 1, 3650, 'Pasiflik süresi') };
    }
    case 'weekly_levels':
      return cleanWeeklyLevels(value, bad);
    case 'assistant_policy': {
      const v = { ...cur.assistant_policy, ...obj(value, key) };
      return { max: whole(v.max, 0, 10, 'Ajans asistanı sınırı') };
    }
    case 'referral_policy': {
      const v = { ...cur.referral_policy, ...obj(value, key) };
      return { pct: rate4(v.pct, 0.5, 'Referans ajans komisyonu'), free_weeks: whole(v.free_weeks, 0, 52, 'Komisyonsuz hafta'), weeks: whole(v.weeks, 0, 104, 'Komisyonlu hafta') };
    }
    default:
      return bad('Bilinmeyen ayar');
  }
}

/** All settings as they were at `at` (default now): { values, ids } — ids name the rows used (rule version). */
export async function settingsAt(c, at = new Date()) {
  const r = await c.query('SELECT DISTINCT ON (key) key, value, id FROM agency_settings WHERE created_at <= $1 ORDER BY key, created_at DESC, id DESC', [at]);
  const values = structuredClone(DEFAULTS);
  const ids = {};
  for (const row of r.rows) {
    if (!(row.key in DEFAULTS)) continue;
    values[row.key] = row.value;
    ids[row.key] = Number(row.id);
  }
  return { values, ids };
}

// --- Money helpers -------------------------------------------------------------------------------------------
/** A rate (number or numeric string) in units of 1/10,000. */
export const e4 = (r) => Math.round(Number(r) * 1e4);
/** Integer 1/10,000-diamond units → numeric(20,4) string, exact. */
export const fmt4 = (n) => {
  const s = n < 0 ? '-' : '';
  const a = Math.abs(Math.round(n));
  return `${s}${Math.floor(a / 1e4)}.${String(a % 1e4).padStart(4, '0')}`;
};
export const d4 = (x) => Math.round(Number(x ?? 0) * 1e4) / 1e4;
export const usdOf = (diamonds, perUsd = diamondsPerUsd()) => Math.round((Number(diamonds) / perUsd) * 100) / 100;

// --- Periods (Europe/Istanbul: UTC+3 all year) ---------------------------------------------------------------
const TZ_MS = 3 * 3600e3;
const pad = (n) => String(n).padStart(2, '0');
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400e3 + 1) / 7);
  return `${y}-W${pad(w)}`;
}
export function periodOf(t, kind) {
  const d = new Date(new Date(t).getTime() + TZ_MS);
  return kind === 'week' ? isoWeek(d) : `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
/** When a period ends (exclusive), as a Date. */
export function periodEnd(p) {
  const m = /^(\d{4})-(\d{2})$/.exec(p);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]), 1) - TZ_MS);
  const w = /^(\d{4})-W(\d{2})$/.exec(p);
  if (!w) throw new HttpError(400, 'Geçersiz dönem');
  // ISO week 1 contains 4 January.
  const jan4 = new Date(Date.UTC(Number(w[1]), 0, 4));
  const monday = Date.UTC(Number(w[1]), 0, 4 - ((jan4.getUTCDay() || 7) - 1));
  return new Date(monday + Number(w[2]) * 7 * 86400e3 - TZ_MS);
}
/** Start of the next month / quarter after `t` in Istanbul time. */
export function nextCadenceStart(t, cadence) {
  const d = new Date(new Date(t).getTime() + TZ_MS);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + 1;
  if (cadence === 'quarter') m = Math.floor((m - 1) / 3) * 3 + 3;
  if (m >= 12) {
    y += Math.floor(m / 12);
    m %= 12;
  }
  return new Date(Date.UTC(y, m, 1) - TZ_MS);
}
export function cadenceKey(t, cadence) {
  const d = new Date(new Date(t).getTime() + TZ_MS);
  return cadence === 'quarter' ? `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}` : `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
/** Monday 00:00 (Türkiye) of the calendar week `t` falls in, as a Date. */
export function weekStart(t) {
  const d = new Date(new Date(t).getTime() + TZ_MS);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back) - TZ_MS);
}
/** The next Monday 00:00 (Türkiye) after `t`. */
export const nextWeekStart = (t) => new Date(weekStart(t).getTime() + 7 * 86400e3);
export async function isClosed(c, period) {
  return (await c.query('SELECT 1 FROM agency_periods WHERE period = $1', [period])).rowCount > 0;
}

// --- Codes and audit -----------------------------------------------------------------------------------------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = (len = 8) => Array.from(crypto.randomBytes(len), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
/**
 * A new agency's and a new assistant's code: 4 characters (owners, 27 Nov 2026; about a million values). Codes given
 * before keep their 8; a code of 4 to 10 is looked up. Wrong codes are counted per person (codeMiss).
 */
export const AGENCY_CODE_LEN = 4;
export const JOIN_CODE = /^[A-Z0-9]{4,10}$/;
/** A code that is free for an agency or an assistant: neither holds it (the two never share a value). */
export async function freeJoinCode(c) {
  for (let i = 0; i < 20; i++) {
    const code = newCode(AGENCY_CODE_LEN);
    const r = await c.query('SELECT 1 FROM agencies WHERE code = $1 UNION ALL SELECT 1 FROM agency_assistants WHERE code = $1', [code]);
    if (!r.rowCount) return code;
  }
  return newCode(8);
}
/** Wrong codes a person may try in an hour (lookup and join together) before a 429: a 4-character code isn't guessed. */
const MISSES = Math.max(1, Number(process.env.AGENCY_CODE_MISSES) || 10);
const missed = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of missed) if (v.until <= now) missed.delete(k);
}, 600_000).unref();
/** Before a code lookup: refuses one who has tried too many wrong codes this hour. */
export function assertCodeTries(uid) {
  const m = missed.get(uid);
  if (m && m.until > Date.now() && m.n >= MISSES) throw new HttpError(429, 'Çok fazla yanlış ajans kodu denedin. Bir saat sonra tekrar dene.');
}
/** A wrong code (404) counts against the person. */
export function codeMiss(uid) {
  const now = Date.now();
  const m = missed.get(uid);
  if (!m || m.until <= now) missed.set(uid, { n: 1, until: now + 3600_000 });
  else m.n += 1;
}

export async function audit(c, actor, action, targetType, targetId, { before = null, after = null, reason = '', result = 'ok' } = {}) {
  await c.query('INSERT INTO agency_audit (actor_id, action, target_type, target_id, before, after, result, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [
    actor ?? null,
    action,
    targetType,
    String(targetId ?? ''),
    before === null ? null : JSON.stringify(before),
    after === null ? null : JSON.stringify(after),
    result,
    String(reason ?? '').slice(0, 300),
  ]);
}

export async function notice(c, agencyId, kind, title, body = '') {
  await c.query('INSERT INTO agency_notices (agency_id, kind, title, body) VALUES ($1,$2,$3,$4)', [agencyId, kind, title, body]);
}

// --- Access --------------------------------------------------------------------------------------------------
/**
 * What `u` may do: { admin, platform: Set, agency: Map<agencyId, Set>, bd: Set<agencyId> }. Admin accounts
 * (users.role = admin) hold every platform permission. Agency owners hold every agency permission on their
 * own agency; staff hold role + extra − denied. A BD sees the agencies assigned to them and their subs.
 */
export async function accessOf(c, u) {
  const admin = u.role === 'admin';
  const platform = new Set(admin ? Object.keys(PLATFORM_PERMS) : []);
  const agency = new Map();
  const rows = await c.query(
    `SELECT s.agency_id, s.extra, s.denied, coalesce(r.permissions, '{}') AS permissions
       FROM staff_assignments s LEFT JOIN staff_roles r ON r.id = s.role_id AND r.archived_at IS NULL
      WHERE s.user_id = $1 AND s.revoked_at IS NULL`,
    [u.id],
  );
  for (const row of rows.rows) {
    const denied = new Set(row.denied);
    const perms = [...row.permissions, ...row.extra].filter((p) => !denied.has(p));
    if (row.agency_id === null) perms.filter((p) => p in PLATFORM_PERMS).forEach((p) => platform.add(p));
    else agency.set(row.agency_id, new Set(perms.filter((p) => p in AGENCY_PERMS)));
  }
  const owned = await c.query("SELECT id FROM agencies WHERE owner_id = $1 AND status IN ('draft', 'pending', 'approved', 'suspended')", [u.id]);
  for (const row of owned.rows) agency.set(row.id, new Set(Object.keys(AGENCY_PERMS)));
  const bd = new Set();
  if (platform.has('bd.assigned') || platform.has('bd.reports')) {
    const r = await c.query(
      `SELECT a.id FROM bd_assignments b JOIN agencies a ON a.id = b.agency_id OR a.parent_id = b.agency_id
        WHERE b.bd_id = $1 AND b.ended_at IS NULL`,
      [u.id],
    );
    r.rows.forEach((x) => bd.add(x.id));
  }
  return { user: u, admin, platform, agency, bd, owned: new Set(owned.rows.map((x) => x.id)) };
}

/** Agency permissions `acc` holds on `agency` (a row with id, parent_id). */
export function permsOn(acc, agency, settings) {
  const out = new Set(acc.agency.get(agency.id) ?? []);
  // A parent agency looks into its sub-agencies (never acts in them); earnings only if the setting allows.
  // Only with parent_sees_subs on (subsHidden): by default a parent agency sees nothing inside its sub-agencies.
  const p = agency.parent_id && settings.parent_sees_subs && acc.agency.get(agency.parent_id);
  if (p && p.has('subagencies.view')) {
    out.add('subagencies.view');
    if (p.has('streamers.view')) out.add('streamers.view');
    if (p.has('reports.performance')) out.add('reports.performance');
    if (p.has('subagencies.earnings') && settings.parent_sees_sub_earnings) out.add('reports.commission');
  }
  if (acc.admin || acc.platform.has('agencies.view')) VIEW_PERMS.forEach((x) => out.add(x));
  else if (acc.bd.has(agency.id) && acc.platform.has('bd.assigned')) BD_VIEW_PERMS.forEach((x) => out.add(x));
  return out;
}

/**
 * Referans ajans gizliliği (owners, 22 Nov 2026): true when `acc` looks at `agency` as one of its own people (its
 * owner or staff) and parent_sees_subs is off, so its sub-agencies show by name only: no streamers, counts,
 * earnings or scores. The centre (agencies.view) and the agency's BD always see them.
 */
export function subsHidden(acc, agency, settings) {
  if (settings.parent_sees_subs) return false;
  return !(acc.admin || acc.platform.has('agencies.view') || (acc.bd.has(agency.id) && acc.platform.has('bd.assigned')));
}

/** How `acc` relates to `agency`, for the panel: owner, staff, parent, center, bd or null. */
export function viewerOf(acc, agency) {
  if (acc.owned.has(agency.id)) return 'owner';
  if (acc.agency.has(agency.id)) return 'staff';
  if (agency.parent_id && acc.agency.has(agency.parent_id)) return 'parent';
  if (acc.admin || acc.platform.has('agencies.view')) return 'center';
  if (acc.bd.has(agency.id)) return 'bd';
  return null;
}

/**
 * The 403 to throw for a refusal, put on record outside the caller's transaction (which the refusal rolls back), so
 * it stays. `c` the caller's client: inside a transaction core.mjs tx() writes it right after the rollback on the
 * same connection; a second pool connection taken here could wait forever once the pool is full (audit auth#1).
 */
export async function refusal(c, actor, action, targetType, targetId, message) {
  const e = new HttpError(403, message);
  const write = (q) => audit(q, actor, action, targetType, targetId, { result: 'denied' });
  if (c && c !== db && typeof c.release === 'function') e.afterRollback = write;
  else await write(db);
  return e;
}

/** Refuses (403) unless the platform permission is held; the refusal is audited. */
export async function needPlatform(c, acc, perm, target = '') {
  if (acc.admin || acc.platform.has(perm)) return;
  throw await refusal(c, acc.user.id, perm, 'platform', target, 'Bu işlem için merkez yönetim yetkisi gerekli');
}

/** Refuses (403) unless the agency permission is held on `agency`; the refusal is audited. */
export async function needAgency(c, acc, perm, agency, settings) {
  if (permsOn(acc, agency, settings).has(perm)) return;
  throw await refusal(c, acc.user.id, perm, 'agency', agency.id, 'Bu ajans için yetkin yok');
}

export async function agencyRow(c, id, lock = false) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(400, 'Geçersiz ajans');
  const r = await c.query(`SELECT * FROM agencies WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!r.rowCount) throw new HttpError(404, 'Ajans bulunamadı');
  return r.rows[0];
}

export async function agencyByCode(c, code) {
  const s = typeof code === 'string' ? code.trim().toUpperCase() : '';
  if (!JOIN_CODE.test(s)) throw new HttpError(400, 'Geçersiz ajans kodu');
  const r = await c.query('SELECT * FROM agencies WHERE code = $1', [s]);
  if (!r.rowCount) throw new HttpError(404, 'Bu kodla bir ajans yok');
  return r.rows[0];
}

// --- Dated lookups -------------------------------------------------------------------------------------------
/** The agency's parent at `t` (NULL = under the platform). Before its first record: the first record. */
export async function parentAt(c, agencyId, t) {
  let r = await c.query('SELECT parent_id FROM agency_parents WHERE agency_id = $1 AND valid_from <= $2 AND (valid_to IS NULL OR valid_to > $2) ORDER BY valid_from DESC, id DESC LIMIT 1', [agencyId, t]);
  if (!r.rowCount) r = await c.query('SELECT parent_id FROM agency_parents WHERE agency_id = $1 ORDER BY valid_from, id LIMIT 1', [agencyId]);
  return r.rows[0]?.parent_id ?? null;
}

/** The agency's own rate row in force at `t`. Before its first row: the first row. */
export async function rateAt(c, agencyId, t) {
  let r = await c.query('SELECT * FROM agency_rates WHERE agency_id = $1 AND effective_from <= $2 ORDER BY effective_from DESC, id DESC LIMIT 1', [agencyId, t]);
  if (!r.rowCount) r = await c.query('SELECT * FROM agency_rates WHERE agency_id = $1 ORDER BY effective_from, id LIMIT 1', [agencyId]);
  return r.rows[0] ?? null;
}

/** The parent's guaranteed minimum share under a tier: 0 if the setting turns it off at that tier or above. */
export function parentFloor(s, tierKey) {
  if (s.parent_zero.enabled) {
    const zi = s.tiers.findIndex((t) => t.key === s.parent_zero.tier);
    const ti = s.tiers.findIndex((t) => t.key === tierKey);
    if (zi >= 0 && ti >= zi) return 0;
  }
  return s.parent_min_rate;
}

/**
 * A top agency's rate (e4): the platform's top agency rate in force, unless the centre set this agency's rate
 * by hand (its latest row is 'manual'). Never above the pool cap. A sub-agency that became independent gets an
 * 'independence' row, so it follows the setting like any top agency.
 */
export const topRate = (row, s) => Math.min(row?.source === 'manual' ? e4(row.rate) : e4(s.top_rate), e4(s.pool_cap));

/**
 * Effective rates along a chain [streamer's agency, its parent, …, top] at time t. The top agency's rate is
 * capped by the pool; each lower agency's by its parent's effective rate minus the parent's floor. So the
 * total can never pass the pool cap, whatever is stored. Returns e4 integers and the rate rows used.
 */
export async function effectiveChain(c, chain, t, s) {
  const rows = [];
  for (const id of chain) rows.push(await rateAt(c, id, t));
  const n = chain.length;
  const eff = new Array(n);
  const cap = e4(s.pool_cap);
  eff[n - 1] = topRate(rows[n - 1], s);
  for (let i = n - 2; i >= 0; i--) {
    const own = rows[i] ? e4(rows[i].rate) : 0;
    const floor = rows[i] ? e4(rows[i].parent_floor) : 0;
    eff[i] = Math.max(0, Math.min(own, eff[i + 1] - floor));
  }
  return { eff, rows, cap };
}

export async function chainAt(c, agencyId, t) {
  const chain = [agencyId];
  while (chain.length < 6) {
    const p = await parentAt(c, chain.at(-1), t);
    if (!p || chain.includes(p)) break;
    chain.push(p);
  }
  return chain;
}

// --- Commission engine ---------------------------------------------------------------------------------------
/**
 * Computes the commission of one income event, once. The event's moment decides everything: the streamer's
 * agency then, the parent then, each rate in force then, the pool cap then. Writes the commission record, one
 * ledger row per agency share and the BD's separate row; marks the event done. Returns the record or null.
 */
export async function calcEvent(c, eventId, { nowait = false } = {}) {
  const er = await c.query("SELECT * FROM income_events WHERE id = $1 AND calc_status = 'pending' FOR UPDATE SKIP LOCKED", [eventId]);
  if (!er.rowCount) return null;
  const ev = er.rows[0];
  const t = new Date(ev.occurred_at);
  const { values: s, ids } = await settingsAt(c, t);
  const done = (status) => c.query('UPDATE income_events SET calc_status = $2 WHERE id = $1', [ev.id, status]);
  const link = await c.query('SELECT agency_id, joined_at, invited_by FROM agency_streamers WHERE streamer_id = $1 AND joined_at <= $2 AND (ended_at IS NULL OR ended_at > $2) ORDER BY joined_at DESC LIMIT 1', [ev.streamer_id, t]);
  if (!link.rowCount) return (await done('no_agency'), null);
  // A type added after the settings were stored counts as its default.
  if (!(s.income_types[ev.source_type] ?? DEFAULTS.income_types[ev.source_type])) return (await done('excluded'), null);
  // No agency commission through a man's account (streamer_policy.women_only).
  if (s.streamer_policy.women_only) {
    const g = await c.query('SELECT gender FROM users WHERE id = $1', [ev.streamer_id]);
    if (g.rows[0]?.gender === 'Erkek') return (await done('excluded'), null);
  }

  // Ajans seviyeleri (owners, 24 Nov 2026; agency-level-rules.mjs): only the streamer's own agency earns; a parent
  // gets no difference. The rate is level 0's for now; when the week closes (agency-levels.mjs settleLevels) the
  // level the agency reached adds the rest in one row. A new agency (its first weeks) has its fixed level at once,
  // and a week already closed (a late calculation) its settled rate: neither is touched again.
  const chain = [link.rows[0].agency_id];
  // The agency's place in the tree then: kept on the record for reports and the BD, not for any share.
  const tree = await chainAt(c, chain[0], t);
  const lv = s.weekly_levels;
  const ag = (await c.query('SELECT approved_at, created_at FROM agencies WHERE id = $1', [chain[0]])).rows[0];
  const week = weekStartOf(t);
  let ownRate;
  let levelWeek = null;
  const settled = await c.query('SELECT rate FROM agency_level_weeks WHERE agency_id = $1 AND week_start = $2', [chain[0], week]);
  if (settled.rowCount) ownRate = e4(settled.rows[0].rate);
  else if (isNewAgency(ag.approved_at ?? ag.created_at, t, lv)) ownRate = e4(lv.levels.find((l) => l.key === lv.new_level)?.rate ?? lv.levels[0].rate);
  else {
    ownRate = e4(lv.levels[0].rate);
    levelWeek = week;
  }
  const eff = [ownRate];
  const cap = Math.max(ownRate, e4(lv.levels.at(-1).rate));
  const base = Number(ev.diamonds);
  const n = 1;
  const shares = [{ agency: chain[0], kind: 'direct', rate: ownRate, amount: base * ownRate }];
  const penalty = 0;

  // Transition commission: a former parent keeps a share of an independent agency's own streamers for a set time.
  let transition = null;
  if (tree.length === 1) {
    const tr = await c.query(
      `SELECT * FROM agency_transitions WHERE agency_id = $1 AND starts_at <= $2 AND ends_at > $2
          AND (scope = 'all' OR $3::timestamptz <= starts_at) AND (cardinality(income_types) = 0 OR $4 = ANY(income_types))
        ORDER BY id DESC LIMIT 1`,
      [chain[0], t, link.rows[0].joined_at, ev.source_type],
    );
    if (tr.rowCount) {
      const r = Math.min(e4(tr.rows[0].rate), shares[0].rate);
      if (r > 0) {
        transition = { row: tr.rows[0], rate: r };
        shares[0].amount -= base * r;
        shares[0].rate -= r;
        shares.push({ agency: tr.rows[0].old_parent_id, kind: 'transition', rate: r, amount: base * r });
      }
    }
  }

  // Agency assistant: the share of the streamer's own agency (after a transition share) splits with the assistant
  // who brought the streamer, at the assistant's share in force then. Rounded toward zero in 1/10,000 diamond, so
  // the owner keeps the fraction and a refund takes back exactly what the gift gave.
  let split = null;
  if (link.rows[0].invited_by && shares[0].amount !== 0) {
    const a = await assistantAt(c, chain[0], link.rows[0].invited_by, t);
    const amount = a ? Math.trunc((shares[0].amount * a.pct) / 100) : 0;
    if (amount !== 0) split = { ...a, basis: shares[0].amount, amount, rate: Math.round((shares[0].rate * a.pct) / 100) };
  }

  const total = base * (eff[n - 1] - penalty);
  let period = periodOf(t, s.commission_period);
  if (await isClosed(c, period)) period = periodOf(new Date(), s.commission_period);
  const version = `lv#${ids.weekly_levels ?? 0}${levelWeek ? `|w${levelWeek}` : ''}${transition ? `|t#${transition.row.id}` : ''}`;
  const parentAmount = shares.filter((x) => x.kind === 'difference').reduce((a, x) => a + x.amount, 0);
  const ins = await c.query(
    `INSERT INTO agency_commissions (income_event_id, txn, streamer_id, agency_id, parent_agency_id, top_agency_id, chain, base_diamonds, income_type,
       pool_cap, total_rate, agency_rate, parent_rate, transition_rate, agency_amount, parent_amount, transition_amount, usd, period, rule_version, occurred_at, assistant_amount, penalty_rate, level_week)
     -- txn AKM-<event>; an income computed again for another agency (POST reclaim) AKM-<event>-2, -3, …
     VALUES ($1, $2 || (SELECT CASE WHEN count(*) = 0 THEN '' ELSE '-' || (count(*) + 1) END FROM agency_commissions WHERE income_event_id = $1), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::numeric / ${diamondsPerUsd()}, $19, $20, $21, $22, $23, $24)
     ON CONFLICT (income_event_id) WHERE reclaimed_at IS NULL DO NOTHING RETURNING *`,
    [
      ev.id,
      `AKM-${ev.id}`,
      ev.streamer_id,
      chain[0],
      tree.length > 1 ? tree[1] : null,
      tree.at(-1),
      tree,
      base,
      ev.source_type,
      fmt4(cap),
      fmt4(eff[n - 1] - penalty),
      fmt4(shares[0].rate),
      fmt4(eff[n - 1] - eff[0]),
      fmt4(transition?.rate ?? 0),
      fmt4(shares[0].amount),
      fmt4(parentAmount),
      fmt4(transition ? base * transition.rate : 0),
      fmt4(total),
      period,
      version,
      t,
      fmt4(split?.amount ?? 0),
      fmt4(penalty),
      levelWeek,
    ],
  );
  if (!ins.rowCount) return (await done('done'), null);
  const com = ins.rows[0];
  for (const sh of shares) {
    if (sh.amount === 0) continue;
    await c.query('INSERT INTO agency_ledger (agency_id, kind, amount, rate, commission_id, period) VALUES ($1,$2,$3,$4,$5,$6)', [sh.agency, sh.kind, fmt4(sh.amount), fmt4(sh.rate), com.id, period]);
  }
  if (split) await bookAssistantShare(c, { commissionId: com.id, agencyId: chain[0], streamerId: ev.streamer_id, period, a: split, nowait });
  // BD: the agency's responsible BD then (the streamer's agency first, else the closest ancestor). A separate
  // item paid by the platform; the agency shares above are untouched.
  const bd = await c.query('SELECT bd_id, agency_id FROM bd_assignments WHERE agency_id = ANY($1) AND assigned_at <= $2 AND (ended_at IS NULL OR ended_at > $2)', [tree, t]);
  if (bd.rowCount && s.bd_policy.rate > 0) {
    const pick = bd.rows.sort((a, b) => tree.indexOf(a.agency_id) - tree.indexOf(b.agency_id))[0];
    const basis = s.bd_policy.basis === 'base' ? base * 1e4 : s.bd_policy.basis === 'pool' ? total : base * 1e4 + total;
    const amount = Math.round((basis * e4(s.bd_policy.rate)) / 1e4);
    if (amount !== 0)
      await c.query('INSERT INTO bd_ledger (bd_id, agency_id, commission_id, basis, rate, amount, period) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [
        pick.bd_id,
        pick.agency_id,
        com.id,
        fmt4(basis),
        fmt4(e4(s.bd_policy.rate)),
        fmt4(amount),
        period,
      ]);
  }
  await done('done');
  return com;
}

/**
 * Records a streamer income and computes its commission in the caller's transaction. The calculation runs in
 * a savepoint: if it fails the income stays 'pending' for the background job, and the gift itself goes through.
 */
export async function recordIncome(c, streamerId, type, sourceRef, diamonds, occurredAt = null) {
  // Everything inside one savepoint: a failure here never undoes the caller's work (a gift stays sent);
  // the background job picks a missing gift event or an uncalculated one up again.
  await c.query('SAVEPOINT agency_income');
  try {
    const r = await c.query(
      'INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at) VALUES ($1,$2,$3,$4, coalesce($5::timestamptz, now())) ON CONFLICT (source_ref) DO NOTHING RETURNING id',
      [streamerId, type, sourceRef, diamonds, occurredAt],
    );
    await c.query('RELEASE SAVEPOINT agency_income');
    if (!r.rowCount) return null;
    // The event is kept even when its commission fails; calcPending retries it. The assistant's account is not waited
    // for here (nowait): the caller's transaction already holds its own people, so waiting for a third account out of
    // their order could deadlock with that account's own money action; a busy one leaves this commission to the job.
    // A gift locks the assistant with its people (gifts.mjs), so its commission is never left.
    await c.query('SAVEPOINT agency_calc');
    try {
      const com = await calcEvent(c, r.rows[0].id, { nowait: true });
      await c.query('RELEASE SAVEPOINT agency_calc');
      return com;
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT agency_calc');
      console.error('agency commission deferred', r.rows[0].id, String(e?.message ?? e).slice(0, 200));
      return null;
    }
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT agency_income');
    console.error('agency income deferred', sourceRef, String(e?.message ?? e).slice(0, 200));
    return null;
  }
}

// --- Agency assistant (docs/AJANS_ASISTANI.md) ------------------------------------------------------------------
/**
 * The assistant `userId` of agency `agencyId` at time `t`, with the share then: { id, userId, name, pct }, or
 * null. Only while the assignment runs and the person is still one of the agency's own (a streamer of it or on
 * its team): an assistant who left the agency gets nothing from then on, as one the owner removed.
 */
export async function assistantAt(c, agencyId, userId, t) {
  const r = await c.query(
    `SELECT a.id, a.user_id, u.name,
            (SELECT s.streamer_pct FROM agency_assistant_shares s WHERE s.assistant_id = a.id AND s.effective_from <= $3
              ORDER BY s.effective_from DESC, s.id DESC LIMIT 1) AS pct
       FROM agency_assistants a JOIN users u ON u.id = a.user_id
      WHERE a.agency_id = $1 AND a.user_id = $2 AND a.accepted_at IS NOT NULL AND a.assigned_at <= $3 AND (a.ended_at IS NULL OR a.ended_at > $3)
        AND (EXISTS (SELECT 1 FROM agency_streamers m WHERE m.streamer_id = a.user_id AND m.agency_id = a.agency_id AND m.joined_at <= $3 AND (m.ended_at IS NULL OR m.ended_at > $3))
          OR EXISTS (SELECT 1 FROM staff_assignments s WHERE s.user_id = a.user_id AND s.agency_id = a.agency_id AND s.granted_at <= $3 AND (s.revoked_at IS NULL OR s.revoked_at > $3)))
      ORDER BY a.assigned_at DESC LIMIT 1`,
    [agencyId, userId, t],
  );
  if (!r.rowCount) return null;
  return { id: Number(r.rows[0].id), userId: r.rows[0].user_id, name: r.rows[0].name, pct: Number(r.rows[0].pct ?? 0) };
}

export const ASSISTANT_REASON = 'Ajans asistanı payı';
export const ASSISTANT_BACK_REASON = 'Ajans asistanı payı geri alındı';

/**
 * The assistant whose share a commission of `streamerId`'s income now pays (calcEvent: who brought her, an assistant
 * of her agency), to lock with the other people of a money action in id order (gifts.mjs, send-locks.mjs): settleAssistant
 * then finds the row already held. Null when there is none.
 */
export async function assistantToLock(c, streamerId) {
  const r = await c.query(
    `SELECT s.invited_by FROM agency_streamers s
      WHERE s.streamer_id = $1 AND s.ended_at IS NULL AND s.invited_by IS NOT NULL AND s.invited_by <> s.streamer_id
        AND EXISTS (SELECT 1 FROM agency_assistants a WHERE a.agency_id = s.agency_id AND a.user_id = s.invited_by AND a.accepted_at IS NOT NULL AND a.ended_at IS NULL)
      ORDER BY s.joined_at DESC LIMIT 1`,
    [streamerId],
  );
  return r.rows[0]?.invited_by ?? null;
}

/**
 * Moves `amount` (1/10,000 diamond, signed) into the assistant's account and settles the wallet: whole diamonds
 * go in (locked as store-coin gift diamonds are, wallet.mjs LOCK_HOURS.store) once the exact total reaches them; a
 * negative amount takes whole diamonds back, as far as the balance goes (the rest is owed and later shares pay it
 * first). Returns the whole diamonds that moved (+ in, − out). The account row is locked first, so two splits for
 * the same assistant at once can't both count the same fraction: FOR NO KEY UPDATE, as a gift locks its people
 * (send-locks.mjs), so a row the caller already holds that way needs nothing more. `nowait`: a row another
 * transaction holds fails at once (55P03) instead of being waited for (recordIncome).
 *
 * Taking back: the assistant's own shares still locked go first, and their locks with them (newest first), then
 * diamonds that may leave. Diamonds locked by someone's gift stay where they are: they answer that gift's store
 * refund (jeton.mjs). So the locks never count more diamonds than the account has (money-check.mjs `locks`).
 */
export async function settleAssistant(c, userId, amount, ref, detail, { nowait = false } = {}) {
  await c.query(`SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE${nowait ? ' NOWAIT' : ''}`, [userId]);
  const r = await c.query('SELECT coalesce(sum(amount), 0) AS exact, coalesce(sum(wallet), 0) AS wallet FROM agency_assistant_ledger WHERE user_id = $1', [userId]);
  const target = Math.floor((e4(r.rows[0].exact) + amount) / 1e4);
  const delta = target - Number(r.rows[0].wallet);
  if (delta > 0) {
    await move(c, userId, 'diamond', delta, ASSISTANT_REASON, ref, null, { channel: 'asistan', detail });
    await c.query("INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, ref) VALUES ($1, $2, 'asistan', now() + make_interval(hours => $3::int), $4)", [userId, delta, LOCK_HOURS.store, ref]);
    return delta;
  }
  if (delta < 0) {
    const s = await diamondState(c, userId);
    const own = (
      await c.query("SELECT id, amount, unlock_at, ref FROM diamond_locks WHERE user_id = $1 AND channel = 'asistan' AND status = 'active' AND unlock_at > now() ORDER BY unlock_at DESC, id DESC", [userId])
    ).rows;
    const ownLocked = Math.min(s.locked, own.reduce((n, k) => n + Number(k.amount), 0));
    const take = Math.min(-delta, s.withdrawable + ownLocked);
    let release = Math.min(take, ownLocked);
    for (const k of own) {
      if (release <= 0) break;
      const amount = Number(k.amount);
      await c.query("UPDATE diamond_locks SET status = 'reversed' WHERE id = $1", [k.id]);
      // Part of a lock goes: the rest stays locked until the same time.
      if (amount > release) await c.query("INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, ref) VALUES ($1, $2, 'asistan', $3, $4)", [userId, amount - release, k.unlock_at, k.ref]);
      release -= Math.min(amount, release);
    }
    if (take > 0) await move(c, userId, 'diamond', -take, ASSISTANT_BACK_REASON, ref, null, { channel: 'asistan', detail });
    return -take;
  }
  return 0;
}

/** In calcEvent's transaction: the owner's 'assistant' row (the share out of the agency's commission) and the assistant's side. */
async function bookAssistantShare(c, { commissionId, agencyId, streamerId, period, a, nowait = false }) {
  const own = await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, commission_id, period, note) VALUES ($1, 'assistant', $2, $3, $4, $5, $6) RETURNING id", [
    agencyId,
    fmt4(-a.amount),
    fmt4(a.rate),
    commissionId,
    period,
    `Asistan payı %${a.pct} · ${a.name}`.slice(0, 200),
  ]);
  const wallet = await settleAssistant(c, a.userId, a.amount, `asistan:k${commissionId}`, { commission: Number(commissionId), agency: agencyId }, { nowait });
  await c.query(
    `INSERT INTO agency_assistant_ledger (assistant_id, user_id, agency_id, commission_id, agency_ledger_id, streamer_id, basis, pct, amount, wallet, period)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [a.id, a.userId, agencyId, commissionId, own.rows[0].id, streamerId, fmt4(a.basis), a.pct, fmt4(a.amount), wallet, period],
  );
}

/**
 * The centre reverses a commission (agency-admin.mjs commissions/reverse): the assistant's share of it comes back
 * the same way. `reversals` maps each reversed agency_ledger row id to its reversal row id; `ledgerIds`, the agency
 * rows reversed with it, brings back the assistant rows written on them too (a late income's level correction,
 * agency-levels.mjs lateFixPrefix). Once per share.
 */
export async function reverseAssistantShares(c, commissionId, period, reversals, ledgerIds = []) {
  const r = await c.query(
    `SELECT l.* FROM agency_assistant_ledger l
      WHERE (l.commission_id = $1 OR (l.agency_ledger_id = ANY($2::bigint[]) AND l.reverses IS NULL))
        AND NOT EXISTS (SELECT 1 FROM agency_assistant_ledger x WHERE x.reverses = l.id) ORDER BY l.id FOR UPDATE`,
    [commissionId, ledgerIds],
  );
  for (const row of r.rows) {
    const amount = -e4(row.amount);
    const wallet = await settleAssistant(c, row.user_id, amount, `asistan:x${row.id}`, { commission: Number(commissionId), reverses: Number(row.id) });
    await c.query(
      `INSERT INTO agency_assistant_ledger (assistant_id, user_id, agency_id, commission_id, agency_ledger_id, reverses, streamer_id, basis, pct, amount, wallet, period)
       VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [row.assistant_id, row.user_id, row.agency_id, reversals.get(Number(row.agency_ledger_id)) ?? null, row.id, row.streamer_id, fmt4(-e4(row.basis)), row.pct, fmt4(amount), wallet, period],
    );
  }
  return r.rowCount;
}

// --- Ledger status -------------------------------------------------------------------------------------------
export const PAYOUT_LABEL = { pending: 'Onay bekliyor', ready: 'Ödemeye hazır', paid: 'Ödendi', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
/** A ledger row's payout state: Hesaplanıyor (open period), Kazanıldı (closed), or its payout's state. */
export const rowStatus = (row) => (row.payout_status ? row.payout_status : row.closed ? 'earned' : 'calculating');
export const STATUS_LABEL = { calculating: 'Hesaplanıyor', earned: 'Kazanıldı', ...PAYOUT_LABEL };

/** Totals of an agency's account: earned (all rows), paid, in payout, available (closed, unclaimed), calculating. */
/**
 * Agency `agencyId`'s money in diamonds. A fine and its cancel (penalty_id, migration 215) count in `available` at once,
 * whatever their period: below zero, nothing can be withdrawn until earnings cover it. `penalties`: fines net of cancels.
 */
export async function balances(c, agencyId) {
  const r = await c.query(
    `SELECT coalesce(sum(l.amount), 0) AS earned,
            coalesce(sum(l.amount) FILTER (WHERE p.status = 'paid'), 0) AS paid,
            coalesce(sum(l.amount) FILTER (WHERE p.status IN ('pending', 'ready')), 0) AS in_payout,
            coalesce(sum(l.amount) FILTER (WHERE l.payout_id IS NULL AND (ap.period IS NOT NULL OR l.penalty_id IS NOT NULL)), 0) AS available,
            coalesce(sum(l.amount) FILTER (WHERE l.payout_id IS NULL AND ap.period IS NULL AND l.penalty_id IS NULL), 0) AS calculating,
            coalesce(sum(l.amount) FILTER (WHERE l.penalty_id IS NOT NULL), 0) AS penalties,
            coalesce(sum(l.amount) FILTER (WHERE l.kind = 'direct'), 0) AS direct,
            coalesce(sum(l.amount) FILTER (WHERE l.kind = 'difference'), 0) AS difference,
            coalesce(sum(l.amount) FILTER (WHERE l.kind = 'transition'), 0) AS transition,
            coalesce(sum(l.amount) FILTER (WHERE l.kind = 'assistant'), 0) AS assistant
       FROM agency_ledger l LEFT JOIN agency_payouts p ON p.id = l.payout_id LEFT JOIN agency_periods ap ON ap.period = l.period
      WHERE l.agency_id = $1`,
    [agencyId],
  );
  const x = r.rows[0];
  const out = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, d4(v)]));
  out.pending = d4(out.earned - out.paid);
  return out;
}

/**
 * SQL: the ids of agency `$n`'s commissions the centre reversed (agency-admin.mjs commissions/reverse writes a
 * 'reversal' row for each of their ledger rows): they count for no weekly level, and get no level difference.
 */
export const reversedCommissionsSql = (agencyParam) =>
  `SELECT l.commission_id FROM agency_ledger r JOIN agency_ledger l ON l.id = r.reverses
    WHERE r.agency_id = ${agencyParam} AND r.reverses IS NOT NULL AND l.commission_id IS NOT NULL`;

/**
 * The week's numbers of agency `agencyId` in [from, to): its streamers' diamonds and how many earned `least`. A
 * commission the centre reversed counts for nothing.
 */
export async function weekNumbers(c, agencyId, from, to, least) {
  const r = await c.query(
    `SELECT coalesce(sum(n), 0) AS base, count(*) FILTER (WHERE n >= $4)::int AS active
       FROM (SELECT streamer_id, sum(base_diamonds) AS n FROM agency_commissions
              WHERE reclaimed_at IS NULL AND agency_id = $1 AND occurred_at >= $2 AND occurred_at < $3 AND id NOT IN (${reversedCommissionsSql('$1')})
              GROUP BY streamer_id) x`,
    [agencyId, from, to, least],
  );
  return { base: Number(r.rows[0].base), active: r.rows[0].active };
}

/**
 * weekNumbers of many agencies in one statement, for the lists (Ajans merkezi's tree, the finance panel's roster,
 * Ajans seviyeleri, a parent's sub-agencies): Map agency id → { base, active }, every id given (0 and 0 without
 * commissions in [from, to)). The same numbers as weekNumbers: a commission taken back for another agency (reclaimed_at,
 * POST reclaim) and its reversed commissions, as (agency, commission) pairs, left out at once. One statement per
 * agency before (Dec 2026, 1000 agencies with 200,000 commissions in the week): the roster took 1.2 s instead of
 * 0.5 s, Ajans seviyeleri 1.4 s instead of 0.9 s. Planned per call: the list is a few agencies or all of them.
 */
export async function weekNumbersMany(c, ids, from, to, least) {
  const out = new Map(ids.map((id) => [id, { base: 0, active: 0 }]));
  if (!ids.length) return out;
  const r = await c.query(
    `${PLAN_PER_CALL} SELECT agency_id, coalesce(sum(n), 0) AS base, count(*) FILTER (WHERE n >= $4)::int AS active
       FROM (SELECT k.agency_id, k.streamer_id, sum(k.base_diamonds) AS n FROM agency_commissions k
              WHERE k.reclaimed_at IS NULL AND k.agency_id = ANY($1::uuid[]) AND k.occurred_at >= $2 AND k.occurred_at < $3
                AND (k.agency_id, k.id) NOT IN (SELECT r.agency_id, l.commission_id FROM agency_ledger r JOIN agency_ledger l ON l.id = r.reverses
                                                 WHERE r.agency_id = ANY($1::uuid[]) AND r.reverses IS NOT NULL AND l.commission_id IS NOT NULL)
              GROUP BY k.agency_id, k.streamer_id) x
      GROUP BY agency_id`,
    [ids, from, to, least],
  );
  for (const x of r.rows) out.set(x.agency_id, { base: Number(x.base), active: x.active });
  return out;
}

/** The level of an agency (a row of agencies) with the week's numbers so far `nums` (weekLevel, rateViews). */
const levelNow = (agency, nums, lv) => levelFor({ ...nums, isNew: isNewAgency(agency.approved_at ?? agency.created_at, new Date(), lv) }, lv).level;

/**
 * The level agency `agency` stands at this week so far (a new agency's fixed one): the one source of the week's rate
 * for the panels (rateView) and the streamer's own answer (agency-levels.mjs memberCommission).
 */
export async function weekLevel(c, agency, s) {
  const lv = s.weekly_levels;
  const { from, to } = weekBounds(weekStartOf());
  const nums = await weekNumbers(c, agency.id, from, to, lv.active_usd * diamondsPerUsd());
  return levelNow(agency, nums, lv);
}

const rateOf = (level, lv) => ({ rate: level.rate, parentShare: 0, total: level.rate, poolCap: lv.levels.at(-1).rate, upcoming: null });

/**
 * The agency's rate this week for panels (Ajans seviyeleri): the level it would get if the week ended now (a new
 * agency's fixed one). No parent share any more; the old fields stay for older apps (parentShare 0, the pool the
 * top level's rate, no announced change).
 */
export async function rateView(c, agency, s) {
  return rateOf(await weekLevel(c, agency, s), s.weekly_levels);
}

/** rateView of many agencies (rows of agencies) in one statement (weekNumbersMany): Map agency id → the same view. */
export async function rateViews(c, agencies, s) {
  const lv = s.weekly_levels;
  const { from, to } = weekBounds(weekStartOf());
  const nums = await weekNumbersMany(c, agencies.map((a) => a.id), from, to, lv.active_usd * diamondsPerUsd());
  return new Map(agencies.map((a) => [a.id, rateOf(levelNow(a, nums.get(a.id), lv), lv)]));
}

/** The rate a sub-agency gets in a tier, within the pool and its parent's current rate minus the floor. */
export async function tierRate(c, parentId, tierKey, s) {
  const tier = s.tiers.find((t) => t.key === tierKey) ?? s.tiers[0];
  const floor = parentFloor(s, tier.key);
  // The parent's rate as it applies now (a sub of a sub would be capped by its own parent: not in v1).
  const parentRate = parentId ? topRate(await rateAt(c, parentId, new Date()), s) : e4(s.pool_cap);
  return { rate: Math.max(0, Math.min(e4(tier.sub_rate), parentRate - e4(floor))) / 1e4, floor, tier };
}

export const tierName = (s, key) => s.tiers.find((t) => t.key === key)?.name ?? key ?? null;
