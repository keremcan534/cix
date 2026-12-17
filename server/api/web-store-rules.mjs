// Web mağazası (docs/WEB_MAGAZA.md): the rules that need no database, so the tests can run them directly. The store's
// settings (their defaults, bounds and the check of a change), a package's check, the risk score of an order, money
// in kuruş and the small helpers the pages share. web-store.mjs keeps the settings in store_settings and applies
// these.
import crypto from 'node:crypto';

/** A refusal of a settings or package change; the routes answer it as a 400 with the Turkish reason. */
export class RuleError extends Error {}
const bad = (msg) => {
  throw new RuleError(msg);
};

/**
 * The store's settings as they are until staff save something (store_settings.value holds only what was changed).
 * Everything that lets money in starts closed: the store (`enabled`), WhatsApp links and the apps' card option.
 * Limits are per account in kuruş (100 kuruş = 1 TL), over rolling windows (24 hours, 30 days).
 */
export const DEFAULT_SETTINGS = Object.freeze({
  // The store takes orders only while this is on (and a provider can take payments).
  enabled: false,
  // Acil durdurma: no new order; a payment that still arrives is held for staff, never credited on its own.
  emergencyStop: false,
  // The provider new orders go to (payments/index.mjs), and providers staff switched off.
  provider: 'mock',
  providersOff: [],
  limits: Object.freeze({
    orderMaxKurus: 200_000,
    dailyKurus: 500_000,
    monthlyKurus: 2_000_000,
    newAccountDays: 7,
    newAccountDailyKurus: 100_000,
    ordersPerHour: 5,
    openOrdersMax: 3,
    ipOrdersPerHour: 20,
    failedPerDay: 5,
    globalDailyKurus: 0,
    // KYC: buying more than this in 30 days needs an approved ID check (verify.mjs, Ben › Kimlik Doğrulamam). 0: off.
    kycMonthlyKurus: 1_000_000,
  }),
  // Risk score (riskOf): at holdScore a paid order waits for staff; at blockScore no order is opened.
  risk: Object.freeze({ holdScore: 50, blockScore: 80 }),
  minAge: 18,
  requireBirthDate: true,
  // Countries (ISO 3166 alpha-2) an account's profile country and the card's country (when the provider says) may be.
  countries: Object.freeze(['TR']),
  orderTtlMin: 30,
  // Elle işlemler (refund, release, credit, chargeback, close) need a second staff member.
  twoPerson: true,
  // WhatsApp: per-package share links on the pages and in the panel; the catalog only after Meta's approval.
  whatsapp: Object.freeze({ links: false, catalog: false, number: '' }),
  // Jeton Yükle's "Kredi kartı ile satın al" (app/src/app/cuzdan): the Android app offers the store next to Google Play
  // only while this is on, and only where Google Play's billing choice program says it may on that phone (Türkiye from
  // 31 Dec 2026, after the app is enrolled in Play Console). Off, the app shows and has nothing of the store
  // (app/tests/web-store-link.test.ts). Turning it on is a risky change: the reason and a confirm (docs/WEB_MAGAZA.md).
  appLinks: false,
  company: Object.freeze({ name: '', address: '', taxOffice: '', taxNo: '', mersis: '', email: '', phone: '', kep: '', etbis: '' }),
  // Sentences that may need the provider's or a lawyer's approval (a bank's or provider's name, "3D Secure", a
  // licence): empty means the page shows nothing of its own.
  texts: Object.freeze({
    providerName: '',
    paymentNoteTr: '',
    paymentNoteEn: '',
    bankNoteTr: '',
    bankNoteEn: '',
  }),
  // Legal pages (web-store-legal.mjs): their version (an order keeps the one accepted) and whether a lawyer approved
  // them (a record only: the pages show no draft notice, the owners' choice of 9 Dec 2026).
  legal: Object.freeze({ version: '2026-12-08', approved: false }),
  // "Daha fazla satın al" (owners, 17 Dec 2026): an amount the buyer types, above the packages. The price is
  // per1000Kurus for 1.000 jeton (Google Play's 0,253 TL a jeton); an order of more than bonusOverCoins gets
  // bonusPercent extra (floor). The largest amount is the single-order limit (limits.orderMaxKurus).
  custom: Object.freeze({ enabled: true, per1000Kurus: 25_300, minCoins: 100_001, bonusOverCoins: 100_000, bonusPercent: 5 }),
});

/** The package code a custom-amount order carries (no store_packages row; packageOf refuses the code). */
export const CUSTOM_CODE = 'custom';
/** Bounds of the custom-amount settings. per1000Kurus at most 10.000 TL, so coins × price stays a safe integer. */
const CUSTOM_BOUNDS = { per1000Kurus: [100, 1_000_000], minCoins: [1, 100_000_000], bonusOverCoins: [0, 100_000_000], bonusPercent: [0, 50] };

/** Number fields: [min, max]. */
const LIMIT_BOUNDS = {
  orderMaxKurus: [100, 100_000_000_00],
  dailyKurus: [100, 1_000_000_000_00],
  monthlyKurus: [100, 1_000_000_000_00],
  newAccountDays: [0, 365],
  newAccountDailyKurus: [100, 1_000_000_000_00],
  ordersPerHour: [1, 100],
  openOrdersMax: [1, 20],
  ipOrdersPerHour: [1, 10_000],
  failedPerDay: [1, 100],
  globalDailyKurus: [0, 1_000_000_000_000_00],
  kycMonthlyKurus: [0, 1_000_000_000_00],
};
const COMPANY_MAX = { name: 120, address: 300, taxOffice: 80, taxNo: 20, mersis: 20, email: 120, phone: 30, kep: 120, etbis: 60 };
const TEXT_MAX = { providerName: 60, paymentNoteTr: 300, paymentNoteEn: 300, bankNoteTr: 300, bankNoteEn: 300 };
const PROVIDER = /^[a-z0-9_-]{1,30}$/;
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const intIn = (v, [lo, hi], label) => (Number.isSafeInteger(v) && v >= lo && v <= hi ? v : bad(`${label} ${lo} ile ${hi} arasında tam sayı olmalı`));
const boolOf = (v, label) => (typeof v === 'boolean' ? v : bad(`${label} açık ya da kapalı olmalı`));
const textOf = (v, max, label) => {
  if (typeof v !== 'string') bad(`${label} yazı olmalı`);
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s.length <= max ? s : bad(`${label} en çok ${max} karakter olmalı`);
};

/**
 * The settings in force: the defaults with what was saved on top. A stored value this version can't read (an old
 * key, a broken type) is left out and the default stands, so a bad row never opens or breaks the store.
 */
export function settingsOf(stored = {}) {
  const s = isPlain(stored) ? stored : {};
  const pick = (fn, fallback) => {
    try {
      return fn();
    } catch {
      return fallback;
    }
  };
  const d = DEFAULT_SETTINGS;
  const out = {
    enabled: pick(() => boolOf(s.enabled, ''), d.enabled),
    emergencyStop: pick(() => boolOf(s.emergencyStop, ''), d.emergencyStop),
    provider: pick(() => (typeof s.provider === 'string' && PROVIDER.test(s.provider) ? s.provider : bad('')), d.provider),
    providersOff: pick(() => providerList(s.providersOff), [...d.providersOff]),
    limits: {},
    risk: {},
    minAge: pick(() => intIn(s.minAge, [18, 99], ''), d.minAge),
    requireBirthDate: pick(() => boolOf(s.requireBirthDate, ''), d.requireBirthDate),
    countries: pick(() => countryList(s.countries), [...d.countries]),
    orderTtlMin: pick(() => intIn(s.orderTtlMin, [5, 24 * 60], ''), d.orderTtlMin),
    twoPerson: pick(() => boolOf(s.twoPerson, ''), d.twoPerson),
    whatsapp: {
      links: pick(() => boolOf(s.whatsapp.links, ''), d.whatsapp.links),
      catalog: pick(() => boolOf(s.whatsapp.catalog, ''), d.whatsapp.catalog),
      number: pick(() => phoneOf(s.whatsapp.number), d.whatsapp.number),
    },
    appLinks: pick(() => boolOf(s.appLinks, ''), d.appLinks),
    company: {},
    texts: {},
    legal: {
      version: pick(() => versionOf(s.legal.version), d.legal.version),
      approved: pick(() => boolOf(s.legal.approved, ''), d.legal.approved),
    },
    custom: { enabled: pick(() => boolOf(s.custom.enabled, ''), d.custom.enabled) },
  };
  for (const [k, b] of Object.entries(CUSTOM_BOUNDS)) out.custom[k] = pick(() => intIn(s.custom[k], b, ''), d.custom[k]);
  for (const [k, b] of Object.entries(LIMIT_BOUNDS)) out.limits[k] = pick(() => intIn(s.limits[k], b, ''), d.limits[k]);
  out.risk.holdScore = pick(() => intIn(s.risk.holdScore, [1, 1000], ''), d.risk.holdScore);
  out.risk.blockScore = pick(() => intIn(s.risk.blockScore, [1, 1000], ''), d.risk.blockScore);
  for (const [k, max] of Object.entries(COMPANY_MAX)) out.company[k] = pick(() => textOf(s.company[k], max, ''), d.company[k]);
  for (const [k, max] of Object.entries(TEXT_MAX)) out.texts[k] = pick(() => textOf(s.texts[k], max, ''), d.texts[k]);
  return out;
}

function providerList(v) {
  if (!Array.isArray(v) || v.length > 20) bad('Sağlayıcı listesi geçersiz');
  return [...new Set(v.map((x) => (typeof x === 'string' && PROVIDER.test(x) ? x : bad('Sağlayıcı adı geçersiz'))))];
}
function countryList(v) {
  if (!Array.isArray(v) || v.length > 60) bad('Ülke listesi geçersiz');
  return [...new Set(v.map((x) => (typeof x === 'string' && /^[A-Z]{2}$/.test(x) ? x : bad('Ülke kodu iki büyük harf olmalı (TR, DE…)'))))];
}
function phoneOf(v) {
  const s = textOf(v, 20, 'WhatsApp numarası').replace(/[\s()-]/g, '');
  return s === '' || /^\+?\d{8,15}$/.test(s) ? s.replace(/^\+/, '') : bad('WhatsApp numarası ülke koduyla, yalnız rakam olmalı (905xxxxxxxxx)');
}
function versionOf(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$/.test(v) ? v : bad('Sözleşme sürümü YYYY-AA-GG olmalı');
}

/**
 * A change staff asked for (`changes`: only the keys that change; nested objects merged, lists replaced), checked
 * whole against its bounds and the rules between keys. Returns { next, stored, changed }: the settings after it,
 * what store_settings keeps (the stored value with the change on top) and the changed keys ('limits.dailyKurus'…).
 * Unknown keys are refused, so a typo never looks saved.
 */
export function applyChange(stored, changes) {
  if (!isPlain(changes) || !Object.keys(changes).length) bad('Değişiklik yok');
  const base = isPlain(stored) ? structuredClone(stored) : {};
  const changed = [];
  const top = {
    enabled: (v) => boolOf(v, 'Mağaza'),
    emergencyStop: (v) => boolOf(v, 'Acil durdurma'),
    provider: (v) => (typeof v === 'string' && PROVIDER.test(v) ? v : bad('Sağlayıcı adı geçersiz')),
    providersOff: providerList,
    minAge: (v) => intIn(v, [18, 99], 'En düşük yaş'),
    requireBirthDate: (v) => boolOf(v, 'Doğum tarihi şartı'),
    countries: (v) => {
      const list = countryList(v);
      return list.length ? list : bad('En az bir ülke seçilmeli');
    },
    orderTtlMin: (v) => intIn(v, [5, 24 * 60], 'Sipariş süresi (dakika)'),
    twoPerson: (v) => boolOf(v, 'İki kişili onay'),
    appLinks: (v) => boolOf(v, 'Uygulamada kredi kartı seçeneği'),
  };
  const nested = {
    limits: Object.fromEntries(Object.entries(LIMIT_BOUNDS).map(([k, b]) => [k, (v) => intIn(v, b, `Limit ${k}`)])),
    risk: { holdScore: (v) => intIn(v, [1, 1000], 'İncelemeye alma puanı'), blockScore: (v) => intIn(v, [1, 1000], 'Engelleme puanı') },
    whatsapp: { links: (v) => boolOf(v, 'WhatsApp bağlantıları'), catalog: (v) => boolOf(v, 'WhatsApp kataloğu'), number: phoneOf },
    company: Object.fromEntries(Object.entries(COMPANY_MAX).map(([k, max]) => [k, (v) => textOf(v, max, `Şirket bilgisi ${k}`)])),
    texts: Object.fromEntries(Object.entries(TEXT_MAX).map(([k, max]) => [k, (v) => textOf(v, max, `Metin ${k}`)])),
    legal: { version: versionOf, approved: (v) => boolOf(v, 'Avukat onayı') },
    custom: {
      enabled: (v) => boolOf(v, 'Daha fazla satın al'),
      per1000Kurus: (v) => intIn(v, CUSTOM_BOUNDS.per1000Kurus, '1.000 jeton fiyatı (kuruş)'),
      minCoins: (v) => intIn(v, CUSTOM_BOUNDS.minCoins, 'En az jeton'),
      bonusOverCoins: (v) => intIn(v, CUSTOM_BOUNDS.bonusOverCoins, 'Hediye eşiği (jeton)'),
      bonusPercent: (v) => intIn(v, CUSTOM_BOUNDS.bonusPercent, 'Hediye yüzdesi'),
    },
  };
  for (const [k, v] of Object.entries(changes)) {
    if (top[k]) {
      base[k] = top[k](v);
      changed.push(k);
    } else if (nested[k]) {
      if (!isPlain(v)) bad(`${k} bir nesne olmalı`);
      base[k] = isPlain(base[k]) ? base[k] : {};
      for (const [kk, vv] of Object.entries(v)) {
        if (!nested[k][kk]) bad(`Bilinmeyen ayar: ${k}.${kk}`);
        base[k][kk] = nested[k][kk](vv);
        changed.push(`${k}.${kk}`);
      }
    } else bad(`Bilinmeyen ayar: ${k}`);
  }
  const next = settingsOf(base);
  if (next.risk.holdScore > next.risk.blockScore) bad('İncelemeye alma puanı engelleme puanından büyük olamaz');
  if (next.limits.orderMaxKurus > next.limits.dailyKurus) bad('Tek işlem limiti günlük limitten büyük olamaz');
  if (next.limits.dailyKurus > next.limits.monthlyKurus) bad('Günlük limit aylık limitten büyük olamaz');
  if (next.limits.newAccountDailyKurus > next.limits.dailyKurus) bad('Yeni hesap günlük limiti günlük limitten büyük olamaz');
  return { next, stored: base, changed };
}

const OFF_AT_0 = ['globalDailyKurus', 'kycMonthlyKurus'];
/** Changes that let more money in or remove a safeguard: they need the reason and a confirm (the panel asks twice). */
export function riskyChange(before, after) {
  const up = (k) => after.limits[k] > before.limits[k];
  return (
    (after.enabled && !before.enabled) ||
    // The app's way to the store: on only after Google Play's billing choice enrollment (Play Console).
    (after.appLinks && !before.appLinks) ||
    (!after.emergencyStop && before.emergencyStop) ||
    (!after.twoPerson && before.twoPerson) ||
    // 0 is off for the store's daily total and the ID check: turning one off loosens it too.
    Object.keys(LIMIT_BOUNDS).some((k) => k !== 'newAccountDays' && (OFF_AT_0.includes(k) ? before.limits[k] > 0 && (after.limits[k] === 0 || up(k)) : up(k))) ||
    after.limits.newAccountDays < before.limits.newAccountDays ||
    after.risk.holdScore > before.risk.holdScore ||
    after.risk.blockScore > before.risk.blockScore ||
    after.countries.some((c) => !before.countries.includes(c)) ||
    after.minAge < before.minAge ||
    (!after.requireBirthDate && before.requireBirthDate) ||
    // More coins for the same money: turning custom amounts on, a lower price, a lower threshold, a bigger gift.
    (after.custom.enabled && !before.custom.enabled) ||
    after.custom.per1000Kurus < before.custom.per1000Kurus ||
    after.custom.minCoins < before.custom.minCoins ||
    after.custom.bonusOverCoins < before.custom.bonusOverCoins ||
    after.custom.bonusPercent > before.custom.bonusPercent
  );
}

// --- Custom amounts ("Daha fazla satın al") ---------------------------------------------------------------------
/** The price of `coins` at the custom rate, in kuruş, rounded up (the store never takes less than the rate). */
export const customPriceOf = (c, coins) => Math.ceil((coins * c.per1000Kurus) / 1000);
/** The coins `kurus` buys at the custom rate, rounded down (never more than paid for). */
export const customCoinsFor = (c, kurus) => Math.floor((kurus * 1000) / c.per1000Kurus);
/** The extra coins of an order of `coins`: bonusPercent of it (floor) when it is more than bonusOverCoins. */
export const customBonusOf = (c, coins) => (coins > c.bonusOverCoins ? Math.floor((coins * c.bonusPercent) / 100) : 0);

/**
 * A custom-amount quote from what the buyer typed: { coins } or { kurus } (TL in kuruş; the coins it buys, rounded
 * down, at their own price, which may be a few kuruş less). Returns { coins, bonusCoins, priceKurus, currency } or
 * throws a RuleError with the Turkish reason (off, below the least, above the single-order limit).
 * `orderMaxKurus`: the single-order limit.
 */
export function customQuote(c, orderMaxKurus, typed) {
  if (!c.enabled) bad('Daha fazla satın al şu an kapalı');
  let coins;
  if (isPlain(typed) && typed.coins !== undefined) coins = Number.isSafeInteger(typed.coins) && typed.coins > 0 ? typed.coins : bad('Jeton miktarı tam sayı olmalı');
  else if (isPlain(typed) && typed.kurus !== undefined) coins = Number.isSafeInteger(typed.kurus) && typed.kurus > 0 && typed.kurus <= 100_000_000_000 ? customCoinsFor(c, typed.kurus) : bad('Tutar geçersiz');
  else bad('Jeton ya da tutar yaz');
  const max = customMax(c, orderMaxKurus);
  if (coins < c.minCoins) bad(`En az ${count(c.minCoins)} jeton alınabilir`);
  if (coins > max) bad(max >= c.minCoins ? `Tek seferde en çok ${count(max)} jeton alınabilir` : 'Tek işlem limiti bu alım için yetmiyor');
  return { coins, bonusCoins: customBonusOf(c, coins), priceKurus: customPriceOf(c, coins), currency: 'TRY' };
}
/**
 * The gift percentage `bonus` coins are of `coins` (5 for 50 on 1.000), to one decimal, when that percentage of the coins
 * (rounded down or to the nearest) gives exactly the bonus; null otherwise or without a bonus.
 */
export function giftPctOf(coins, bonus) {
  if (!(coins > 0) || !(bonus > 0)) return null;
  const p = Math.round((bonus * 1000) / coins) / 10;
  const exact = (coins * p) / 100;
  return p > 0 && (Math.floor(exact) === bonus || Math.round(exact) === bonus) ? p : null;
}

/** The store's home page band (web-store-pages.mjs): the one percentage every package on sale gives; 0 when they differ; null when none gives any. */
export function packsGiftPct(packs) {
  if (!packs.some((p) => p.bonusCoins > 0)) return null;
  const pcts = packs.map((p) => giftPctOf(p.coins, p.bonusCoins));
  return pcts.every((x) => x !== null && x === pcts[0]) ? pcts[0] : 0;
}

/** The most coins one custom order may have: what the single-order limit buys. */
export const customMax = (c, orderMaxKurus) => Math.min(100_000_000, customCoinsFor(c, orderMaxKurus));
/** Whether a custom amount can be bought at all now: on, and the least of it fits in one order. */
export const customOpen = (c, orderMaxKurus) => c.enabled && customMax(c, orderMaxKurus) >= c.minCoins;

// --- Packages --------------------------------------------------------------------------------------------------
const CODE = /^[a-z0-9-]{1,32}$/;
/**
 * A package as staff send it (create or update): code (the link: /store/package/<code>), coins, bonusCoins,
 * priceKurus, currency, active, badge, sort, titleTr, titleEn. `partial`: only the keys given.
 */
export function packageOf(b, { partial = false } = {}) {
  if (!isPlain(b)) bad('Geçersiz paket');
  const out = {};
  const has = (k) => b[k] !== undefined;
  const need = (k, label) => (has(k) || partial ? has(k) : bad(`${label} gerekli`));
  if (need('code', 'Bağlantı kodu')) out.code = typeof b.code === 'string' && CODE.test(b.code) ? b.code : bad('Bağlantı kodu küçük harf, rakam ya da tire olmalı (en çok 32)');
  if (out.code === CUSTOM_CODE) bad(`“${CUSTOM_CODE}” kodu Daha fazla satın al için ayrılmış; başka bir kod seç`);
  if (need('coins', 'Jeton')) out.coins = intIn(b.coins, [1, 100_000_000], 'Jeton');
  if (has('bonusCoins')) out.bonusCoins = intIn(b.bonusCoins, [0, 100_000_000], 'Hediye jeton');
  if (need('priceKurus', 'Fiyat')) out.priceKurus = intIn(b.priceKurus, [100, 100_000_000_000], 'Fiyat (kuruş)');
  if (has('currency')) out.currency = b.currency === 'TRY' ? 'TRY' : bad('Para birimi şimdilik yalnız TRY');
  if (has('active')) out.active = boolOf(b.active, 'Satış');
  if (has('badge')) out.badge = b.badge === null || ['popular', 'best', 'new'].includes(b.badge) ? b.badge : bad('Rozet popular, best, new ya da boş olmalı');
  if (has('sort')) out.sort = intIn(b.sort, [-100_000, 100_000], 'Sıra');
  if (has('titleTr')) out.titleTr = textOf(b.titleTr, 60, 'Türkçe başlık');
  if (has('titleEn')) out.titleEn = textOf(b.titleEn, 60, 'İngilizce başlık');
  if (partial && !Object.keys(out).length) bad('Değişiklik yok');
  return out;
}

// --- Money -----------------------------------------------------------------------------------------------------
/** "1.000,00 TL" / "TRY 1,000.00": kuruş as people read it. */
export function money(kurus, currency = 'TRY', lang = 'tr') {
  const n = Number(kurus) / 100;
  if (lang === 'en') return `${currency === 'TRY' ? '₺' : `${currency} `}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency === 'TRY' ? 'TL' : currency}`;
}
/** "1.000" / "1,000". */
export const count = (n, lang = 'tr') => Number(n).toLocaleString(lang === 'en' ? 'en-US' : 'tr-TR');

// --- Orders ----------------------------------------------------------------------------------------------------
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** A new order number, SC-XXXXXXXXXX (10 random characters, no I, L, O or U): not guessable, easy to read out. */
export function newOrderNo() {
  const bytes = crypto.randomBytes(10);
  return `SC-${Array.from(bytes, (b) => ALPHABET[b % 32]).join('')}`;
}
export const ORDER_NO = /^SC-[0-9A-Z]{10}$/;
/** The client's idempotency key for one order (a retry of the same tap sends the same one). */
export const IDEM = /^[A-Za-z0-9_-]{8,64}$/;

/** Order statuses, and which are final. */
export const STATUSES = ['created', 'pending', 'held', 'credited', 'failed', 'expired', 'refunded', 'chargeback'];
export const OPEN = new Set(['created', 'pending', 'held']);

/** "K**** Y****": enough for the owner to see the number is theirs, not enough to read someone else's name. */
export function maskName(name) {
  return String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => {
      const chars = [...w];
      return chars[0] + '*'.repeat(Math.min(5, Math.max(1, chars.length - 1)));
    })
    .join(' ');
}

/**
 * An order's risk score (0 up) and the reasons. Inputs are counted by web-store.mjs; a missing one counts as 0.
 *   chargebacks         the account's earlier chargebacks                         +100 each (blocks)
 *   refunds             the account's earlier web refunds                          +20 each, at most +60
 *   accountAgeDays      under 1 day +30, under 7 days +15
 *   failed24h           failed payments in 24 hours: 2 → +15, 3 or more → +30
 *   ipAccounts24h       other accounts that ordered from this address in 24 hours: 2 → +10, 3 or more → +25
 *   firstPurchase       no credited order yet, and the order is at least half the daily limit: +15
 *   noContact           no verified phone, e-mail, Google or Apple sign-in: +10
 *   countryMismatch     the profile's country is outside the allowed ones: +40
 */
export function riskOf(x) {
  const flags = [];
  let score = 0;
  const add = (n, flag) => {
    score += n;
    flags.push(flag);
  };
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  if (n(x.chargebacks) > 0) add(100 * n(x.chargebacks), 'chargeback_history');
  if (n(x.refunds) > 0) add(Math.min(60, 20 * n(x.refunds)), 'refund_history');
  if (x.accountAgeDays !== undefined && n(x.accountAgeDays) < 1) add(30, 'new_account_1d');
  else if (x.accountAgeDays !== undefined && n(x.accountAgeDays) < 7) add(15, 'new_account_7d');
  if (n(x.failed24h) >= 3) add(30, 'failed_payments');
  else if (n(x.failed24h) === 2) add(15, 'failed_payments');
  if (n(x.ipAccounts24h) >= 3) add(25, 'shared_ip');
  else if (n(x.ipAccounts24h) === 2) add(10, 'shared_ip');
  if (x.firstPurchase && n(x.priceKurus) * 2 >= n(x.dailyLimitKurus) && n(x.dailyLimitKurus) > 0) add(15, 'large_first_order');
  if (x.noContact) add(10, 'no_verified_contact');
  if (x.countryMismatch) add(40, 'country');
  return { score, flags };
}

/** Days between a date and now (fractional). */
export const daysSince = (t, now = Date.now()) => (now - new Date(t).getTime()) / 86_400_000;
