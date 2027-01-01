// A server room's rules (rooms.rules, jsonb), set in Oda ayarları and Moderasyon and read by every phone in the room
// (rooms.mjs out → app lib/live roomOf). Unknown or broken values fall back to the defaults, so an old row or a
// bad write never breaks a room. In step with the app (data/catalog ROOM_LIMITS, MIC_PERMISSION_MIN_LEVEL,
// BOSS_SEAT_MIN_LEVEL; store MyRoom); app tests/server-catalog.test.ts fails when they drift.
//
//   micPermission  'everyone' | 'members'   who may take a mic (members: the room's members and staff; Lv.4)
//   bossSeat       boolean                  Patron koltuğu on (Lv.3; boss-seat.mjs)
//   bossMode       'auto' | 'invite'        Otomatik: gifts decide who sits; Davet: the owner seats someone
//   ownerSeatOnly  boolean                  the crowned mic 1 (seat 0) only for the owner, as before 14 Dec 2026; off
//                                           (default): anyone takes it like any other mic, the owner coming back moves
//                                           them to a free mic (rooms.mjs ownSeat)
//   joinMode       'open' | 'apply' | 'closed'   how someone becomes a room member
//   manageMembers  'owner' | 'admins'       who answers and removes members
//   manageFunctions 'owner' | 'admins'      who uses the room's tools (yavaş mod, kelime filtresi, oyunlar)
//   autoRemoveDays 0 | 7 | 14 | 30          a member who didn't come in that long is dropped (0: never; staff never)
//   limit          number | null            most people in the room at once (null: the level's most)
//   profileVisible boolean                  the room shows on the owner's profile
//   videoPrivacy   boolean                  phones block screenshots and screen recording in the room
//   bot            boolean                  each phone shows the room's welcome and rules on entry
//   slowMode       boolean                  one chat line per 10 seconds for everyone but staff
//   words          string[]                 the room's own forbidden words (chat lines with them are dropped)
//   entryEffects   'all' | 'light' | 'off'  how much of an entrant's entry effect the room shows (Rütbe şartnamesi §9:
//                                           the owner limits it): all, the banner only (no full-screen clip), none
import { HttpError, int } from './core.mjs';
import { levelsRev, roomDoc } from './levels.mjs';
import { roomNumbersOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { FRAMES, LAYOUTS, NEW_LAYOUTS_SINCE, versionAtLeast } from './room-level-rules.mjs';

/** A level no room reaches: what the owners closed in the panel (Oda seviyeleri). */
const CLOSED = 99;
/**
 * The rooms' numbers now (the panel's Oda seviyeleri): mic and boss seat levels (CLOSED: nobody's), words, people per
 * level.
 */
export const roomNumbers = () => {
  const n = roomNumbersOf(live());
  const { off } = roomDoc();
  return { ...n, ...(off.mic && { micMinLevel: CLOSED }), ...(off.boss && { bossMinLevel: CLOSED }) };
};
const NEW_LAYOUTS = new Set(LAYOUTS.filter((l) => l.isNew).map((l) => l.id));
/** Older apps can't draw the new layouts: they wait, whatever their level, until Zorunlu sürüm is their first version. */
export const newLayoutsOpen = (s = live()) => versionAtLeast(s?.minVersion, NEW_LAYOUTS_SINCE);
/**
 * The level layout `id` opens at now: null when closed or still waiting, undefined when this server doesn't know it.
 * The level given in the panel is kept meanwhile, so the day the version is required it opens by itself (owners, 1 Jan
 * 2027: "zorunlu sürüm yapınca açılsın").
 */
export const layoutLevel = (id, s = live()) => (NEW_LAYOUTS.has(id) && !newLayoutsOpen(s) ? null : roomDoc().opens[`layout:${id}`]);
/** The refusal for what opens at `level`: `opens` ("… Lv.4 odada açılır"), or `closed` when no level opens it. */
export const opensText = (level, opens, closed) => (level === null || level >= CLOSED ? closed : opens);

/**
 * GET /api/catalog `rooms`: what each room level gives. `micMinLevel`, `bossMinLevel`, `caps`, `staff` and `superCap` as
 * older apps read them (1–15 always, or they drop the whole object); the rest from the app after 1.2.13, which keeps
 * its compiled values for a field it doesn't get. A level null: closed.
 */
export function roomLevelCatalog(s = live()) {
  const { micMinLevel, bossMinLevel, caps } = roomNumbersOf(s);
  const d = roomDoc();
  const part = (p) => Object.fromEntries(Object.entries(d.opens).filter(([k]) => k.startsWith(p)).map(([k, v]) => [k.slice(p.length), v]));
  return {
    micMinLevel,
    bossMinLevel,
    caps,
    staff: d.levels.map((l) => l.staff),
    // The lowest level's: an app up to 1.2.13 holds one number for every level. The newer one reads `supers`.
    superCap: Math.min(...d.levels.map((l) => l.supers)),
    supers: d.levels.map((l) => l.supers),
    names: d.levels.map((l) => l.name),
    djs: d.levels.map((l) => l.dj),
    mics: d.levels.map((l) => l.mics),
    agencyMics: d.agencyMics,
    seatColors: d.levels.map((l) => l.seatColors),
    layouts: Object.fromEntries(Object.keys(part('layout:')).map((id) => [id, layoutLevel(id, s)])),
    themes: { sade: 1, ...part('theme:') },
    rights: { ...part('right:'), boss: d.off.boss ? null : bossMinLevel, mic: d.off.mic ? null : micMinLevel, title: d.off.title ? null : (Number.isSafeInteger(s?.titleRoomLevel) ? s.titleRoomLevel : 10) },
    frames: FRAMES.map((id) => ({ id, level: d.opens[`frame:${id}`] })),
    rev: levelsRev(),
  };
}

/** Members (and the people limit) a room of each level may have: app data/catalog ROOM_LIMITS[].members. */
export const ROOM_MEMBER_CAPS = [50, 100, 200, 300, 500, 600, 800, 1_200, 1_350, 1_500, 1_750, 2_000, 2_500, 3_000, 5_000];
export const memberCap = (level, caps = roomNumbers().caps) => caps[Math.min(Math.max(Number(level) || 1, 1), caps.length) - 1];
/**
 * Until the panel changes them (Oda seviyeleri): everyone who runs a room of each level, the owner included (owners, 15 Dec 2026: "1 seviye 3 (1 ajans sahibi 1 süper
 * yönetici) / 2 seviye 4 / 3 seviye 5 …"): the owner, its Süper Yöneticiler (superCap) and Yönetici for the
 * rest. app data/catalog ROOM_LIMITS[].staff, which the app checks first; POST /api/rooms/admin checks it too, and the
 * catalog sends it (rooms.staff) so a newer app shows the server's numbers.
 */
export const ROOM_STAFF_CAPS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20];
const capAt = (caps, level) => caps[Math.min(Math.max(Number(level) || 1, 1), caps.length) - 1];
export const staffCap = (level) => capAt(roomDoc().levels.map((l) => l.staff), level);
/** Süper Yönetici a room of each level may have (inside the total above): one, until the panel changes it. */
export const superCap = (level) => capAt(roomDoc().levels.map((l) => l.supers), level);
/** room_admins rows (Yönetici and Süper Yönetici together, the owner is not one) a room of each level may have. */
export const adminCap = (level) => staffCap(level) - 1;
/** "Lv.1 odada en fazla 3 yetkili olabilir: sen, 1 Süper Yönetici ve 1 Yönetici" (the refusals and the docs say it). */
export const staffCapText = (level) => {
  const n = staffCap(level);
  const supers = superCap(level);
  const admins = n - 1 - supers;
  return admins ? `Lv.${level} odada en fazla ${n} yetkili olabilir: sen, ${supers} Süper Yönetici ve ${admins} Yönetici` : `Lv.${level} odada en fazla ${n} yetkili olabilir: sen ve ${supers} Süper Yönetici`;
};
/** The people limits Oda ayarları offers (app components/room/owner "Katılımcı limiti"). */
export const LIMIT_OPTIONS = [50, 100, 200, 300, 500, 1_200, 2_000, 5_000];
export const MIC_PERMISSION_MIN_LEVEL = 4;
export const BOSS_SEAT_MIN_LEVEL = 3;
/** Seconds between two chat lines of one person while slow mode is on. */
export const SLOW_MODE_SECONDS = 10;
const MAX_WORDS = 30;

export const RULE_DEFAULTS = Object.freeze({
  micPermission: 'everyone',
  bossSeat: false,
  bossMode: 'auto',
  ownerSeatOnly: false,
  joinMode: 'open',
  manageMembers: 'admins',
  manageFunctions: 'admins',
  autoRemoveDays: 0,
  limit: null,
  profileVisible: true,
  videoPrivacy: false,
  bot: false,
  slowMode: false,
  words: Object.freeze([]),
  entryEffects: 'all',
});

const ONE_OF = {
  micPermission: ['everyone', 'members'],
  bossMode: ['auto', 'invite'],
  joinMode: ['open', 'apply', 'closed'],
  manageMembers: ['owner', 'admins'],
  manageFunctions: ['owner', 'admins'],
  autoRemoveDays: [0, 7, 14, 30],
  entryEffects: ['all', 'light', 'off'],
};
const BOOLS = ['bossSeat', 'ownerSeatOnly', 'profileVisible', 'videoPrivacy', 'bot', 'slowMode'];
/** Rules the room's staff may change (when the owner lets admins run the room's tools); the rest are the owner's. */
const STAFF_RULES = ['slowMode', 'words'];

/** A forbidden word as kept and compared: trimmed, lower case (Turkish), single spaces. */
export const normWord = (w) => String(w).trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
const wordOk = (w) => w.length >= 2 && w.length <= 20 && /^[\p{L}\p{N} ]+$/u.test(w);

/**
 * How a room of `roomType` with `rules` takes members: an Özel oda's open membership is by application, since its door
 * is for its members (and a member skips its password); else anyone would let themselves in with one call. Closed
 * stays closed.
 */
export const joinModeOf = (roomType, rules) => (roomType === 'private' && rules.joinMode === 'open' ? 'apply' : rules.joinMode);

/**
 * The mic someone (`who`) may be put on in `room`, from input: 0–99, 0 being the crowned mic 1. Since 14 Dec 2026 mic 0
 * is anyone's like the others (owners: events run while the owner is away or waits on the Balkon); the owner may keep
 * it to themself (ownerSeatOnly), as it was before. Throws a 400 for a wrong number or someone else on a kept mic 0.
 */
export function micFor(room, v, who) {
  const seat = int(v, 0, 99);
  if (seat === null) throw new HttpError(400, 'Geçersiz koltuk');
  if (seat === 0 && who !== room.owner && rulesOf(room.rules).ownerSeatOnly) throw new HttpError(400, OWNER_SEAT_KEPT);
  return seat;
}
export const OWNER_SEAT_KEPT = 'Bu koltuk oda sahibine ayrılmış; boş başka bir mikrofon seç';

/** The room's rules as stored, every field filled in (a broken stored value reads as its default). */
export function rulesOf(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = { ...RULE_DEFAULTS, words: [] };
  for (const [k, list] of Object.entries(ONE_OF)) if (list.includes(r[k])) out[k] = r[k];
  for (const k of BOOLS) if (typeof r[k] === 'boolean') out[k] = r[k];
  if (Number.isInteger(r.limit) && LIMIT_OPTIONS.includes(r.limit)) out.limit = r.limit;
  if (Array.isArray(r.words)) out.words = [...new Set(r.words.filter((w) => typeof w === 'string').map(normWord).filter(wordOk))].slice(0, Math.max(MAX_WORDS, roomNumbers().wordsMax));
  return out;
}

/**
 * Checks a change to the rules from someone of rank `rank` (3 owner, 2 Süper Yönetici, 1 Yönetici) in a room of
 * `level` with the rules `now`; returns the rules after it. Refused (nothing changes) when a value is wrong, the
 * room's level is too low for it or the person may not change that rule. `roomType`: the room's type after the change.
 */
export function applyRules(now, patch, { rank, level, roomType = null }) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, 'Geçersiz oda ayarı');
  const keys = Object.keys(patch);
  if (!keys.length) throw new HttpError(400, 'Değişiklik yok');
  const next = { ...now, words: [...now.words] };
  const n = roomNumbers();
  for (const k of keys) {
    const v = patch[k];
    const staffRule = STAFF_RULES.includes(k);
    if (staffRule ? rank < 1 || (now.manageFunctions === 'owner' && rank < 3) : rank < 3) {
      throw new HttpError(403, staffRule ? 'Bu ayarı oda sahibi veya yetkili yöneticiler değiştirir' : 'Bu ayarı yalnızca oda sahibi değiştirir');
    }
    if (ONE_OF[k]) {
      if (!ONE_OF[k].includes(v)) throw new HttpError(400, 'Geçersiz oda ayarı');
      if (k === 'micPermission' && v === 'members' && level < n.micMinLevel) throw new HttpError(403, opensText(n.micMinLevel, `Mikrofon izni Lv.${n.micMinLevel} odada açılır`, 'Mikrofon izni şu an kapalı'));
      // An Özel oda takes members only by application (joinModeOf): saying no application is needed would be untrue.
      if (k === 'joinMode' && v === 'open' && roomType === 'private') throw new HttpError(403, 'Özel odada üyelik başvuruyla olur; herkese açık üyelik için önce oda tipini değiştir');
      next[k] = v;
    } else if (BOOLS.includes(k)) {
      if (typeof v !== 'boolean') throw new HttpError(400, 'Geçersiz oda ayarı');
      if (k === 'bossSeat' && v && level < n.bossMinLevel) throw new HttpError(403, opensText(n.bossMinLevel, `Patron koltuğu Lv.${n.bossMinLevel} odada açılır`, 'Patron koltuğu şu an kapalı'));
      next[k] = v;
    } else if (k === 'limit') {
      if (v !== null && !LIMIT_OPTIONS.includes(v)) throw new HttpError(400, 'Geçersiz katılımcı limiti');
      if (v !== null && v > memberCap(level, n.caps)) throw new HttpError(403, `Lv.${level} oda en fazla ${memberCap(level, n.caps).toLocaleString('tr-TR')} kişi alabilir`);
      next.limit = v;
    } else if (k === 'words') {
      if (!Array.isArray(v) || v.length > n.wordsMax || !v.every((w) => typeof w === 'string')) throw new HttpError(400, `En fazla ${n.wordsMax} yasaklı kelime eklenebilir`);
      const words = v.map(normWord);
      if (!words.every(wordOk)) throw new HttpError(400, 'Yasaklı kelime 2–20 harf ya da rakam olmalı');
      next.words = [...new Set(words)];
    } else {
      throw new HttpError(400, 'Bilinmeyen oda ayarı');
    }
  }
  return next;
}
