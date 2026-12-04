// What a profile may hold beyond the basics, and the level curve, decided here (profiles.mjs). Plain values with no
// imports, so the app's test (app/tests/profile-more.test.ts) can read them and fail when the app's lists drift:
// app/src/data/profile.ts (zodiacs, tags, relationship, education, languages), data/social-ui.ts COUNTRIES,
// data/wealth.ts levelCurve, WEALTH_XP and data/charm.ts CHARM_XP.

// --- Cömertlik (wealth) and Yankı (charm) levels ----------------------------------------------------------------
/** Readable threshold: to the nearest 5 below 100, otherwise two significant digits (app data/wealth.ts). */
export const readablePoints = (x) => {
  if (x < 100) return Math.max(5, Math.round(x / 5) * 5);
  const step = 10 ** (Math.floor(Math.log10(x)) - 1);
  return Math.round(x / step) * step;
};

/** The app's level curve: Lv.L needs about A · L^1.5 · G^L points; two anchors (Lv.1 and the top) set it. */
export function levelCurve(first, last, max = 50) {
  const g = (last / (first * max ** 1.5)) ** (1 / (max - 1));
  const a = first / g;
  return Array.from({ length: max + 1 }, (_, l) => (l === 0 ? 0 : readablePoints(a * l ** 1.5 * g ** l)));
}

/**
 * Cömertlik and Yankı Lv.0–50: the owners' tables (4 Dec 2026, rounded to whole points; relief levels where a step is
 * small on purpose: Cömertlik Lv.13/19/25, Yankı Lv.26 on). Seviye ayarları may set others. levelCurve is the earlier
 * curve, kept for its tests and for drafting.
 */
export const WEALTH_XP = [
  0, 110, 220, 431, 830, 1_565, 2_899, 5_270, 9_411, 16_510,
  28_466, 48_247, 80_412, 89_347, 100_390, 114_079, 131_126, 152_472, 179_379, 199_310,
  223_943, 254_481, 292_507, 340_125, 400_147, 444_607, 499_559, 567_680, 652_506, 758_728,
  892_621, 1_014_342, 1_165_911, 1_355_710, 1_594_953, 1_898_754, 2_287_655, 2_789_823, 3_444_226, 4_305_283,
  5_065_039, 6_029_808, 7_264_829, 8_859_548, 10_937_713, 13_672_142, 17_306_508, 22_187_831, 28_815_365, 37_914_954,
  50_553_273,
];
export const CHARM_XP = [
  0, 20, 57, 114, 224, 431, 798, 1_451, 2_591, 4_546,
  7_837, 13_284, 22_140, 36_058, 57_667, 90_594, 139_845, 212_179, 316_513, 464_343,
  670_136, 951_651, 1_330_135, 1_830_309, 2_480_093, 3_310_000, 3_343_435, 3_411_668, 3_517_184, 3_663_733,
  3_856_561, 4_102_724, 4_411_532, 4_795_143, 5_269_388, 5_854_876, 6_578_512, 7_475_582, 8_592_623, 9_991_422,
  11_754_614, 13_993_588, 16_859_744, 20_560_664, 25_383_536, 31_729_420, 40_163_822, 51_492_080, 66_872_831, 87_990_567,
  117_320_756,
];

/** Highest level whose threshold is reached. */
export const levelFrom = (table, xp) => {
  let lvl = 0;
  while (lvl < table.length - 1 && xp >= table[lvl + 1]) lvl++;
  return lvl;
};

// --- Personal extras: what the edit form offers ------------------------------------------------------------------
export const ZODIACS = ['Koç', 'Boğa', 'İkizler', 'Yengeç', 'Aslan', 'Başak', 'Terazi', 'Akrep', 'Yay', 'Oğlak', 'Kova', 'Balık'];
export const RELATIONSHIP = ['Bekar', 'İlişkisi var', 'Belirtilmemiş'];
export const EDUCATION = ['Lise', 'Ön lisans', 'Lisans', 'Yüksek lisans'];
/** Kişilik Etiketleri, by label (the app adds the emoji). */
export const TAGS = ['Basketbol', 'Mangal', 'Punk', 'Karaoke', 'Kahve', 'Oyuncu', 'Kitap kurdu', 'Gezgin', 'Gece kuşu', 'Esprili', 'Kedisever', 'Dans'];
export const LANGUAGES = ['Türkçe', 'English', 'Deutsch', 'العربية', 'Français', 'Español', 'Русский', 'Azərbaycanca', 'Nederlands', 'Kurdî'];
/** Ülke: the countries the app offers (without "Tüm ülkeler"). */
export const COUNTRIES = ['TR', 'AZ', 'DE', 'NL', 'CY'];

/** Lengths and ranges, the same in the app's form (lib/profile-more). */
export const EXTRA_LIMITS = { heightMin: 120, heightMax: 230, weightMin: 30, weightMax: 250, job: 30, slogan: 80, languages: 5, tags: 5 };
/** Album photos one person may keep (app lib/profile-rules LIMITS.photos). */
export const ALBUM_MAX = 6;

// --- Vitrin: medals and titles, from real records only ------------------------------------------------------------
// Ids are the app's (data/profile.ts MEDALS, TITLES), which give them their name and look. Each is earned by a rule
// on server data and is gone again once the rule no longer holds.
export const MEDAL_RULES = {
  /** Haftanın Yıldızı: among the top 3 of this week's Yankı board (gifts received, Turkey's calendar). */
  weekTop: 3,
  /** Cömert Kalp: gave gifts to this many different people. */
  generousPeople: 10,
  /** Sosyal Kelebek: this many friends (people who follow each other). */
  friends: 20,
};
export const TITLE_RULES = {
  /** Oda Efsanesi: their room reached this level (rooms.mjs roomLevel). */
  roomLevel: 10,
  /** Yükselen Yıldız: Yankı this level or more within this many days of joining. */
  risingCharm: 5,
  risingDays: 30,
};
