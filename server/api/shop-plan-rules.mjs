// Çarşı'da otomatik süre paketleri (owners, 30 Nov 2026: "7/15/30 gün seçenekli satış olsun, ana fiyattan sen
// dağıtım yap"): an item sold for 30 days that has no packages of its own in Yönetim › Mağaza is sold for 7 and 15
// days too, priced from its 30-day price. Pure: the rules, the sum and the Canlı ayarlar entries (live-registry.mjs
// SHOP_PLAN_AMOUNTS, group "Çarşı süre paketleri"). Packages set by hand in the panel always win (shop-items.mjs
// plansOf); a permanent item, a seat colour and an item of any other main term sell as before.
//
// The defaults: 7 gün %35 and 15 gün %60 of the 30-day price, so the longer the term the cheaper a day (30 gün: 3,3%
// a day, 15 gün: 4%, 7 gün: 5%). Rounded to 10 coins (to 1 under 100), never 0, each below the next.

const GROUP = 'Çarşı süre paketleri';

/** Canlı ayarlar entries (live-registry.mjs roomEntries): key → { field, label, default, bounds, unit, help, text }. */
export const SHOP_PLAN_AMOUNTS = {
  shop_auto_plans_on: {
    group: GROUP,
    field: 'shopAutoPlansOn',
    label: 'Otomatik süre paketleri',
    default: 1,
    bounds: { min: 0, max: 1, step: 1 },
    unit: '',
    help: 'Paneldeki ürünlerden 30 günlük olup kendi paketi olmayanlar 7 ve 15 gün seçenekleriyle de satılır, fiyatları aşağıdaki yüzdelerle 30 günlük fiyattan çıkar. Panelde elle paket verilen ürün kendi paketleriyle satılır. 1: açık, 0: kapalı.',
    text: (a, b) => `Otomatik süre paketleri: ${a === '1' ? 'açık' : 'kapalı'} → ${b === '1' ? 'açık' : 'kapalı'}.`,
  },
  shop_plan7_pct: {
    group: GROUP,
    field: 'shopPlan7Pct',
    label: '7 günlük paket: 30 günlük fiyatın yüzdesi',
    default: 35,
    bounds: { min: 5, max: 95, step: 1 },
    unit: '%',
    help: 'Ör. 35: 30 günü 10.000 jeton olan ürünün 7 günü 3.500 jeton. 15 günlük paketin yüzdesinden küçük olmalı.',
    text: (a, b) => `7 günlük paket: %${a} → %${b}.`,
  },
  shop_plan15_pct: {
    group: GROUP,
    field: 'shopPlan15Pct',
    label: '15 günlük paket: 30 günlük fiyatın yüzdesi',
    default: 60,
    bounds: { min: 10, max: 99, step: 1 },
    unit: '%',
    help: 'Ör. 60: 30 günü 10.000 jeton olan ürünün 15 günü 6.000 jeton. 7 günlük paketin yüzdesinden büyük olmalı.',
    text: (a, b) => `15 günlük paket: %${a} → %${b}.`,
  },
};

/** The term the automatic packages hang on, and the packages it gets. */
export const AUTO_MAIN_DAYS = 30;
export const AUTO_DAYS = [7, 15];

/** A package price: rounded to 10 coins (to 1 under 100 coins), at least 1. */
export const planPrice = (main, pct) => {
  const raw = (main * pct) / 100;
  return Math.max(1, raw >= 100 ? Math.round(raw / 10) * 10 : Math.round(raw));
};

/**
 * The automatic packages of an item `{ price, days, kind }` under the live rules `s` ({ shopAutoPlansOn, shopPlan7Pct,
 * shopPlan15Pct }): 7 and 15 days for a 30-day item, [] for anything else (off, permanent, another term, a seat
 * colour, a price too small to split). Each costs less than the next and than the main term.
 */
export function autoPlans(item, s) {
  if (!item || Number(s?.shopAutoPlansOn ?? 1) !== 1) return [];
  if (item.days !== AUTO_MAIN_DAYS || item.kind === 'seat' || !Number.isSafeInteger(item.price) || item.price < 3) return [];
  const p7 = Number(s?.shopPlan7Pct ?? SHOP_PLAN_AMOUNTS.shop_plan7_pct.default);
  const p15 = Number(s?.shopPlan15Pct ?? SHOP_PLAN_AMOUNTS.shop_plan15_pct.default);
  if (!(p7 > 0 && p15 > p7 && p15 < 100)) return [];
  const week = planPrice(item.price, p7);
  const half = planPrice(item.price, p15);
  if (!(week < half && half < item.price)) return [];
  return [
    { days: AUTO_DAYS[0], price: week },
    { days: AUTO_DAYS[1], price: half },
  ];
}

/** The packages an item is sold with now: its own from the panel, else the automatic ones. */
export const plansNow = (item, s) => (item?.plans?.length ? item.plans : autoPlans(item, s));
