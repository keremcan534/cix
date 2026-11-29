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
export const FAMILY_PERMS = { profile: 2, announce: 3, members: 3, link: 4, ranks: 2, kick: 3, log: 3, chat: 3, rooms: 3 };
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

// --- Faz 2: the family chat, Aile Asistanı and the family's rooms --------------------------------------------------

/** What Aile Asistanı says, each its own switch and words (Canlı ayarlar › Aile Asistanı); {…} is filled in. */
export const ASSISTANT_KINDS = ['welcome', 'rank', 'leader', 'level', 'weekly', 'anniversary'];
export const ASSISTANT_TEXTS = {
  welcome: '👋 {ad} aileye katıldı. Hoş geldin!',
  rank: '🎖️ {ad} artık {rütbe}.',
  leader: '👑 {ad} ailenin yeni reisi. Hayırlı olsun!',
  level: '🎉 Ailemiz Lv.{seviye} oldu! Artık {kapasite} kişiye kadar büyüyebiliriz.',
  weekly: '📊 Geçen hafta {aktif} üyemiz aktifti, sıramız #{sıra} oldu. Bu hafta daha iyisi için!',
  anniversary: '🎂 Ailemiz bugün {yıl} yaşında! Birlikte nice yıllara.',
};
/** The words each kind may fill in. */
export const ASSISTANT_FIELDS = { welcome: ['ad'], rank: ['ad', 'rütbe'], leader: ['ad'], level: ['seviye', 'kapasite'], weekly: ['aktif', 'sıra'], anniversary: ['yıl'] };
/** A text with its {…} filled in from `vars` (a word it doesn't have stays as written). */
export const fillText = (t, vars) => String(t).replace(/\{([^{}]{1,12})\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
/** The family's rooms: genel (anyone), uyeler (only the family's members and the room's staff), etkinlik (events). */
export const FAMILY_ROOM_KINDS = ['genel', 'uyeler', 'etkinlik'];

/** Points a task gives for its progress. */
export const taskPoints = (t, progress) => (t.kind === 'count' ? (progress >= t.goal ? t.power : 0) : Math.floor(progress / t.per) * t.power);

/**
 * The text with "@Name" of the family's members written as plain names, for the contact filter only (which takes any
 * @word for a social media handle): "@Ayşe selam" goes, "@ayse.insta" (nobody in the family) is still refused. The
 * line keeps its @. As the app's room chat does (app/src/lib/room-mention.ts stripMentions).
 */
export function stripMentions(text, names) {
  const list = [...new Set(names.map((n) => String(n ?? '').trim()).filter((n) => n.length > 0))].sort((a, b) => b.length - a.length);
  let out = text;
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const n of list) out = out.replace(new RegExp(`@\\s*${escape(n)}(?![\\p{L}\\p{N}_])`, 'giu'), (m) => m.replace(/^@\s*/u, ''));
  return out;
}

// --- Aile Faz 3: gelişim (the owners' spec §6–§9, §23) ---------------------------------------------------------------

/** The ten family levels: total experience (AXP) and member capacity (spec §6). Canlı ayarlar changes them. */
export const FAMILY_LEVELS = Object.freeze([
  { n: 1, name: 'Yeni Yuva', xp: 0, capacity: 30 },
  { n: 2, name: 'Birlik', xp: 5_000, capacity: 40 },
  { n: 3, name: 'Güçlenen Aile', xp: 15_000, capacity: 50 },
  { n: 4, name: 'Köklü Aile', xp: 35_000, capacity: 65 },
  { n: 5, name: 'Büyük Aile', xp: 75_000, capacity: 80 },
  { n: 6, name: 'Saygın Aile', xp: 150_000, capacity: 100 },
  { n: 7, name: 'Seçkin Aile', xp: 300_000, capacity: 125 },
  { n: 8, name: 'Asil Aile', xp: 600_000, capacity: 150 },
  { n: 9, name: 'Efsanevi Aile', xp: 1_200_000, capacity: 200 },
  { n: 10, name: 'Similar Hanedanı', xp: 2_500_000, capacity: 250 },
]);
/** The ten personal levels in a family, by the member's contribution (AKP, spec §9). They give no rights. */
export const MEMBER_LEVELS = Object.freeze([
  { n: 1, name: 'Yeni Üye', akp: 0 },
  { n: 2, name: 'Yol Arkadaşı', akp: 250 },
  { n: 3, name: 'Sadık Üye', akp: 750 },
  { n: 4, name: 'Aile Dostu', akp: 1_500 },
  { n: 5, name: 'Güvenilir Üye', akp: 3_000 },
  { n: 6, name: 'Ailenin Gücü', akp: 6_000 },
  { n: 7, name: 'Aile Muhafızı', akp: 12_000 },
  { n: 8, name: 'Aile Onuru', akp: 25_000 },
  { n: 9, name: 'Aile Yıldızı', akp: 50_000 },
  { n: 10, name: 'Aile Efsanesi', akp: 100_000 },
]);
/**
 * Where a member's contribution points come from, each with its points and its daily cap (spec §8). unit: what one
 * award needs (room: 10 minutes, voice: 5 minutes talking, gift: 1.000 coins).
 */
export const AKP_SOURCES = Object.freeze({
  visit: { label: 'Günlük ziyaret', points: 10, cap: 10 },
  chat: { label: 'Geçerli sohbet mesajı', points: 5, cap: 25 },
  room: { label: 'Aile odasında her 10 dakika', points: 10, cap: 60 },
  voice: { label: 'Aile üyeleriyle sesli sohbet (5 dakika)', points: 10, cap: 30 },
  event: { label: 'Etkinlik tamamlama', points: 30, cap: 60 },
  task: { label: 'Görev tamamlama', points: 20, cap: 100 },
  newbie: { label: 'Aktif yeni üye kazandırma', points: 50, cap: 100 },
  peers: { label: 'Farklı üyelerle etkileşim', points: 5, cap: 25 },
  gift: { label: 'Hediye (her 1.000 jeton)', points: 5, cap: 50 },
});
export const ROOM_UNIT_MIN = 10;
export const VOICE_UNIT_SEC = 300;
export const GIFT_UNIT_COINS = 1_000;
/** Activity status (spec §23) by the share of members active in the last 7 days; inactivity never lowers a level. */
export const ACTIVITY = Object.freeze({ cok_aktif: 'Çok Aktif', aktif: 'Aktif', sakin: 'Sakin', hareketsiz: 'Hareketsiz' });

/** "0, 5000, …" → `n` whole numbers from 0, each above the one before, or null. */
export function stepsOf(v, n, max = 1_000_000_000) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim().replace(/\./g, '')) : Array.isArray(v) ? v.map(String) : null;
  if (!xs || xs.length !== n || xs.some((x) => !/^\d{1,10}$/.test(x))) return null;
  const ns = xs.map(Number);
  if (ns[0] !== 0 || ns.some((x, i) => x > max || (i > 0 && x <= ns[i - 1]))) return null;
  return ns;
}
/** "30, 40, …" → `n` capacities (10–5.000), none smaller than the one before, or null. */
export function capacitiesOf(v, n) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim()) : null;
  if (!xs || xs.length !== n || xs.some((x) => !/^\d{1,4}$/.test(x))) return null;
  const ns = xs.map(Number);
  return ns.some((x, i) => x < 10 || x > 5_000 || (i > 0 && x < ns[i - 1])) ? null : ns;
}
/** "Yeni Yuva, …" → `n` different names of 2–30 letters, or null. */
export function levelNamesOf(v, n) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim().replace(/\s+/g, ' ')) : null;
  // eslint-disable-next-line no-control-regex
  if (!xs || xs.length !== n || xs.some((x) => x.length < 2 || x.length > 30 || /[\u0000-\u001f\u007f-\u009f]/.test(x))) return null;
  return new Set(xs.map((x) => x.toLocaleLowerCase('tr-TR'))).size === n ? xs : null;
}

/** The family level of `xp` in `levels` (FAMILY_LEVELS' shape): the level, its next, the capacity and the progress. */
export function levelOfXp(levels, xp) {
  let at = levels[0];
  for (const l of levels) if (xp >= l.xp) at = l;
  const next = levels.find((l) => l.n === at.n + 1) ?? null;
  return { level: at.n, name: at.name, capacity: at.capacity, xp, from: at.xp, next: next ? next.xp : null, nextName: next?.name ?? null };
}
/** A member's personal level of `akp` in `levels` (MEMBER_LEVELS' shape). */
export function memberLevelOf(levels, akp) {
  let at = levels[0];
  for (const l of levels) if (akp >= l.akp) at = l;
  const next = levels.find((l) => l.n === at.n + 1) ?? null;
  return { level: at.n, name: at.name, akp, from: at.akp, next: next ? next.akp : null, nextName: next?.name ?? null };
}
/**
 * The transition's starting experience (owners' decision #4): the lowest level whose capacity takes all of today's
 * members, at that level's floor. Nobody is put out; a family above the top capacity starts at the top level.
 */
export function seedXpFor(levels, members) {
  const fit = levels.find((l) => l.capacity >= members) ?? levels[levels.length - 1];
  return fit.xp;
}
/** Çok Aktif / Aktif / Sakin / Hareketsiz from the members active in the last 7 days. */
export function activityOf(active7, members, high = 60, low = 30) {
  if (!members || !active7) return 'hareketsiz';
  const pct = (active7 / members) * 100;
  return pct >= high ? 'cok_aktif' : pct >= low ? 'aktif' : 'sakin';
}
/** Points still allowed today for a source with `cap`, after `earned`; an award never goes past the cap. */
export const roomUnder = (earned, points, cap) => Math.max(0, Math.min(points, cap - earned));
