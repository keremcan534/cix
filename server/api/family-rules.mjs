// Aile's game rules, in step with the app (app/src/data/kabile.ts KABILE_TASKS, KABILE_CHESTS, KABILE_THEMES,
// CP_GIFT_IDS, CHEST_MIN_CONTRIBUTION; data/rules familyRates); app tests/server-catalog.test.ts fails when they drift.
// Plain data: the app's tests import it.

/** Daily tasks (Turkey's day). count: done at `goal`; rate: `power` for every `per` coins. Points, never coins. */
export const FAMILY_TASKS = [
  { id: 'k-chat', source: 'chatMsgs', kind: 'count', goal: 1, per: 0, power: 1, treasure: 1 },
  { id: 'k-room', source: 'roomMinutes', kind: 'count', goal: 15, per: 0, power: 1, treasure: 1 },
  { id: 'k-newbie', source: 'giftsSent', kind: 'count', goal: 1, per: 0, power: 3, treasure: 3 },
  { id: 'k-checkin', source: 'checkIn', kind: 'count', goal: 1, per: 0, power: 1, treasure: 1 },
  { id: 'k-roomgift', source: 'roomGiftCoins', kind: 'rate', goal: 0, per: 500, power: 2, treasure: 2 },
  { id: 'k-cp', source: 'cpGiftCoins', kind: 'rate', goal: 0, per: 350, power: 2, treasure: 2 },
  { id: 'k-chatgift', source: 'chatGiftCoins', kind: 'rate', goal: 0, per: 400, power: 2, treasure: 2 },
];
/** Weekly milestone chests: open once a week each when the family's week (gift coins) reaches `need`. */
export const FAMILY_CHESTS = [
  { id: 'c1', name: 'Ahşap Sandık', need: 10_000, coins: 20 },
  { id: 'c2', name: 'Yeşil Sandık', need: 25_000, coins: 50 },
  { id: 'c3', name: 'Mavi Sandık', need: 50_000, coins: 50 },
  { id: 'c4', name: 'Kırmızı Sandık', need: 80_000, coins: 100 },
];
/** A chest opens for someone who did at least this much for the family this week (gift coins + task points). */
export const CHEST_MIN_CONTRIBUTION = 1;
/** Family themes, each from a family level. */
export const FAMILY_THEMES = [
  { id: 'gece', minLevel: 1 },
  { id: 'ates', minLevel: 1 },
  { id: 'orman', minLevel: 4 },
  { id: 'okyanus', minLevel: 7 },
  { id: 'altin', minLevel: 10 },
  { id: 'galaksi', minLevel: 13 },
];
/** Pair (Çift) gifts: the Uyum Köşesi task counts them. */
export const CP_GIFT_IDS = ['c9', 'c12', 'c1'];
/** The weekly family bonus rate by family level (shown as an estimate; paying it is a management decision). */
export const FAMILY_RATES = [0.01, 0.0125, 0.015, 0.0175, 0.02, 0.0225, 0.025, 0.0275, 0.03, 0.0325, 0.035, 0.0375, 0.04, 0.045, 0.05];
// --- Faz 1 (docs/AILE_SISTEMI_PLAN.md): ranks, permissions, the family's look and profile choices ----------------------

/**
 * The five ranks, highest first. `step` orders them (1 Reis … 5 Üye): someone acts only on ranks below their own.
 * `role` is what older apps and older code read (owner, helper, member). Names change in Canlı ayarlar
 * (family_rank_names); ids never change (stored on every membership).
 */
export const FAMILY_RANKS = [
  { id: 'reis', step: 1, role: 'owner', name: 'Aile Reisi' },
  { id: 'yardimci', step: 2, role: 'helper', name: 'Reis Yardımcısı' },
  { id: 'yonetici', step: 3, role: 'member', name: 'Aile Yöneticisi' },
  { id: 'kidemli', step: 4, role: 'member', name: 'Kıdemli Üye' },
  { id: 'uye', step: 5, role: 'member', name: 'Aile Üyesi' },
];
export const RANK_IDS = FAMILY_RANKS.map((r) => r.id);
export const rankStep = (id) => FAMILY_RANKS.find((r) => r.id === id)?.step ?? 5;
export const roleOfRank = (id) => FAMILY_RANKS.find((r) => r.id === id)?.role ?? 'member';
/** The rank an older app's role means (owner, helper, member). */
export const rankOfRole = (role) => (role === 'owner' ? 'reis' : role === 'helper' ? 'yardimci' : 'uye');

/**
 * What each rank may do: the lowest rank (by step) allowed. Canlı ayarlar family_perm_* change them; handing the family
 * over and disbanding it stay the leader's alone. profile: name, look, profile, who may join; announce: the
 * announcement; members: answer requests and send invites; link: share the invite link; ranks: give ranks below one's
 * own; kick: put out someone below one's own rank; log: read the managers' history.
 */
export const FAMILY_PERMS = { profile: 2, announce: 3, members: 3, link: 4, ranks: 2, kick: 3, log: 3 };
export const PERM_IDS = Object.keys(FAMILY_PERMS);

/** Ways in: open (join at once), approve (a manager accepts), invite (invites and the link only), closed (nobody for now). */
export const JOIN_MODES = ['open', 'approve', 'invite', 'closed'];

/** The emblem's picture (the app's 3B icons, app/src/data/family-look.ts) and the shield's color. */
export const FAMILY_EMBLEMS = ['cadir', 'tac', 'kupa', 'kilic', 'kalp', 'mikrofon', 'sohbet', 'simsek', 'elmas', 'hediye', 'grup', 'yildiz'];
export const FAMILY_COLORS = ['turkuaz', 'pembe', 'mavi', 'turuncu', 'yesil', 'altin', 'kirmizi', 'gece'];

/**
 * Categories are the panel's (Canlı ayarlar family_categories); these are their first list. A family's language and
 * country are a profile's (profile-rules.mjs LANGUAGES, COUNTRIES), so a family and a person speak the same lists.
 */
export const FAMILY_CATEGORIES = ['Sohbet ve arkadaşlık', 'Eğlence', 'Oyun', 'Müzik', 'Kültür ve sanat', 'Rekabet', 'Sosyal dayanışma', 'Karma'];

/** Points a task gives for its progress. */
export const taskPoints = (t, progress) => (t.kind === 'count' ? (progress >= t.goal ? t.power : 0) : Math.floor(progress / t.per) * t.power);
