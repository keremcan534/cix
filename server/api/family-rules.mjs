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
export const FAMILY_PERMS = { profile: 2, announce: 3, members: 3, link: 4, ranks: 2, kick: 3, log: 3, chat: 3, rooms: 3, challenge: 2, treasury: 2 };
export const PERM_IDS = Object.keys(FAMILY_PERMS);

/** Ways in: open (join at once), approve (a manager accepts), invite (invites and the link only), closed (nobody for now). */
export const JOIN_MODES = ['open', 'approve', 'invite', 'closed'];

/** The emblem's picture (the app's 3B icons, app/src/data/family-look.ts) and the shield's color. */
export const FAMILY_EMBLEMS = ['cadir', 'tac', 'kupa', 'kilic', 'kalp', 'mikrofon', 'sohbet', 'simsek', 'elmas', 'hediye', 'grup', 'yildiz'];
/**
 * Rütbe armaları (Rütbe right RANK_FAMILY_EMBLEM, family-rank-emblem.mjs): extra emblems someone whose Rütbe gives the
 * right may pick for their family, each from a Rütbe tier (1 Şövalye … 5 Dük), richer toward Dük. The app draws them
 * (app/src/data/family-look.ts RANK_FAMILY_EMBLEMS, assets/icons/rutbe-arma-*.png); an older app draws its first
 * emblem (Çadır) for an id it doesn't know. Ids fit families.emblem's check (^[a-z]{1,20}$) and never change.
 */
export const RANK_FAMILY_EMBLEMS = [
  { id: 'rutbekalkan', name: 'Şövalye Kalkanı', minTier: 1 },
  { id: 'rutbegul', name: 'Vikont Gülü', minTier: 2 },
  { id: 'rutbekale', name: 'Kont Kalesi', minTier: 3 },
  { id: 'rutbeyildiz', name: 'Markiz Yıldızı', minTier: 4 },
  { id: 'rutbetac', name: 'Dük Tacı', minTier: 5 },
  { id: 'rutbegunes', name: 'Dük Güneşi', minTier: 5 },
];
export const FAMILY_COLORS = ['turkuaz', 'pembe', 'mavi', 'turuncu', 'yesil', 'altin', 'kirmizi', 'gece'];

/**
 * Categories are the panel's (Canlı ayarlar family_categories); these are their first list. A family's language and
 * country are a profile's (profile-rules.mjs LANGUAGES, COUNTRIES), so a family and a person speak the same lists.
 */
export const FAMILY_CATEGORIES = ['Sohbet ve arkadaşlık', 'Eğlence', 'Oyun', 'Müzik', 'Kültür ve sanat', 'Rekabet', 'Sosyal dayanışma', 'Karma'];

// --- Faz 2: the family chat, Aile Asistanı and the family's rooms --------------------------------------------------

/** What Aile Asistanı says, each its own switch and words (Canlı ayarlar › Aile Asistanı); {…} is filled in. */
export const ASSISTANT_KINDS = ['welcome', 'rank', 'leader', 'level', 'weekly', 'anniversary', 'decay_warn', 'decay'];
export const ASSISTANT_TEXTS = {
  welcome: '👋 {ad} aileye katıldı. Hoş geldin!',
  rank: '🎖️ {ad} artık {rütbe}.',
  leader: '👑 {ad} ailenin yeni reisi. Hayırlı olsun!',
  level: '🎉 Ailemiz Lv.{seviye} oldu! Artık {kapasite} kişiye kadar büyüyebiliriz.',
  weekly: '📊 Geçen hafta {aktif} üyemiz aktifti, sıramız #{sıra} oldu. Bu hafta daha iyisi için!',
  anniversary: '🎂 Ailemiz bugün {yıl} yaşında! Birlikte nice yıllara.',
  decay_warn: '⏳ Ailemiz {gün} gündür puan kazanmadı. {kalan} gün içinde kimse katkı yapmazsa seviyemiz Lv.{seviye} olacak. Bir mesaj, bir oda ziyareti yeter!',
  decay: '📉 Ailemiz {gün} gün puan kazanmadığı için Lv.{seviye} oldu. Birlikte yeniden yükselelim!',
};
/** The words each kind may fill in. */
export const ASSISTANT_FIELDS = { welcome: ['ad'], rank: ['ad', 'rütbe'], leader: ['ad'], level: ['seviye', 'kapasite'], weekly: ['aktif', 'sıra'], anniversary: ['yıl'], decay_warn: ['gün', 'kalan', 'seviye'], decay: ['gün', 'seviye'] };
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
  // A name that ends in a letter or a digit must end there ("@Ayşe" isn't "@Ayşegül"); one that ends in a symbol ends with it.
  const edge = (n) => (/[\p{L}\p{N}_]$/u.test(n) ? '(?![\\p{L}\\p{N}_])' : '');
  for (const n of list) out = out.replace(new RegExp(`@\\s*${escape(n)}${edge(n)}`, 'giu'), (m) => m.replace(/^@\s*/u, ''));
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

// --- Aile Faz 4: rekabet (the owners' spec §10, §16) -----------------------------------------------------------------

/** The weekly prestige's seven parts and their weights (100 in all). */
export const APP_PARTS = Object.freeze({ active: 20, ratio: 15, tasks: 20, social: 15, room: 10, returning: 10, gifts: 10 });
export const APP_PART_NAME = Object.freeze({
  active: 'Aktif üye',
  ratio: 'Aktivite oranı',
  tasks: 'Görevler',
  social: 'Sosyal etkileşim',
  room: 'Oda aktivitesi',
  returning: 'Devamlılık',
  gifts: 'Hediye',
});
const clamp01 = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
/**
 * A family's prestige (APP, 0–100) this week from what its members did (spec §10). x: { members, active, tasks,
 * social, roomMinutes, giftCoins, prevActive, returned }; t: the targets (Canlı ayarlar). A small family's ratios use
 * at least `t.minMembers` as the member count, so three active people out of three don't outrank thirty out of forty;
 * a family with nobody active last week gets the returning part in full only when it is new (no last week).
 */
export function prestigeOf(x, t) {
  const members = Math.max(x.members ?? 0, t.minMembers ?? 5, 1);
  const parts = {
    active: clamp01((x.active ?? 0) / Math.max(1, t.active)) * APP_PARTS.active,
    ratio: clamp01((x.active ?? 0) / members) * APP_PARTS.ratio,
    tasks: clamp01((x.tasks ?? 0) / Math.max(1, members * t.tasks)) * APP_PARTS.tasks,
    social: clamp01((x.social ?? 0) / Math.max(1, t.social)) * APP_PARTS.social,
    room: clamp01((x.roomMinutes ?? 0) / Math.max(1, t.room)) * APP_PARTS.room,
    returning: (x.prevActive ?? 0) > 0 ? clamp01((x.returned ?? 0) / x.prevActive) * APP_PARTS.returning : 0,
    gifts: clamp01(Math.log(1 + (x.giftCoins ?? 0) / 1000) / Math.log(1 + Math.max(1000, t.gifts) / 1000)) * APP_PARTS.gifts,
  };
  const rounded = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  return { app: Math.round(Object.values(parts).reduce((a, v) => a + v, 0) * 100) / 100, parts: rounded };
}

/**
 * A challenge's score for one family from its members' days in the window (spec §16): room minutes (1 each, 60 a
 * member a day), valid chat lines (2 each, 25 a member a day), people talked to (3 each, 10 a member a day), task
 * rewards taken (20 each), each member who did anything (30), and gifts (1 per 100 coins) that may make at most
 * `giftPct`% of the total. days: [{ user, metric, n }] (one row per member, day and metric).
 */
export function challengeScoreOf(days, tasks, giftPct = 10) {
  let room = 0;
  let chat = 0;
  let peers = 0;
  let giftRaw = 0;
  const people = new Set();
  for (const d of days) {
    const n = Number(d.n) || 0;
    if (n <= 0) continue;
    people.add(d.user);
    if (d.metric === 'room_min') room += Math.min(n, 60);
    else if (d.metric === 'chat') chat += Math.min(n, 25) * 2;
    else if (d.metric === 'peers') peers += Math.min(n, 10) * 3;
    else if (d.metric === 'gift_coins') giftRaw += Math.floor(n / 100);
  }
  const rest = room + chat + peers + tasks * 20 + people.size * 30;
  // gift / (rest + gift) ≤ pct  ⇔  gift ≤ rest × pct / (100 − pct)
  const gifts = giftPct >= 100 ? giftRaw : Math.min(giftRaw, Math.floor((rest * giftPct) / (100 - giftPct)));
  return { total: rest + gifts, parts: { room, chat, peers, tasks: tasks * 20, people: people.size * 30, gifts } };
}

// --- Aile Faz 5: özgün ekosistem (the owners' spec §12, §17, §18) ----------------------------------------------------

/** Aile Hazinesi's four chests: what each costs in union points (ABP). The panel changes the costs. */
export const CHEST_TIERS = Object.freeze([
  { tier: 1, name: 'Bronz Sandık', abp: 100 },
  { tier: 2, name: 'Gümüş Sandık', abp: 300 },
  { tier: 3, name: 'Altın Sandık', abp: 700 },
  { tier: 4, name: 'Elmas Sandık', abp: 1_500 },
]);
/** Birlik Anıtı's five stages (spec §17): the month's points each needs and what it gives (experience, union points). */
export const MONUMENT_STAGES = Object.freeze([
  { n: 1, name: 'Temel Taşı', goal: 500, axp: 300, abp: 20 },
  { n: 2, name: 'Birlik Sütunları', goal: 1_500, axp: 600, abp: 40 },
  { n: 3, name: 'Aile Mührü', goal: 3_500, axp: 1_000, abp: 80 },
  { n: 4, name: 'Işık Kulesi', goal: 7_000, axp: 1_500, abp: 120 },
  { n: 5, name: 'Birlik Anıtı', goal: 12_000, axp: 3_000, abp: 250 },
]);
/** "500, 1500, …" → `n` whole numbers, each above the one before (the first above 0), or null. */
export function risingOf(v, n, max = 100_000_000) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim().replace(/\./g, '')) : null;
  if (!xs || xs.length !== n || xs.some((x) => !/^\d{1,9}$/.test(x))) return null;
  const ns = xs.map(Number);
  return ns.some((x, i) => x < 1 || x > max || (i > 0 && x <= ns[i - 1])) ? null : ns;
}
/** "300, 600, …" → `n` whole numbers from 0, or null. */
export function amountsOf(v, n, max = 1_000_000) {
  const xs = typeof v === 'string' ? v.split(',').map((x) => x.trim().replace(/\./g, '')) : null;
  if (!xs || xs.length !== n || xs.some((x) => !/^\d{1,7}$/.test(x))) return null;
  const ns = xs.map(Number);
  return ns.some((x) => x > max) ? null : ns;
}
/**
 * A month's Anıt points from what members did on each day (spec §17: tasks, the family room together, different
 * members, social activity and coming back; never coins): room minutes (1, at most 60 a member a day), valid chat
 * lines (2, at most 25), people talked to (3, at most 10), a day's visit (5), a task reward (10) and each member who
 * did anything that day (10). days: [{ user, day, metric, n }]; tasks: the task rewards taken in the month.
 */
export function monumentPointsOf(days, tasks) {
  let pts = 0;
  const active = new Set();
  for (const d of days) {
    const n = Number(d.n) || 0;
    if (n <= 0) continue;
    active.add(`${d.user}:${d.day}`);
    if (d.metric === 'room_min') pts += Math.min(n, 60);
    else if (d.metric === 'chat') pts += Math.min(n, 25) * 2;
    else if (d.metric === 'peers') pts += Math.min(n, 10) * 3;
    else if (d.metric === 'visit') pts += 5;
  }
  return pts + tasks * 10 + active.size * 10;
}
/** The stage `points` reach in `goals` (0: none yet). */
export const stageOf = (goals, points) => goals.filter((g) => points >= g).length;
