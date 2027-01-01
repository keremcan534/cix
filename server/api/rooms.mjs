// Rooms on the server: who owns them, who manages them, who is kicked or blacklisted. The voice token
// (GET /token) checks this, so a kick is enforced by LiveKit, not only hidden in the app: closing a room ends it
// in LiveKit and a kick or blacklist removes the person from the call (live.mjs RoomService).
//
//   POST /api/rooms        { title, announcement?, roomType?, password? }  → { room }
//   GET  /api/rooms                                                         → { rooms }   (open, fullest first; with room-social.mjs badges)
//   GET  /api/room?id=                                                      → { room }
//   POST /api/rooms/close  { id }                                           → { closed }
//   GET  /api/rooms/managed                                                 → { rooms, adminOpen } (rooms I'm an admin of)
//   POST /api/rooms/open   { room }                                         → { opened, room } (owner or admin opens a resting room)
//   POST /api/rooms/update { id, title?, announcement?, password?, micCount?, layoutId?, mics?, micQueue?, coverId?, theme?, giftEffects? } → { room }
//                          (title, bulletin: owner or Süper Yönetici; password (null = no lock): owner; mic count,
//                          layout and the mic queue on/off: owner or any room admin; the room's phones see it at once)
//   POST /api/rooms/admin  { room, user, admin, super? }                    → { admin, super } (owner only; the level's admins)
//   POST /api/rooms/ban    { room, user, minutes }  (null = blacklist)      → { until }   (owner or admin; not over a higher rank's ban)
//   POST /api/rooms/unban  { room, user }                                   → { banned: false }
//   POST /api/rooms/mute   { room, user, kind: text|voice, minutes|null, reason, description? } → { sanction }
//   POST /api/rooms/unmute { sanction, reason? }                            → { lifted }
//   GET  /api/rooms/mutes?room=                                             → { mutes }    (owner or admin)
//   GET  /api/rooms/staff?room=                                             → { owner, admins, djs, bans? } (bans: staff only)
//   POST /api/rooms/seat   { room, action: remove|move, user, seat? }       → { done }     (owner or admin)
//   POST /api/rooms/seat   { room, action: lock|unlock, seat }              → { lockedSeats }
//   POST /api/rooms/seat   { room, action: take|leave, seat? }              → { seat }     (my own mic: seat-bound tokens)
//   POST /api/rooms/queue  { room, action: join|leave }                     → { queue }    (the mic queue, when on)
//   POST /api/rooms/queue  { room, action: approve|reject, user, seat? }    → { queue }    (owner or admin)
// DJs and the room's music: music.mjs (a DJ plays music and is not staff: none of the above). The Patron koltuğu:
// boss-seat.mjs. A room left without its owner and admins rests after a few minutes: room-autoclose.mjs.
// Ranks (migration 025): owner > Süper Yönetici > Yönetici > everyone else. Staff act only on people below their
// own rank: a Yönetici on members, a Süper Yönetici also on Yöneticiler, the owner on everyone.
// Room mutes are sanctions (sanctions.mjs): their own row, server time, audited. A room admin mutes for up to
// 7 days; the owner also without an end. Nobody mutes the owner or platform staff.
// Seats live in LiveKit, not here: a phone's mic is its own `seat` participant attribute, which room staff can
// set for someone else (taken off the mic, moved, or let up from the mic queue). The room's locked mics, layout,
// mic count and mic queue are kept here and written into the LiveKit room's metadata (pushRoomMeta), which
// LiveKit hands every phone in the room the moment it changes, and again on joining.
import { HttpError, LIVE_SANCTION, PLAN_PER_CALL, SANCTION_SELECT, UUID, auth, blockedBetween, db, env, filesOut, int, limit, publicNoOf, publicText, readJson, sanctionView, sha, text, tx, userId } from './core.mjs';
import { crewSeen } from './crew-rule.mjs';
// live.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { announceRoom, deleteVoiceRoom, presenceNewer, presenceTracked, removeFromVoice, roomPacket, roomService, voiceCounts, voiceParticipants, writeSeat } from './live.mjs';
import { applySanction, applyVoice, audit, liftSanction, videoLayout } from './sanctions.mjs';
import { notify } from './push.mjs';
import { adminCap, applyRules, joinModeOf, memberCap, micFor, opensText, rulesOf, staffCapText, superCap } from './room-rules.mjs';
import { fitPlan, layoutMics } from './seat-settle-rules.mjs';
import { ROOM_COVERS, ROOM_THEMES, ROOM_XP_THRESHOLDS, SEAT_DEFAULT } from './catalog.mjs';
import { pointsAt, roomDoc, roomLevelOf, roomOpens, wealthLevel } from './levels.mjs';
import { live } from './live-settings.mjs';
import { wealthPoints } from './wealth-points.mjs';
import { freeRoomBg } from './room-bgs.mjs';
import { lockMinLevel, mayLockNow } from './vip-lapse.mjs';
// music.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { clearRoomMusic, roomMusic } from './music.mjs';
// dance.mjs reaches this file too; its functions are only used inside handlers, after both have loaded.
import { clearDance, danceState } from './dance.mjs';
// dj-live.mjs imports this file too; endDjLive is only used inside a handler.
import { endDjLive } from './dj-live.mjs';
// room-social.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { withRoomBadges } from './room-social.mjs';
// room-follow.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { roomFollowOf, roomOpened } from './room-follow.mjs';
// pk-cross.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { endCrossPkOfRoom } from './pk-cross.mjs';
import { closeRoomEvents, roomEventBrief } from './events.mjs';
// room-decor.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { shownBackground } from './room-decor.mjs';
// boss-seat.mjs imports this file too; its functions are only used inside handlers, after both have loaded.
import { bossOf, bossRulesChanged, clearBoss } from './boss-seat.mjs';
import { activePins, afkHoldLeft, rankOf as roomRankOf } from './room-rank.mjs';
import { rankOrder } from './room-rank-rules.mjs';
import { dropCall, onCall } from './call-hold.mjs';
import { HELD_OWNER, HELD_ROOM, heldByClosedAgency } from './agency-room-hold.mjs';

const TYPES = ['free', 'stage', 'qa', 'music', 'event', 'private'];
/** LiveKit room name of a server room. */
export const liveKitName = (id) => `oda-${id}`;
/** The app's sample rooms (oda-r1 …) have no row: voice for them only on a development server. */
const PROTOTYPE_ROOMS = env.ALLOW_PROTOTYPE_ROOMS === '1';

// Room levels 1–15. The XP each starts at is Seviye ayarları › Oda (levels.mjs roomPoints; compiled default
// catalog.mjs ROOM_XP_THRESHOLDS). The XP is the owner's (users.room_xp): purchased coins of gifts sent in their open
// rooms, so a reopened room keeps its level.
export { ROOM_XP_THRESHOLDS };
export const ROOM_MAX_LEVEL = ROOM_XP_THRESHOLDS.length;
export const roomLevel = (xp) => roomLevelOf(xp);
/**
 * The room number older apps show as "ID" (app data/catalog roomCode): a hash of this room's own id, so not unique and
 * new every time its owner opens it again. A room's ID now is its owner's own number (out `code`, public-no.mjs);
 * this one is still found while its room is open (public-no.mjs whoIs).
 */
export const roomCode = (id) => String(10_000_000 + [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9_000_000, 7));
const LAYOUT = /^[A-Za-z0-9_-]{1,40}$/;
// A password lock needs a room of the panel's level (Oda seviyeleri, Lv.4 by default) or the `room_password` perk where Seviye
// ayarları give it (VIP 1 and every Rütbe tier until the panel moves it, levels.mjs). The same rule takes a lock off
// once its owner loses it (vip-lapse.mjs).
async function mayLock(me) {
  if (await mayLockNow(me)) return;
  const level = lockMinLevel();
  throw new HttpError(403, level === null ? 'Oda kilidi VIP ya da Rütbe ile açılır' : `Oda kilidi Lv.${level} odada, VIP ya da Rütbe ile açılır`);
}

const out = (r) => ({
  id: r.id,
  // The room's ID: its owner's own number (the same however often it opens; an older app shows roomCode instead).
  code: r.owner_public_no === null || r.owner_public_no === undefined ? roomCode(r.id) : String(r.owner_public_no),
  owner: { id: r.owner, name: r.owner_name, avatarUrl: r.owner_avatar ?? null, publicNo: r.owner_public_no === null || r.owner_public_no === undefined ? null : String(r.owner_public_no) },
  title: r.title,
  announcement: r.announcement,
  roomType: r.room_type,
  hasPassword: !!r.password_hash,
  createdAt: r.created_at,
  closed: !!r.closed_at,
  // Resting for lack of staff (room-autoclose.mjs): only its owner and admins get in, and their coming opens it.
  paused: !!r.paused_at,
  listeners: Number(r.listeners ?? 0),
  level: roomLevel(r.owner_room_xp ?? 0),
  xp: Number(r.owner_room_xp ?? 0),
  // null: the classic grid with as many mics as the level gives.
  micCount: r.mic_count ?? null,
  layoutId: r.layout_id ?? null,
  lockedSeats: (r.locked_seats ?? []).map(Number),
  micQueue: !!r.mic_queue,
  // The look the owner chose: a cover (an app background id; null = none), the theme, gift effects on or off.
  coverId: r.cover_id ?? null,
  theme: r.theme ?? 'chat',
  giftEffects: r.gift_effects !== false,
  // Oda süslemesi and Oda kapağı (room-decor.mjs): the free background chosen (null: the theme's stage), what
  // every phone draws behind the stage now (a paid or the owner's own picture while its term runs, else the free
  // one), and the uploaded card picture (null: the lists show what they did before, coverId's picture or none).
  bgId: r.bg_id ?? null,
  background: shownBackground(r),
  coverUrl: r.cover_url ?? null,
  // Dinamik oda kapağı (Rütbe; room-decor.mjs): the owner's animated card picture while their right holds (an older app
  // reads coverUrl, its still first frame).
  coverAnimUrl: r.cover_anim_url && (r.cover_anim_until === Infinity || (r.cover_anim_until && new Date(r.cover_anim_until).getTime() > Date.now())) ? r.cover_anim_url : null,
  // Oda ayarları and Moderasyon (room-rules.mjs), the same for every phone; the Patron koltuğu (boss-seat.mjs):
  // boss, the holder (what older apps read), and bossSeat, its mode, sitting and numbers. joinMode is how the room
  // takes members now (an Özel oda's open is by application), so every app's button and Oda ayarları say Başvur.
  rules: rulesOut(r),
  ...bossOf(r),
});
/** The room's rules as phones read them: joinMode as the room takes members now (room-rules.mjs joinModeOf). */
function rulesOut(r) {
  const rules = rulesOf(r.rules);
  return { ...rules, joinMode: joinModeOf(r.room_type, rules) };
}
/**
 * Listeners: LiveKit's own count when it can be read (withVoiceCounts), else its webhooks (live.mjs room_presence).
 * bg_paid is a scalar subquery, not EXISTS: for a long list (Odalar, every phone every 6 s) Postgres turned the EXISTS
 * into a hashed subplan that read every permanent item of every kind on each read (perf audit, Dec 2026); this way it
 * is one probe of entitlements_permanent per room.
 */
const SELECT = `SELECT r.*, u.name AS owner_name, u.avatar_url AS owner_avatar, u.room_xp AS owner_room_xp, u.public_no AS owner_public_no,
                       b.name AS boss_name, b.avatar_url AS boss_avatar,
                       (SELECT count(*) FROM room_presence p WHERE p.room = 'oda-' || r.id::text) AS listeners,
                       d.pick AS bg_pick, d.custom_url AS bg_custom_url, d.custom_until AS bg_custom_until, d.custom_until > now() AS bg_custom_live,
                       (SELECT max(e.ends_at) FROM entitlements e WHERE e.user_id = r.owner AND e.kind = 'roombg' AND e.sku = d.pick
                           AND e.revoked_at IS NULL AND e.starts_at <= now() AND e.ends_at > now()) AS bg_paid_until,
                       coalesce((SELECT true FROM entitlements e WHERE e.user_id = r.owner AND e.kind = 'roombg' AND e.sku = d.pick
                           AND e.revoked_at IS NULL AND e.starts_at <= now() AND e.ends_at IS NULL LIMIT 1), false) AS bg_paid
                  FROM rooms r JOIN users u ON u.id = r.owner LEFT JOIN users b ON b.id = r.boss_id LEFT JOIN room_decor d ON d.owner = r.owner`;

/**
 * Puts LiveKit's people count on the rows of rooms it has open now (rooms it doesn't have keep room_presence's), but
 * not on a room whose people changed after that count was asked for: room_presence already has the change.
 */
async function withVoiceCounts(rows) {
  const n = await voiceCounts();
  if (!n) return rows;
  return rows.map((r) => (n.has(liveKitName(r.id)) && !presenceNewer(liveKitName(r.id)) ? { ...r, listeners: n.get(liveKitName(r.id)) } : r));
}
// Room social (room-social.mjs) lists rooms the same way: Odalarım › Katıl.
export { out as roomOut, SELECT as ROOM_SELECT, withVoiceCounts };

export async function roomRow(id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(400, 'Geçersiz oda');
  const r = await db.query(`${SELECT} WHERE r.id = $1`, [id]);
  if (!r.rowCount) throw new HttpError(404, 'Oda bulunamadı');
  return r.rows[0];
}
const isAdmin = async (roomId, uid) => (await db.query('SELECT 1 FROM room_admins WHERE room_id = $1 AND user_id = $2', [roomId, uid])).rowCount > 0;
/**
 * Why `uid` (the owner or one of the room's admins) can't open the room now that it rests for lack of staff
 * (room-autoclose.mjs), as [status, Turkish sentence], or null. Owners, 17 Dec 2026: an admin opens it while the owner
 * is away (Canlı ayarlar › Odalar room_admin_open, on by default); it opens as the owner's room. Never: a room its owner
 * or staff closed for good (closed_at), the room of an owner whose account is deleted or suspended (account_ban), for
 * someone kicked from it or blocked with its owner; nor, for anyone, its owner included, the room of a closed agency
 * (agency-room-hold.mjs, owners, 20 Dec 2026).
 */
async function openRefusal(room, uid) {
  if (room.closed_at) return [410, 'Bu oda kapatıldı; yeniden açılamaz'];
  if (await heldByClosedAgency(room.owner)) return [403, HELD_ROOM];
  const owner = room.owner === uid;
  if (!owner && !(await isAdmin(room.id, uid))) return [403, 'Odayı yalnızca oda sahibi ve yöneticileri açabilir'];
  if (owner) return null;
  if (!live().roomAdminOpen) return [403, 'Kapanan odayı şu an yalnızca oda sahibi açabilir'];
  const barred = await adminBarred(room, uid);
  if (barred === 'owner') return [403, 'Oda sahibinin hesabı askıda; oda şu an açılamaz'];
  return barred ? [403, 'Bu odaya giremezsin'] : null;
}
/**
 * Why the room's admin `uid` can't act in its owner's place now (opening the resting room, an event application in
 * events.mjs): 'owner' (their account is deleted or suspended), 'me' (kicked from the room, or blocked with the owner),
 * or null.
 */
export async function adminBarred(room, uid) {
  const o = await db.query(
    `SELECT u.deleted_at IS NOT NULL OR EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = u.id AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION}) AS out
       FROM users u WHERE u.id = $1`,
    [room.owner],
  );
  if (!o.rowCount || o.rows[0].out) return 'owner';
  if ((await db.query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [room.id, uid])).rowCount) return 'me';
  return (await blockedBetween(room.owner, uid)) ? 'me' : null;
}
/**
 * Opens a resting room for its owner or admin `uid` (openRefusal said yes). Two admins at once: one opens it, the
 * other finds it open; the one that opened it is audited ('room_open', with who: owner or admin). True when it opened.
 */
async function openResting(room, uid) {
  const r = await db.query('UPDATE rooms SET paused_at = NULL, no_staff_since = NULL WHERE id = $1 AND paused_at IS NOT NULL AND closed_at IS NULL RETURNING id', [room.id]);
  if (!r.rowCount) return false;
  const owner = room.owner === uid;
  await audit(db, { actor: uid, role: owner ? 'room_owner' : 'room_admin', action: 'room_open', target: owner ? null : room.owner, detail: { room: room.id, by: owner ? 'owner' : 'admin' } });
  return true;
}
/** Owner 3, Süper Yönetici 2, Yönetici 1, anyone else 0. */
const OWNER = 3;
const SUPER = 2;
export async function rankOf(room, uid) {
  if (room.owner === uid) return OWNER;
  const r = await db.query('SELECT super FROM room_admins WHERE room_id = $1 AND user_id = $2', [room.id, uid]);
  return r.rowCount ? (r.rows[0].super ? SUPER : 1) : 0;
}
/** The audit role of a rank. */
const roleOfRank = (rank) => (rank === OWNER ? 'room_owner' : 'room_admin');
/** My rank in the room; refused unless I'm room staff. */
async function staffRank(room, me) {
  const rank = await rankOf(room, me);
  if (!rank) throw new HttpError(403, 'Bu işlem için oda yetkisi gerekli');
  return rank;
}
/** Refused unless `target` is below my rank (`mine`). */
async function mustOutrank(room, mine, target, what) {
  if (target === room.owner) throw new HttpError(403, `Oda sahibine ${what}`);
  if ((await rankOf(room, target)) >= mine) throw new HttpError(403, `Kendi yetkindeki ya da üstündeki birine ${what}`);
}
/**
 * Lifting a ban or a mute: only what I could have given myself. The owner lifts anything; anyone else never their own,
 * nobody at or above their rank, and nothing given by someone ranked above them (`by`: who gave it).
 */
async function mayUndo(room, mine, me, target, by, selfText, higherText) {
  if (mine === OWNER) return;
  if (target === me) throw new HttpError(403, selfText);
  await mustOutrank(room, mine, target, 'bu işlemi yapamazsın');
  if (by && by !== me && (await rankOf(room, by)) > mine) throw new HttpError(403, higherText);
}

const ROOM_NAME = /^oda-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const queueOf = async (roomId) =>
  (await db.query('SELECT user_id FROM room_mic_queue WHERE room_id = $1 ORDER BY created_at, user_id LIMIT 50', [roomId])).rows.map((x) => x.user_id);
/**
 * Writes the room's locked mics, layout, classic mic count and mic queue into the LiveKit room's metadata. LiveKit
 * hands it to every phone in the room as soon as it changes and to each phone that joins, so all phones draw the
 * same mics without asking (app lib/live/room-bus parseRoomMeta). False when LiveKit doesn't have the room open
 * (nobody in it: the next one in gets it from room_started, live.mjs) or can't be reached. Never throws.
 */
export async function pushRoomMeta(roomId) {
  try {
    // The seat color only while the room has it (bought, not run out: room-seat-color.mjs); else the default.
    const r = (
      await db.query(
        `SELECT locked_seats, layout_id, mic_count, mic_queue, video,
                CASE WHEN EXISTS (SELECT 1 FROM room_seat_colors s WHERE s.room_id = rooms.id AND s.color = rooms.seat_color AND (s.ends_at IS NULL OR s.ends_at > now()))
                     THEN seat_color END AS seat_color
           FROM rooms WHERE id = $1`,
        [roomId],
      )
    ).rows[0];
    if (!r) return false;
    const music = await roomMusic(roomId);
    const dance = await danceState(roomId, music, r.video);
    // The music's files go out at this server's address, like every answer (core.mjs filesOut).
    const metadata = filesOut(
      JSON.stringify({
        lockedSeats: (r.locked_seats ?? []).map(Number),
        layoutId: r.layout_id ?? null,
        micCount: r.mic_count ?? null,
        micQueue: !!r.mic_queue,
        queue: await queueOf(roomId),
        music,
        // The Dans Pisti floor while a ready-made track plays (dance.mjs); an older app ignores it. No floor: not written.
        ...(dance && { dance }),
        // The shared YouTube screen (room-video.mjs): checked when it was written.
        video: r.video ?? null,
        // The empty mics' color (room-seat-color.mjs), the default by its id: an older app drew none as turquoise.
        seatColor: r.seat_color ?? SEAT_DEFAULT,
      }),
    );
    const name = liveKitName(roomId);
    return await roomService('UpdateRoomMetadata', { room: name, metadata }, { roomAdmin: true, room: name });
  } catch (e) {
    console.error('livekit UpdateRoomMetadata', roomId, String(e).slice(0, 200));
    return false;
  }
}
/**
 * Someone was given a voice token for the room: its metadata is written again a moment later, at most once per
 * META_REFRESH_MS a room (owners, 21 Nov 2026: a room that had bought Turkuaz showed its seats silver until the layout
 * changed). The metadata is otherwise written only when the room starts (the room_started webhook) and when something
 * in it changes; one write LiveKit missed (a webhook late or lost, LiveKit busy) left every phone joining after it with
 * the default seat color, no locked mics and no queue until the next change. Not awaited; pushRoomMeta never throws.
 */
const META_REFRESH_MS = Number(env.ROOM_META_REFRESH_MS ?? 30_000);
const META_JOIN_DELAY_MS = Number(env.ROOM_META_JOIN_DELAY_MS ?? 2_000);
const metaWritten = new Map();
export function refreshRoomMetaSoon(name) {
  const m = ROOM_NAME.exec(name);
  if (!m) return;
  const now = Date.now();
  if (now - (metaWritten.get(m[1]) ?? 0) < META_REFRESH_MS) return;
  if (metaWritten.size > 5000) metaWritten.clear();
  metaWritten.set(m[1], now);
  // After the joiner's connect, so the first one in finds the LiveKit room there to write to.
  setTimeout(() => void pushRoomMeta(m[1]), META_JOIN_DELAY_MS).unref();
}
/** Someone left the voice room: off its mic queue. */
export async function leftVoiceRoom(name, identity) {
  const m = ROOM_NAME.exec(name);
  if (!m || !UUID.test(identity)) return;
  const r = await db.query('DELETE FROM room_mic_queue WHERE room_id = $1 AND user_id = $2', [m[1], identity]);
  if (r.rowCount) await pushRoomMeta(m[1]);
}
/**
 * LiveKit opened the room (someone joined it while empty): nobody waits for a mic yet, no music plays and the shared
 * screen is empty; it gets the room's mics.
 */
export async function voiceRoomStarted(name) {
  const m = ROOM_NAME.exec(name);
  if (!m) return;
  await db.query('DELETE FROM room_mic_queue WHERE room_id = $1', [m[1]]);
  await clearRoomMusic(m[1]);
  await clearDance(m[1]);
  await db.query('UPDATE rooms SET video = NULL WHERE id = $1 AND video IS NOT NULL', [m[1]]);
  await pushRoomMeta(m[1]);
}
/** A made-up or deleted account gets a 404, not a room_admins / room_bans row. */
async function mustExist(uid) {
  if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [uid])).rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
}
/** One seat change in LiveKit (live.mjs writeSeat); false when LiveKit doesn't have the room or the person. */
async function seatWrite(room, identity, seat, p = undefined, how = undefined) {
  if (!env.LIVEKIT_API_URL) throw new HttpError(503, 'Ses sunucusu şu an bağlı değil');
  try {
    return await writeSeat(room, identity, seat, p, how);
  } catch (e) {
    console.error('livekit seat', room, String(e).slice(0, 200));
    throw new HttpError(502, 'Ses sunucusuna şu an ulaşılamadı');
  }
}
/**
 * Seat changes in one room run one after another, so two can't both find the same mic free: a mic taken, staff moving
 * someone or letting them up from the mic queue, a mic invite accepted (room-social.mjs). `fn` must not ask for the
 * turn again: it would wait for itself.
 */
const seatTurns = new Map();
export function inTurn(roomId, fn) {
  const run = (seatTurns.get(roomId) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  seatTurns.set(roomId, tail);
  void tail.then(() => seatTurns.get(roomId) === tail && seatTurns.delete(roomId));
  return run;
}
/**
 * My own mic (POST /api/rooms/seat take | leave), for an app whose voice token is seat-bound (GET /token?seats=1): the
 * server checks the mic is mine to take and gives the right to speak with it (live.mjs writeSeat). Mic 0 (the crowned
 * mic 1) is anyone's unless the owner keeps it (room-rules.mjs micFor); a locked or taken mic is no one's, but the owner
 * tapping "Koltuğuma geç" on mic 0 (`b.tap`) moves whoever sits there to mic `b.bump` (the owner's phone picks a free
 * one; else the Balkon) and the room hears of it ('ownerSeat' packet). Just coming into the room moves nobody (ownerEntry). With the mic queue on (always in a Sahne room) a member off the mics asks
 * there; a members-only mic needs membership; someone taken off for AFK waits out the hold. Staff skip the last
 * three, as the app lets them. A mute leaves me sitting without the right to speak (sanctions.mjs voicePermission).
 * Answers the mic I am on now (null: none).
 */
async function ownSeat(room, me, b) {
  limit(`roomseat:${me}`, 60, 'Çok sık işlem yaptın, biraz bekle');
  if (!env.LIVEKIT_API_URL) throw new HttpError(503, 'Ses sunucusu şu an bağlı değil');
  const name = liveKitName(room.id);
  return inTurn(room.id, async () => {
    let people;
    try {
      people = await voiceParticipants(name);
    } catch (e) {
      console.error('livekit ListParticipants', name, String(e).slice(0, 200));
      throw new HttpError(502, 'Ses sunucusuna şu an ulaşılamadı');
    }
    const mine = people.find((p) => p.identity === me);
    if (!mine) throw new HttpError(409, 'Önce odanın sesine bağlan, sonra mikrofona geç');
    if (b.action === 'leave') {
      if (mine.seat !== null) await seatWrite(name, me, null, mine);
      return null;
    }
    const seat = micFor(room, b.seat, me);
    if (mine.seat === seat) return seat;
    let locked = (room.locked_seats ?? []).map(Number);
    if (locked.includes(seat)) {
      if (!(seat === 0 && room.owner === me)) throw new HttpError(409, 'Bu mikrofon kilitli; başka bir koltuk seç');
      // The owner sitting on their crowned mic lifts its lock (unlockCrown).
      await unlockCrown(room.id, me);
      locked = locked.filter((s) => s !== 0);
    }
    const there = people.find((p) => p.identity !== me && p.seat === seat);
    // The owner's own tap on their crowned mic: whoever sits there makes way (ownerBump).
    if (there && !(seat === 0 && room.owner === me)) throw new HttpError(409, 'Bu mikrofon dolu; boş başka bir koltuk seç');
    if (there && ownerEntry(mine, b)) {
      const free = ownerBumpSeat(b.bump, { people, me, locked });
      if (free !== null) await seatWrite(name, me, free, mine);
      throw new HttpError(409, '1. koltukta biri oturuyor, yerinde kaldı; boş bir mikrofona geçebilirsin');
    }
    if (!(await rankOf(room, me))) {
      if (room.mic_queue && mine.seat === null) throw new HttpError(409, 'Bu odada mikrofon sırayla: el kaldır, yetkili seni mikrofona alsın');
      const member = (await db.query("SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2 AND status = 'member'", [room.id, me])).rowCount > 0;
      if (rulesOf(room.rules).micPermission === 'members' && !member) throw new HttpError(403, 'Bu odada mikrofon yalnızca oda üyelerine açık; önce oda üyesi ol');
      const hold = afkHoldLeft(room.id, me);
      if (hold) throw new HttpError(409, `Mikrofonda AFK kaldığın için ${hold} dakika sonra yeniden mikrofona geçebilirsin`);
    }
    if (!(await seatWrite(name, me, seat, mine))) throw new HttpError(409, 'Önce odanın sesine bağlan, sonra mikrofona geç');
    if (there) await ownerBump(room, name, there, ownerBumpSeat(b.bump, { people, me, locked }));
    // On a mic now: no longer waiting in the mic queue.
    if ((await db.query('DELETE FROM room_mic_queue WHERE room_id = $1 AND user_id = $2', [room.id, me])).rowCount) await pushRoomMeta(room.id);
    return seat;
  });
}
/**
 * Whether the owner's take of mic 0 is their phone's own, on coming into the room, not a tap. Apps up to 1.2.13 sent
 * the same request for both, a second or two after connecting, and so took whoever sat there off the mic, camera and
 * all, each time the owner came in (owner, 1 Jan 2027: nobody is moved for that). Those phones take a refusal silently;
 * the free mic they named for the other person is given to the owner instead. A newer app says `tap`.
 */
const OWNER_ENTRY_MS = 8_000;
const ownerEntry = (mine, b) => b.tap !== true && mine.seat === null && mine.joinedAt !== null && Date.now() - mine.joinedAt < OWNER_ENTRY_MS;
/**
 * The room owner sat on their crowned mic 1 (seat 0) while it was locked: the lock comes off, as the owner would
 * have done first. Owners, 15 Dec 2026: mic 1 could be locked (an older app's person card locks the mic it takes
 * someone off, mic 1 too since 14 Dec) but an older app has no way to unlock it, its mic 1 opening no seat menu. The
 * owner taking it, by a tap (ownSeat) or by their phone on entering the room (seat-settle.mjs), unlocks it for every
 * app. Returns whether it was locked.
 */
export async function unlockCrown(roomId, owner) {
  const r = await db.query('UPDATE rooms SET locked_seats = array_remove(locked_seats, 0) WHERE id = $1 AND 0 = ANY(locked_seats) RETURNING id', [roomId]);
  if (!r.rowCount) return false;
  await pushRoomMeta(roomId);
  await audit(db, { actor: owner, role: 'room_owner', action: 'room_seat_unlock', detail: { room: roomId, seat: 0, by: 'owner_sat' } });
  return true;
}
/**
 * Where someone the owner takes mic 0 from goes: mic `v` the owner's phone asked for (it knows the room's layout) when
 * it is a mic 1–99, unlocked and free (the mic the owner leaves counts as free), else null: the Balkon.
 */
export function ownerBumpSeat(v, { people, me, locked }) {
  const seat = int(v, 1, 99);
  if (seat === null || locked.includes(seat)) return null;
  return people.some((p) => p.identity !== me && p.seat === seat) ? null : seat;
}
/**
 * The owner sat on mic 0 where `there` sat: they go to mic `to` (null: the Balkon), in the same seat turn, and every
 * phone in the room hears it (app lib/live/room-bus parseOwnerSeat: a line in the chat, a notice on their phone). A
 * failed write leaves them for seat-settle.mjs, which keeps the owner on mic 0 (the server put them there: noteSeat).
 */
async function ownerBump(room, name, there, to) {
  const done = await seatWrite(name, there.identity, to, there).catch(() => false);
  if (!done && to !== null) await seatWrite(name, there.identity, null, there).catch(() => false);
  await roomPacket(name, { type: 'ownerSeat', user: there.identity, seat: done ? to : null });
}
/**
 * Time for the phones to hear a seat change before what depends on it: mic 1 emptied before the owner is sat there (an
 * app up to 1.2.7 refuses a mic it still draws someone on), everyone moved before the stage shrinks under them.
 */
const SEAT_HEARD_MS = 400;
const seatHeard = () => new Promise((r) => setTimeout(r, SEAT_HEARD_MS));
/**
 * The room goes to `mics` mics: whoever sits beyond them is moved inside, or to the Balkon (seat-settle-rules.mjs
 * fitPlan), in the room's seat turn. Best effort: a voice server that can't be reached doesn't stop the layout.
 */
async function fitSeats(room, mics) {
  if (!env.LIVEKIT_API_URL) return;
  const name = liveKitName(room.id);
  await inTurn(room.id, async () => {
    const people = await voiceParticipants(name);
    if (!people.some((p) => p.seat !== null && p.seat >= mics)) return;
    const row = await roomRow(room.id);
    const locked = (row.locked_seats ?? []).map(Number);
    const plan = fitPlan(people, { mics, owner: row.owner, locked, kept: !!rulesOf(row.rules).ownerSeatOnly });
    for (const [i, m] of plan.entries()) {
      const crown = m.to === 0 && m.identity === row.owner;
      if (crown && locked.includes(0)) await unlockCrown(room.id, row.owner);
      if (crown && i > 0) await seatHeard();
      // One who left meanwhile, or a write that failed, doesn't keep the others outside.
      const done = await seatWrite(name, m.identity, m.to, people.find((p) => p.identity === m.identity)).catch(() => false);
      if (done && m.from === 0) await roomPacket(name, { type: 'ownerSeat', user: m.identity, seat: m.to });
    }
    await seatHeard();
  }).catch((e) => console.error('fit seats', name, String(e).slice(0, 200)));
}
/**
 * Room staff put `target` on mic `seat` (a move, or up from the mic queue), in the room's seat turn: two staff giving
 * the same free mic at once, or someone taking it meanwhile, would otherwise both sit there, and every phone draws
 * only one of them (the other speaks from no mic). A locked mic or one someone else is on is refused (`full`: what
 * the refusal says); the mic they already sit on is fine. `mics`: making room for a smaller layout of that many mics,
 * so only someone sitting beyond it. `guest`: they may speak there without being a member (mic-guests.mjs). False when
 * they aren't in the voice room.
 */
function staffSeat(room, target, seat, { mics = null, guest = false, full = 'Bu mikrofon dolu; boş başka bir koltuk seç' } = {}) {
  if (!env.LIVEKIT_API_URL) throw new HttpError(503, 'Ses sunucusu şu an bağlı değil');
  const name = liveKitName(room.id);
  return inTurn(room.id, async () => {
    let people;
    try {
      people = await voiceParticipants(name);
    } catch (e) {
      console.error('livekit ListParticipants', name, String(e).slice(0, 200));
      throw new HttpError(502, 'Ses sunucusuna şu an ulaşılamadı');
    }
    const them = people.find((p) => p.identity === target);
    if (!them) return false;
    if (mics !== null && (them.seat === null || them.seat < mics)) throw new HttpError(409, 'Bu kişi artık yeni düzenin dışında oturmuyor');
    if (them.seat !== seat) {
      if ((room.locked_seats ?? []).map(Number).includes(seat)) throw new HttpError(409, 'Bu mikrofon kilitli; başka bir koltuk seç');
      if (people.some((p) => p.identity !== target && p.seat === seat)) throw new HttpError(409, full);
    }
    return seatWrite(name, target, seat, them, { guest });
  });
}

/**
 * Wrong room passwords, counted per room across everyone: PW_FAILS wrong in PW_WINDOW_MS close the room's password
 * entry to everyone but its staff and members for PW_LOCK_MS, and its owner hears of it. Kept in this process (a
 * restart forgets them, nothing worse).
 */
const PW_FAILS = 30;
const PW_WINDOW_MS = 10 * 60_000;
const PW_LOCK_MS = 15 * 60_000;
const pwFails = new Map();
/** When the room's password entry opens again (ms), or 0 when it is open. */
function passwordLocked(roomId, now = Date.now()) {
  const x = pwFails.get(roomId);
  return x && x.lockedUntil > now ? x.lockedUntil : 0;
}
function passwordFailed(room, now = Date.now()) {
  if (pwFails.size > 10_000) for (const [k, x] of pwFails) if (x.lockedUntil <= now && now - x.since > PW_WINDOW_MS) pwFails.delete(k);
  const prev = pwFails.get(room.id);
  const x = prev && now - prev.since <= PW_WINDOW_MS ? prev : { n: 0, since: now, lockedUntil: prev?.lockedUntil ?? 0 };
  x.n += 1;
  pwFails.set(room.id, x);
  if (x.n < PW_FAILS || x.lockedUntil > now) return;
  x.lockedUntil = now + PW_LOCK_MS;
  x.n = 0;
  x.since = now;
  console.log('room password entry closed', room.id);
  notify([room.owner], {
    title: room.title || 'Odan',
    body: `Odanın şifresi kısa sürede ${PW_FAILS} kez yanlış denendi; şifreyle giriş ${PW_LOCK_MS / 60_000} dakika kapatıldı. Şifreni değiştirmeni öneririz.`,
    data: { type: 'room_password', room: room.id },
  });
}

/**
 * Whether `u` may join the LiveKit room `name`: a server room that exists and is open, not banned there, the
 * right password for a private room (owner and admins skip it). Other names only with ALLOW_PROTOTYPE_ROOMS=1.
 * A room resting for lack of staff (room-autoclose.mjs) lets only its owner and admins in, and their coming opens it.
 * The room of a closed agency lets nobody in (agency-room-hold.mjs).
 */
export async function voiceAccess(name, u, password) {
  const m = /^oda-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(name);
  if (!m) {
    // A 1v1 call's room (one-on-one.mjs) is only ever joined with the call's own token.
    if (PROTOTYPE_ROOMS && !name.startsWith('call-')) return;
    throw new HttpError(404, 'Oda bulunamadı');
  }
  const r = await db.query('SELECT * FROM rooms WHERE id = $1', [m[1]]);
  if (!r.rowCount) throw new HttpError(404, 'Oda bulunamadı');
  const room = r.rows[0];
  if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
  if (await heldByClosedAgency(room.owner)) throw new HttpError(410, HELD_ROOM);
  const ban = await db.query('SELECT until FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [room.id, u.id]);
  if (ban.rowCount) throw new HttpError(403, ban.rows[0].until ? 'Bu odadan geçici olarak çıkarıldın' : 'Bu odaya giremezsin');
  if (await blockedBetween(room.owner, u.id)) throw new HttpError(403, 'Bu odaya giremezsin');
  const staff = room.owner === u.id || (await isAdmin(room.id, u.id));
  if (room.paused_at) {
    if (!staff) throw new HttpError(410, 'Oda şu an kapalı: yetkilisi gelince açılır');
    // The owner always; an admin as POST /api/rooms/open allows it (older apps open it just by coming in).
    const no = await openRefusal(room, u.id);
    if (no) throw new HttpError(no[0] === 410 ? 410 : 403, no[1]);
    await openResting(room, u.id);
  }
  const member = !staff && (await db.query("SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2 AND status = 'member'", [room.id, u.id])).rowCount > 0;
  // A private room (Özel oda): its staff and members come in; anyone else only with its password, if it has one.
  const privateRoom = room.room_type === 'private';
  if (privateRoom && !staff && !member && !room.password_hash) throw new HttpError(403, 'Bu oda özel: yalnızca oda üyeleri girebilir');
  // Dropped during an outside call and coming back (call-hold.mjs): as if they had never left.
  const already = onCall(room.id, u.id) || (await db.query('SELECT 1 FROM room_presence WHERE room = $1 AND identity = $2', [name, u.id])).rowCount > 0;
  if (room.password_hash && !staff && !(privateRoom && member)) {
    // A short password can't be guessed by trying them all: 10 tries a minute per person and room, and wrong ones
    // counted for the room across everyone (passwordLocked), so many accounts can't share the guessing out.
    limit(`roompw:${room.id}:${u.id}`, 10, 'Çok fazla şifre denemesi, bir dakika sonra tekrar dene');
    const right = sha(`room:${room.id}:${password ?? ''}`) === room.password_hash;
    // While the room's password entry is closed, only someone already inside with the right one gets back in. A 403
    // like a wrong password: every app shows these words and doesn't retry (a 429 would make it try again and again).
    const locked = passwordLocked(room.id);
    if (locked && !(right && already)) throw new HttpError(403, `Bu odaya çok fazla yanlış şifre denendi; ${Math.max(1, Math.ceil((locked - Date.now()) / 60_000))} dakika sonra tekrar dene`);
    if (!right) {
      passwordFailed(room);
      throw new HttpError(403, 'Oda şifresi yanlış');
    }
  }
  // The people limit (Oda ayarları › Katılımcı limiti, else the level's most): staff always get in.
  if (!staff && !already) {
    const level = roomLevel((await db.query('SELECT room_xp FROM users WHERE id = $1', [room.owner])).rows[0]?.room_xp ?? 0);
    const cap = rulesOf(room.rules).limit ?? memberCap(level);
    const counts = await voiceCounts();
    const here = counts?.has(name) && !presenceNewer(name)
      ? counts.get(name)
      : Number((await db.query('SELECT count(*) AS n FROM room_presence WHERE room = $1 AND identity <> $2', [name, u.id])).rows[0].n);
    if (here >= cap) throw new HttpError(403, `Oda dolu (en fazla ${cap.toLocaleString('tr-TR')} kişi)`);
  }
  if (member) await db.query('UPDATE room_members SET seen_at = now() WHERE room_id = $1 AND user_id = $2', [room.id, u.id]);
  // The owner comes into their room: its followers hear that it opened (room-follow.mjs, at most every 6 hours).
  if (room.owner === u.id && !already) void roomOpened(room.id, room.owner);
}

/**
 * Oda üyeleri, $1 the room: its owner (rank 3), Süper Yöneticiler (2), Yöneticiler (1) and members (0), each once.
 * The staff are the room's members whether or not they ever joined (they lead the card's row and the list), so the
 * card's count, its row and the full list (room-members.mjs) count these same people. The member cap counts only
 * the members (rank 0): the owner and staff take no member's place (memberCount).
 */
/**
 * `uid` joins the room's members by its rules (the caller checked the room is open, not theirs, no ban or block):
 * 'member' at once in an open room, 'pending' (a request) in an 'apply' room; a closed or full room throws. Also the
 * heart in the room header (room-follow.mjs), which follows and joins in one tap (owners, 11 Dec 2026).
 */
export async function joinRoomMembers(room, uid) {
  const mode = joinModeOf(room.room_type, rulesOf(room.rules));
  const had = (await db.query('SELECT status FROM room_members WHERE room_id = $1 AND user_id = $2', [room.id, uid])).rows[0]?.status ?? null;
  if (had === 'member') return 'member';
  if (mode === 'closed') throw new HttpError(403, 'Bu oda şu an üye almıyor');
  await purgeMembers(room);
  if (mode === 'open') {
    // The cap counts the members only: the owner and staff take no member's place.
    const cap = memberCap(roomLevel(room.owner_room_xp ?? 0));
    if ((await memberCount(room.id)) >= cap) throw new HttpError(403, `Üye kapasitesi dolu (${cap.toLocaleString('tr-TR')})`);
  }
  const status = mode === 'open' ? 'member' : 'pending';
  await db.query(
    `INSERT INTO room_members (room_id, user_id, status) VALUES ($1, $2, $3)
     ON CONFLICT (room_id, user_id) DO UPDATE SET status = EXCLUDED.status, seen_at = now()`,
    [room.id, uid, status],
  );
  if (status === 'member') refreshRoomVoices(room.id, uid);
  return status;
}

export const ROOM_PEOPLE = `SELECT r.owner AS user_id, 3 AS rank FROM rooms r WHERE r.id = $1
    UNION ALL
    SELECT a.user_id, CASE WHEN a.super THEN 2 ELSE 1 END FROM room_admins a
     WHERE a.room_id = $1 AND a.user_id <> (SELECT owner FROM rooms WHERE id = $1)
    UNION ALL
    SELECT m.user_id, 0 FROM room_members m
     WHERE m.room_id = $1 AND m.status = 'member' AND m.user_id <> (SELECT owner FROM rooms WHERE id = $1)
       AND NOT EXISTS (SELECT 1 FROM room_admins a WHERE a.room_id = m.room_id AND a.user_id = m.user_id)`;
/** How many people the room has (ROOM_PEOPLE without deleted accounts): "Oda üyeleri (n / cap)". */
const peopleCount = async (roomId) =>
  (await db.query(`SELECT count(*)::int AS n FROM (${ROOM_PEOPLE}) p JOIN users u ON u.id = p.user_id WHERE u.deleted_at IS NULL`, [roomId])).rows[0].n;
/** How many of them are members and not the owner or staff: what the member cap counts. */
const memberCount = async (roomId) =>
  (await db.query(`SELECT count(*)::int AS n FROM (${ROOM_PEOPLE}) p JOIN users u ON u.id = p.user_id WHERE u.deleted_at IS NULL AND p.rank = 0`, [roomId])).rows[0].n;

/** Members who stayed away longer than the room allows (rules.autoRemoveDays) are no longer members; staff stay. */
async function purgeMembers(room) {
  const days = rulesOf(room.rules).autoRemoveDays;
  if (!days) return;
  await db.query(
    `DELETE FROM room_members m WHERE m.room_id = $1 AND m.status = 'member' AND m.seen_at < now() - make_interval(days => $2)
       AND NOT EXISTS (SELECT 1 FROM room_admins a WHERE a.room_id = m.room_id AND a.user_id = m.user_id)`,
    [room.id, days],
  );
}
/** Whether `rank` may answer and remove the room's members (rules.manageMembers). */
export const mayManageMembers = (rules, rank) => rank === OWNER || (rules.manageMembers === 'admins' && rank >= 1);
/**
 * Everyone in the room's voice gets their mic right again in this room (the mic permission or the layout's camera
 * changed), or only `only` (their membership changed): who is there as LiveKit lists them, and room_presence when it
 * can't be read. A few at a time, after the answer: a busy room is hundreds of people.
 */
function refreshRoomVoices(roomId, only = null) {
  const name = liveKitName(roomId);
  void (async () => {
    if (only) return void (await applyVoice(only, name));
    const listed = await voiceParticipants(name).catch((e) => (console.error('livekit ListParticipants', name, String(e).slice(0, 200)), null));
    const people = listed ?? (await db.query('SELECT identity FROM room_presence WHERE room = $1', [name])).rows.map((x) => ({ identity: x.identity }));
    const queue = people.filter((p) => UUID.test(p.identity));
    const one = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) await applyVoice(p.identity, name, listed ? { p } : {}).catch((e) => console.error('livekit UpdateParticipant', name, String(e).slice(0, 200)));
    };
    await Promise.all([one(), one(), one(), one()]);
  })().catch((e) => console.error('room voices', name, String(e).slice(0, 200)));
}

/**
 * Whether someone already in the LiveKit room `name` may stay (checked when LiveKit says they joined, since
 * LiveKit renews a connected person's token without asking us): the room is still open, they aren't banned
 * from it or from the app, and the owner hasn't blocked them. 'closed' when the room itself should end. While the
 * room rests for lack of staff (room-autoclose.mjs) only its owner and admins stay; in a closed agency's, nobody.
 */
export async function mayStay(name, identity) {
  // A 1v1 call (one-on-one.mjs): its two people, while it is live.
  const call = /^call-(\d{1,18})$/.exec(name);
  if (call) {
    const k = await db.query('SELECT caller, callee, status FROM calls WHERE id = $1', [call[1]]);
    if (!k.rowCount || k.rows[0].status !== 'live') return 'closed';
    return identity === k.rows[0].caller || identity === k.rows[0].callee ? 'yes' : 'no';
  }
  if (name.startsWith('call-')) return 'closed';
  const m = /^oda-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(name);
  if (!m) return PROTOTYPE_ROOMS ? 'yes' : 'closed';
  const r = await db.query('SELECT id, owner, closed_at, paused_at, room_type, password_hash FROM rooms WHERE id = $1', [m[1]]);
  if (!r.rowCount || r.rows[0].closed_at || (await heldByClosedAgency(r.rows[0].owner))) return 'closed';
  if (!UUID.test(identity)) return 'no';
  const room = r.rows[0];
  const staff = room.owner === identity || (await isAdmin(room.id, identity));
  if (room.paused_at && !staff) return 'no';
  // An admin back with a token they still hold doesn't bring the room of a suspended owner to life (openRefusal).
  if (room.paused_at && room.owner !== identity && (await adminBarred(room, identity))) return 'no';
  const u = await db.query(
    `SELECT u.role FROM users u WHERE u.id = $1 AND u.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM user_sanctions s WHERE s.user_id = u.id AND s.sanction_type = 'account_ban' AND ${LIVE_SANCTION})`,
    [identity],
  );
  if (!u.rowCount) return 'no';
  const ban = await db.query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [room.id, identity]);
  if (ban.rowCount || (await blockedBetween(room.owner, identity))) return 'no';
  // A private room without a password lets in only its staff and members (voiceAccess): a member taken off it doesn't
  // come back with a token they still hold. (With a password, who knew it can't be told apart here.)
  if (room.room_type === 'private' && !room.password_hash && !staff) {
    if (!(await db.query("SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2 AND status = 'member'", [room.id, identity])).rowCount) return 'no';
  }
  // A family's members-only room (family-rooms.mjs), as the token route checks it.
  try {
    await (await import('./family-rooms.mjs')).familyRoomGate(room.id, { id: identity, role: u.rows[0].role });
  } catch (e) {
    if (e instanceof HttpError) return 'no';
    throw e;
  }
  return 'yes';
}

/**
 * Who may open a room of their own (owners, 5 Dec 2026): Cömertlik Lv.10 and up (Canlı ayarlar › Odalar ›
 * room_open_min_wealth; 0: everyone). Not asked of staff, of someone staff let open one (Oda açma izni, room_open_grants,
 * room-rank.mjs), nor of someone who has owned a room before (one staff made for them in the panel, POST
 * /api/admin/agency/room/create, or one opened before the rule): closing and reopening stays free.
 * ROOM_OPEN_GATE=0 turns it off (the tests open rooms with new accounts; room-open-gate.test.mjs runs it on).
 */
const ROOM_OPEN_GATE = process.env.ROOM_OPEN_GATE !== '0';
/** null when I may open a room; else what's missing: the level asked (need), mine (have) and my Cömertlik points
 *  against the points that level asks (points / needPoints), for the app's "Cömertlik 10'da açılır" window. */
async function roomOpenShortfall(me) {
  const need = live().roomOpenMinWealth;
  if (!ROOM_OPEN_GATE || !(need > 0) || me.role === 'admin') return null;
  if ((await db.query('SELECT 1 FROM rooms WHERE owner = $1 LIMIT 1', [me.id])).rowCount) return null;
  if ((await db.query('SELECT 1 FROM room_open_grants WHERE user_id = $1', [me.id])).rowCount) return null;
  const points = Number(await wealthPoints(db, me.id)) || 0;
  const have = wealthLevel(points);
  if (have >= need) return null;
  return { code: 'room_wealth', need, have, points, needPoints: pointsAt('wealth', need) };
}
async function mayOpenRoom(me) {
  // The room of a closed agency isn't opened again as a new one under the same ID (agency-room-hold.mjs).
  if (await heldByClosedAgency(me.id)) throw new HttpError(403, HELD_OWNER);
  const short = await roomOpenShortfall(me);
  if (!short) return;
  throw Object.assign(new HttpError(403, `Oda açmak için Cömertlik seviyen en az ${short.need} olmalı (şu an ${short.have}).`), { extra: short });
}

export const roomRoutes = {
  async 'POST /api/rooms'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    // Everyone in the room list reads these: no contact details (contact-filter.mjs).
    const title = await publicText(b.title, 1, 40, 'Oda adı', me, 'room.title', 'title');
    const announcement = b.announcement === undefined ? '' : await publicText(b.announcement, 0, 200, 'Duyuru', me, 'room.announcement', 'announcement');
    const roomType = b.roomType ?? 'free';
    if (!TYPES.includes(roomType)) throw new HttpError(400, 'Geçersiz oda türü');
    const password = b.password === undefined || b.password === '' ? null : text(b.password, 4, 32, 'Şifre');
    if (password) await mayLock(me);
    await mayOpenRoom(me);
    try {
      // A Sahne room's speakers always ask first (POST /api/rooms/update keeps it so): its mic queue starts on.
      const r = await db.query('INSERT INTO rooms (owner, title, announcement, room_type, mic_queue) VALUES ($1,$2,$3,$4,$5) RETURNING id', [
        me.id,
        title,
        announcement,
        roomType,
        roomType === 'stage',
      ]);
      const id = r.rows[0].id;
      // The hash includes the room id, so the same password in two rooms doesn't give the same hash.
      if (password) await db.query('UPDATE rooms SET password_hash = $2 WHERE id = $1', [id, sha(`room:${id}:${password}`)]);
      return { room: out(await roomRow(id)) };
    } catch (e) {
      if (e.code === '23505') throw new HttpError(409, 'Zaten açık bir odan var');
      throw e;
    }
  },

  /**
   * Open rooms, fullest first, without the ones whose owner and you have blocked each other. Once LiveKit's
   * webhooks arrive (live.mjs presenceTracked), also without other people's rooms nobody is in: such a room stays
   * open with its blacklist and admins, and is listed again as soon as someone joins. A room resting for lack of
   * staff (room-autoclose.mjs) is left out the same way; when that rule is off (0 minutes), the empty rooms are listed until their own time
   * (room_empty_minutes) puts them to rest. Your own room is always listed. The rooms you run are listed
   * as for everyone else (owners, 22 Dec 2026): resting or empty they looked open in the list, with 0 people; their
   * place is Odalarım (GET /api/rooms/managed, and /joined on older apps). A test account's room (crew-rule.mjs) only
   * the test accounts see here; its link and its ID open it for anyone.
   *
   * The order is the Dinamik oda sıralaması's (room-rank.mjs, 29 Nov 2026): the rooms staff pinned first, at their place
   * (listed even with nobody in them), then the last count's score, then the people. Each row says so: `rankScore`
   * (null before the first count) and `pinned`. A newer app keeps this order on its Popüler tab; an older one sorts
   * the list by people again on its own.
   *
   * At most 100 rooms, cut in that same order (the score as room_rank has it, written by the same count), with mine and
   * the listed ones I run kept after the pins: cut by people first, a pinned room, a small room with the top score and
   * my own room fell out once more than 100 rooms had people in them.
   */
  async 'GET /api/rooms'(req) {
    const me = await auth(req);
    const pins = await activePins();
    // The pinned owners in rankOrder's order (the place, then the older pin): array_position ranks them in the cut.
    const pinOrder = [...pins].sort(([, a], [, b]) => a.position - b.position || new Date(a.createdAt) - new Date(b.createdAt)).map(([owner]) => owner);
    // While an unattended room never closes (room_staff_away_minutes 0; owners, 24 Dec 2026) the empty rooms are listed
    // too, after the ones with people: the score counts the last minutes, so one just left could lead the list.
    const empties = live().roomStaffAwayMinutes === 0;
    // Only rooms that can be listed are looked at: the awake ones (index rooms_awake) and mine. A resting
    // room is paused, not closed, so the open ones are every room ever opened (perf audit, Dec 2026).
    // The score is a subquery, not a join: a join here doubled the planning, paid on every call (custom plans).
    const r = await db.query(
      `${SELECT} WHERE r.id IN (SELECT id FROM rooms WHERE closed_at IS NULL AND paused_at IS NULL
                                UNION ALL SELECT id FROM rooms WHERE owner = $1 AND closed_at IS NULL)
         AND r.closed_at IS NULL AND u.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = r.owner AND b.blocked = $1) OR (b.blocker = $1 AND b.blocked = r.owner))
         AND ${crewSeen('r.owner', '$1')}
         AND (r.owner = $1
              OR (r.paused_at IS NULL AND (NOT $2::boolean OR $4::boolean OR r.owner = ANY($3::uuid[]) OR EXISTS (SELECT 1 FROM room_presence p WHERE p.room = 'oda-' || r.id::text))))
       ORDER BY array_position($3::uuid[], r.owner),
                (r.owner = $1 OR EXISTS (SELECT 1 FROM room_admins a WHERE a.room_id = r.id AND a.user_id = $1)) DESC,
                ($4::boolean AND NOT EXISTS (SELECT 1 FROM room_presence p WHERE p.room = 'oda-' || r.id::text)),
                (SELECT k.score FROM room_rank k WHERE k.room_id = r.id) DESC NULLS LAST, listeners DESC, r.created_at DESC
       LIMIT 100`,
      [me.id, presenceTracked(), pinOrder, empties],
    );
    const rows = (await withVoiceCounts(r.rows)).map((x) => ({ ...x, pin: pins.get(x.owner) ?? null, score: roomRankOf(x.id)?.score ?? null }));
    const last = (x) => empties && !x.pin && x.owner !== me.id && !Number(x.listeners);
    rows.sort((a, b) => last(a) - last(b) || rankOrder(a, b));
    // The Odalar rows' agency or family chip, PK pill and weekly TOP place (room-social.mjs).
    const listed = await withRoomBadges(rows.map(out));
    return { rooms: listed.map((x, i) => ({ ...x, rankScore: rows[i].score, pinned: !!rows[i].pin })) };
  },

  async 'GET /api/room'(req, url) {
    const me = await auth(req);
    const [room] = await withVoiceCounts([await roomRow(url.searchParams.get('id'))]);
    // Following the room (room-follow.mjs): how many follow it, and whether I do.
    // The running event, else the next one within a day (events.mjs): the room's banner and theme.
    return { room: { ...out(room), ...(await roomFollowOf(room.owner, me.id)), event: await roomEventBrief(room.id) } };
  },

  async 'POST /api/rooms/close'(req) {
    const me = await auth(req);
    const room = await roomRow((await readJson(req)).id);
    if (room.owner !== me.id) throw new HttpError(403, 'Odayı yalnızca sahibi kapatabilir');
    const r = await db.query('UPDATE rooms SET closed_at = now() WHERE id = $1 AND closed_at IS NULL', [room.id]);
    if (r.rowCount) await audit(db, { actor: me.id, role: 'room_owner', action: 'room_close', detail: { room: room.id } });
    // An Odalar arası PK with this room ends, and the other room hears it (pk-cross.mjs).
    await endCrossPkOfRoom(room.id);
    // Its running event ends and the ones still to come are cancelled (events.mjs).
    await closeRoomEvents(room.id, me.id);
    // Everyone still in the call leaves now, not when their token runs out.
    await deleteVoiceRoom(liveKitName(room.id));
    return { closed: true };
  },

  /**
   * "Yönetici olduğum odalar" (owners, 17 Dec 2026): the open or resting rooms I'm a Yönetici or Süper Yönetici of,
   * whose owner's account is there; each with my rank and whether I can open it now (`canOpen`, else `why`). A
   * resting room (`paused`) opens with POST /api/rooms/open. `adminOpen`: the Canlı ayar is on.
   */
  async 'GET /api/rooms/managed'(req) {
    const me = await auth(req);
    const r = await db.query(
      `${SELECT} WHERE r.id IN (SELECT room_id FROM room_admins WHERE user_id = $1) AND r.closed_at IS NULL AND u.deleted_at IS NULL
         ORDER BY r.paused_at IS NOT NULL, r.created_at DESC LIMIT 50`,
      [me.id],
    );
    const ranks = new Map((await db.query('SELECT room_id, super FROM room_admins WHERE user_id = $1', [me.id])).rows.map((x) => [x.room_id, x.super]));
    const rows = r.rows.map((x) => ({ ...x, my_super: ranks.get(x.id) === true }));
    const listed = await withVoiceCounts(rows);
    const rooms = [];
    for (const x of listed) {
      const no = x.paused_at ? await openRefusal(x, me.id) : null;
      rooms.push({ ...out(x), mine: x.my_super ? 'super' : 'admin', canOpen: !!x.paused_at && !no, ...(no ? { why: no[1] } : {}) });
    }
    return { rooms, adminOpen: !!live().roomAdminOpen };
  },

  /**
   * The owner or an admin opens a room resting for lack of staff (room-autoclose.mjs): it is live again as the owner's
   * room (its name, cover, rules and level), the opener goes in with a voice token next. Nobody stays: it rests again
   * after Canlı ayarlar' minutes, as before. Already open: `opened` false, nothing changes. Refusals: openRefusal.
   */
  async 'POST /api/rooms/open'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    limit(`roomopen:${me.id}`, 20, 'Çok sık denedin, biraz bekle');
    const room = await roomRow(b.room);
    const no = await openRefusal(room, me.id);
    if (no) throw new HttpError(no[0], no[1]);
    const opened = room.paused_at ? await openResting(room, me.id) : false;
    const [fresh] = await withVoiceCounts([await roomRow(room.id)]);
    return { opened, room: out(fresh) };
  },

  /**
   * The owner or a Süper Yönetici renames the room or changes its bulletin; only the owner locks it with a password
   * (null or '' takes the lock off; people already inside stay, the password is asked at the next join). The owner
   * or any room admin sets the classic grid's mic count (null = the level's most), the stage layout (null = classic
   * grid) and whether the mic queue is on (off empties it). These go into the LiveKit room's metadata, so every
   * phone in the room draws the same mics at once; the room packet also tells older apps to read the room again.
   */
  async 'POST /api/rooms/update'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.id);
    const texts = b.title !== undefined || b.announcement !== undefined;
    const stage = b.micCount !== undefined || b.layoutId !== undefined || b.micQueue !== undefined;
    const look = b.coverId !== undefined || b.theme !== undefined || b.giftEffects !== undefined || b.roomType !== undefined;
    if (!texts && !stage && !look && b.password === undefined && b.rules === undefined) throw new HttpError(400, 'Değişiklik yok');
    const rank = await rankOf(room, me.id);
    if (b.password !== undefined && rank !== OWNER) throw new HttpError(403, 'Oda kilidini yalnızca oda sahibi değiştirebilir');
    if ((texts || b.coverId !== undefined) && rank < SUPER) throw new HttpError(403, 'Oda adını, duyurusunu ve kapağını oda sahibi veya Süper Yönetici değiştirebilir');
    if ((b.theme !== undefined || b.giftEffects !== undefined || b.roomType !== undefined) && rank !== OWNER) throw new HttpError(403, 'Oda tipini, temasını ve hediye efektlerini yalnızca oda sahibi değiştirebilir');
    if (b.roomType !== undefined && !TYPES.includes(b.roomType)) throw new HttpError(400, 'Geçersiz oda türü');
    const roomType = b.roomType ?? room.room_type;
    // Oda ayarları and Moderasyon (room-rules.mjs): each rule checks who may change it and the room's level.
    const rulesBefore = rulesOf(room.rules);
    const rules = b.rules === undefined ? rulesBefore : applyRules(rulesBefore, b.rules, { rank, level: roomLevel(room.owner_room_xp ?? 0), roomType });
    if (!rank) throw new HttpError(403, 'Mikrofonları ve düzeni oda sahibi veya yöneticiler değiştirebilir');
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    const micCount = b.micCount === undefined ? room.mic_count : b.micCount === null ? null : int(b.micCount, 1, 15);
    if (b.micCount != null && micCount === null) throw new HttpError(400, 'Mikrofon sayısı 1 ile 15 arasında olmalı');
    const layoutId = b.layoutId === undefined ? room.layout_id : b.layoutId;
    if (layoutId !== null && (typeof layoutId !== 'string' || !LAYOUT.test(layoutId))) throw new HttpError(400, 'Geçersiz düzen');
    // Görüntülü mikrofonlar off (Canlı ayarlar › Odalar room_video_on): no Video layout is picked.
    if (videoLayout(layoutId) && layoutId !== room.layout_id && !live().roomVideoOn) throw new HttpError(403, 'Görüntülü mikrofonlar yakında açılacak');
    // A layout opens at its room level (the panel's Oda seviyeleri). The one the room has stays, whatever its level now;
    // an id this server doesn't know is a newer app's and passes as before.
    if (layoutId !== null && layoutId !== room.layout_id && roomDoc().opens[`layout:${layoutId}`] !== undefined && !roomOpens(`layout:${layoutId}`, roomLevel(room.owner_room_xp ?? 0))) {
      const need = roomDoc().opens[`layout:${layoutId}`];
      throw new HttpError(403, opensText(need, `Bu düzen Lv.${need} odada açılır`, 'Bu düzen şu an kapalı'));
    }
    if (b.micQueue !== undefined && typeof b.micQueue !== 'boolean') throw new HttpError(400, 'Mikrofon kuyruğu açık ya da kapalı olmalı');
    // A Sahne room's speakers always ask first: its mic queue stays on.
    if (b.micQueue === false && (b.roomType ?? room.room_type) === 'stage') throw new HttpError(400, 'Sahne odasında mikrofon kuyruğu hep açıktır');
    const micQueue = (b.roomType ?? room.room_type) === 'stage' ? true : (b.micQueue ?? room.mic_queue);
    // A cover opens at its room level (the app greys out the others); null takes the cover off.
    let coverId = room.cover_id ?? null;
    if (b.coverId !== undefined) {
      const c = b.coverId === null ? null : ROOM_COVERS.find((x) => x.id === b.coverId);
      if (c === undefined) throw new HttpError(400, 'Geçersiz kapak');
      const from = c && (freeRoomBg(c.id)?.minLevel ?? c.minLevel);
      if (c && roomLevel(room.owner_room_xp ?? 0) < from) throw new HttpError(403, `Bu kapak Lv.${from} odada açılır`);
      coverId = c ? c.id : null;
    }
    if (b.theme !== undefined && !ROOM_THEMES.includes(b.theme)) throw new HttpError(400, 'Geçersiz tema');
    if (b.giftEffects !== undefined && typeof b.giftEffects !== 'boolean') throw new HttpError(400, 'Hediye efektleri açık ya da kapalı olmalı');
    const theme = b.theme ?? room.theme ?? 'chat';
    const giftEffects = b.giftEffects ?? room.gift_effects !== false;
    limit(`roomedit:${me.id}`, 30, 'Çok sık değiştirdin, biraz bekle');
    const title = b.title === undefined ? room.title : await publicText(b.title, 3, 40, 'Oda adı', me, 'room.title', 'title');
    const announcement = b.announcement === undefined ? room.announcement : await publicText(b.announcement, 0, 200, 'Duyuru', me, 'room.announcement', 'announcement');
    const password = b.password === undefined ? undefined : b.password === null || b.password === '' ? null : text(b.password, 4, 32, 'Şifre');
    if (password) await mayLock(me);
    // Fewer mics: who sits beyond them is moved first, so every phone has them on their new mic when the stage shrinks.
    // `mics`: how many the caller's app gives the classic grid at the room's level (a null mic_count doesn't say).
    const staged = micCount !== room.mic_count || layoutId !== room.layout_id;
    const mics = layoutId === null ? Math.min(micCount ?? 99, int(b.mics, 1, 99) ?? 99) : (layoutMics(layoutId) ?? 99);
    if (staged && mics < 99) await fitSeats(room, mics);
    await db.query(
      'UPDATE rooms SET title = $2, announcement = $3, mic_count = $4, layout_id = $5, mic_queue = $6, cover_id = $7, theme = $8, gift_effects = $9, room_type = $10, rules = $11 WHERE id = $1',
      [room.id, title, announcement, micCount, layoutId, micQueue, coverId, theme, giftEffects, roomType, JSON.stringify(rules)],
    );
    if (!micQueue) await db.query('DELETE FROM room_mic_queue WHERE room_id = $1', [room.id]);
    // The hash includes the room id, as when the room is opened with a password.
    if (password !== undefined) await db.query('UPDATE rooms SET password_hash = $2 WHERE id = $1', [room.id, password && sha(`room:${room.id}:${password}`)]);
    const queueChanged = micQueue !== !!room.mic_queue;
    // The room's Moderasyon geçmişi (room-modlog.mjs): what changed, never the password or the texts themselves.
    const changed = [
      title !== room.title && 'title',
      announcement !== room.announcement && 'announcement',
      password !== undefined && 'password',
      micCount !== room.mic_count && 'micCount',
      layoutId !== room.layout_id && 'layoutId',
      queueChanged && 'micQueue',
      coverId !== (room.cover_id ?? null) && 'coverId',
      theme !== (room.theme ?? 'chat') && 'theme',
      giftEffects !== (room.gift_effects !== false) && 'giftEffects',
      roomType !== room.room_type && 'roomType',
    ].filter(Boolean);
    const rulesChanged = Object.keys(rules).filter((k) => JSON.stringify(rules[k]) !== JSON.stringify(rulesBefore[k]));
    if (changed.length || rulesChanged.length)
      await audit(db, { actor: me.id, role: roleOfRank(rank), action: 'room_settings', detail: { room: room.id, changed, rules: rulesChanged, ...(password !== undefined ? { locked: !!password } : {}) } });
    if (stage || queueChanged) await pushRoomMeta(room.id);
    // Someone who sat on an outer mic while the stage was changing.
    if (staged && mics < 99) await fitSeats(room, mics);
    // The phones in the room read it again: new mics or layout, a new cover, theme, type, gift effects or rules.
    if (stage || look || b.rules !== undefined) announceRoom(liveKitName(room.id));
    // The Patron koltuğu turned on or off or changed its mode: it starts empty (boss-seat.mjs).
    if (rules.bossSeat !== rulesBefore.bossSeat || (rules.bossSeat && rules.bossMode !== rulesBefore.bossMode)) await bossRulesChanged(room.id, rules);
    // Who may speak, or whether the layout has camera seats, changed: everyone in the room gets their rights again.
    if (rules.micPermission !== rulesBefore.micPermission || videoLayout(layoutId) !== videoLayout(room.layout_id)) refreshRoomVoices(room.id);
    const [fresh] = await withVoiceCounts([await roomRow(room.id)]);
    return { room: out(fresh) };
  },

  async 'POST /api/rooms/admin'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    const target = userId(b.user);
    if (room.owner !== me.id) throw new HttpError(403, 'Yönetici yalnızca oda sahibince atanır');
    if (target === me.id) throw new HttpError(400, 'Oda sahibi zaten yetkili');
    if (b.admin === false) {
      const r = await db.query('DELETE FROM room_admins WHERE room_id = $1 AND user_id = $2', [room.id, target]);
      if (r.rowCount) await audit(db, { actor: me.id, role: 'room_owner', action: 'room_admin_remove', target, detail: { room: room.id } });
      // Their phone's sound was theirs to give as an admin (dj-live.mjs, Telefon sesi): it stops with the rank.
      if (r.rowCount) endDjLive(room.id, target);
      // Every phone in the room reads who runs it again, so the rank is gone at once (not at their next read).
      announceRoom(liveKitName(room.id));
      return { admin: false, super: false };
    }
    if (b.super !== undefined && typeof b.super !== 'boolean') throw new HttpError(400, 'Süper Yönetici açık ya da kapalı olmalı');
    await mustExist(target);
    // A new admin takes one of the level's places (room-rules ROOM_STAFF_CAPS, the owner counted; app data/catalog
    // ROOM_LIMITS, which the app checks first): else a changed app adds any number, each with a kick and past the room's
    // people limit. Admins are added one at a time per room, so two can't both take its last place; a rank change takes
    // none, and admins beyond a lower cap stay (no new one until the room is under it). At most superCap of them
    // are Süper Yönetici (the panel's Oda seviyeleri; those beyond a lowered cap stay too); migration 261 brought rooms with more down to one.
    const level = roomLevel(room.owner_room_xp ?? 0);
    const max = adminCap(level);
    const supers = superCap(level);
    // super left out: an admin keeps the rank they have (a new one starts as Yönetici). The upsert itself says what
    // changed: a row only when it was inserted (xmax = 0) or its rank really moved (checked on the locked row), so a
    // double tap logs one 'room_admin_add' and an unchanged rank logs nothing.
    const up = await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`room_admins:${room.id}`]);
      if (!(await c.query('SELECT 1 FROM room_admins WHERE room_id = $1 AND user_id = $2', [room.id, target])).rowCount) {
        const n = await c.query('SELECT count(*)::int AS n FROM room_admins a JOIN users u ON u.id = a.user_id WHERE a.room_id = $1 AND a.user_id <> $2 AND u.deleted_at IS NULL', [room.id, room.owner]);
        if (n.rows[0].n >= max) return 'full';
      }
      if (b.super === true) {
        // Someone else already Süper Yönetici (a deleted account's rank doesn't count: nobody sees it to take it back).
        const s = await c.query(
          'SELECT count(*)::int AS n FROM room_admins a JOIN users u ON u.id = a.user_id WHERE a.room_id = $1 AND a.super AND a.user_id <> $2 AND u.deleted_at IS NULL',
          [room.id, target],
        );
        if (s.rows[0].n >= supers) return 'super';
      }
      return c.query(
        `INSERT INTO room_admins (room_id, user_id, super) VALUES ($1, $2, coalesce($3::boolean, false))
         ON CONFLICT (room_id, user_id) DO UPDATE SET super = coalesce($3::boolean, room_admins.super)
          WHERE room_admins.super IS DISTINCT FROM coalesce($3::boolean, room_admins.super)
         RETURNING super, (xmax = 0) AS inserted`,
        [room.id, target, b.super ?? null],
      );
    });
    if (up === 'full') throw new HttpError(409, `Yetkili kontenjanı dolu. ${staffCapText(level)}.`);
    if (up === 'super') throw new HttpError(409, supers === 1 ? 'Bu odada zaten bir Süper Yönetici var; önce onu Yönetici yap.' : `Lv.${level} odada en fazla ${supers} Süper Yönetici olabilir; önce birini Yönetici yap.`);
    const changed = up.rows[0] ?? null;
    const r = changed ? up : await db.query('SELECT super FROM room_admins WHERE room_id = $1 AND user_id = $2', [room.id, target]);
    if (!r.rows[0]) throw new HttpError(409, 'Yönetici değişti, tekrar dene');
    // An admin plays music anyway: no DJ seat kept for them (and so out of DJ modu, dj-live.mjs, which is the DJs').
    const wasDj = (await db.query('DELETE FROM room_djs WHERE room_id = $1 AND user_id = $2', [room.id, target])).rowCount > 0;
    if (wasDj) endDjLive(room.id, target);
    if (changed)
      await audit(db, { actor: me.id, role: 'room_owner', action: changed.inserted ? 'room_admin_add' : 'room_admin_rank', target, detail: { room: room.id, super: changed.super } });
    announceRoom(liveKitName(room.id));
    return { admin: true, super: r.rows[0].super };
  },

  /**
   * Kick for `minutes`, or blacklist with minutes = null. Only someone below my rank (never the owner), and never over
   * a running ban someone above me gave, as with lifting one (POST /api/rooms/unban): else a Yönetici kicks the owner's
   * blacklisted troll for a minute, the ban becomes theirs, and they lift it. A ban that ran out is anyone's to renew.
   */
  async 'POST /api/rooms/ban'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    const target = userId(b.user);
    const rank = await staffRank(room, me.id);
    if (target === room.owner || target === me.id) throw new HttpError(400, 'Bu kişi odadan çıkarılamaz');
    await mustOutrank(room, rank, target, 'çıkarma yapamazsın');
    const minutes = b.minutes === null ? null : int(b.minutes, 1, 60 * 24 * 30);
    if (b.minutes !== null && minutes === null) throw new HttpError(400, 'Süre 1 dakika ile 30 gün arası olmalı');
    await mustExist(target);
    // Who gave the ban already there (their rank now, as rankOf) is read on the row the upsert locks, so a ban given at
    // the same moment isn't overwritten either. No row back: the ban stayed as it was.
    const r = await db.query(
      `INSERT INTO room_bans (room_id, user_id, until, by_user) VALUES ($1, $2, CASE WHEN $3::int IS NULL THEN NULL ELSE now() + make_interval(mins => $3::int) END, $4)
       ON CONFLICT (room_id, user_id) DO UPDATE SET until = EXCLUDED.until, by_user = EXCLUDED.by_user, created_at = now()
        WHERE $5::int >= ${OWNER} OR room_bans.by_user = $4 OR room_bans.until <= now()
           OR $5::int >= (SELECT CASE WHEN r.owner = room_bans.by_user THEN ${OWNER}
                                      ELSE coalesce((SELECT CASE WHEN a.super THEN ${SUPER} ELSE 1 END FROM room_admins a WHERE a.room_id = r.id AND a.user_id = room_bans.by_user), 0) END
                            FROM rooms r WHERE r.id = $1)
       RETURNING until`,
      [room.id, target, minutes, me.id, rank],
    );
    if (!r.rowCount) throw new HttpError(403, 'Bu kişinin yasağını senden yetkili biri koydu; yalnızca o ya da oda sahibi değiştirebilir');
    dropCall(room.id, target);
    await removeFromVoice(liveKitName(room.id), target);
    // Off the Patron koltuğu too (boss-seat.mjs): someone kept out of the room doesn't sit on its seat.
    await clearBoss(room.id, 'removed', target);
    await audit(db, { actor: me.id, role: roleOfRank(rank), action: 'room_kick', target, detail: { room: room.id, minutes } });
    announceRoom(liveKitName(room.id));
    return { until: r.rows[0].until };
  },

  async 'POST /api/rooms/unban'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    const rank = await staffRank(room, me.id);
    const target = userId(b.user);
    // Only what I could have done myself: never my own ban, nobody at or above my rank, no ban someone above me gave.
    const by = (await db.query('SELECT by_user FROM room_bans WHERE room_id = $1 AND user_id = $2', [room.id, target])).rows[0]?.by_user;
    await mayUndo(room, rank, me.id, target, by, 'Kendi çıkarılmanı kaldıramazsın; oda sahibiyle konuş', 'Bu yasağı senden yetkili biri koydu; yalnızca o ya da oda sahibi kaldırabilir');
    const r = await db.query('DELETE FROM room_bans WHERE room_id = $1 AND user_id = $2', [room.id, target]);
    if (r.rowCount) await audit(db, { actor: me.id, role: room.owner === me.id ? 'room_owner' : 'room_admin', action: 'room_unkick', target, detail: { room: room.id } });
    announceRoom(liveKitName(room.id));
    return { banned: false };
  },

  async 'POST /api/rooms/mute'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    const target = userId(b.user);
    const rank = await staffRank(room, me.id);
    const owner = rank === OWNER;
    if (target === room.owner || target === me.id) throw new HttpError(400, 'Bu kişi susturulamaz');
    await mustOutrank(room, rank, target, 'susturma yapamazsın');
    const t = (await db.query('SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL', [target])).rows[0];
    if (!t) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (t.role === 'admin' || t.role === 'moderator') throw new HttpError(403, 'Platform yetkilileri oda içinden susturulamaz');
    if (b.kind !== 'text' && b.kind !== 'voice') throw new HttpError(400, 'Susturma türü: text veya voice');
    const max = owner ? 60 * 24 * 3650 : 60 * 24 * 7;
    const minutes = b.minutes === null && owner ? null : int(b.minutes, 1, max);
    if (minutes === null && !(b.minutes === null && owner)) throw new HttpError(400, owner ? 'Süre 1 dakika ile 10 yıl arası olmalı (ya da süresiz)' : 'Oda yöneticisi en çok 7 gün susturabilir');
    limit(`roommute:${me.id}`, 30, 'Çok sık susturma yaptın, biraz bekle');
    // The muted person reads the description.
    const description = b.description === undefined || b.description === '' ? '' : await publicText(b.description, 3, 300, 'Gerekçe', me, 'room.mute', 'description');
    const [s] = await applySanction(
      { id: me.id, role: owner ? 'room_owner' : 'room_admin' },
      {
        user: target,
        type: b.kind === 'text' ? 'mute_room_text' : 'mute_room_voice',
        reason: typeof b.reason === 'string' ? b.reason : 'disruption',
        minutes,
        description,
        roomId: room.id,
        source: 'manual',
      },
    );
    announceRoom(liveKitName(room.id));
    return { sanction: sanctionView(s) };
  },

  /** Room staff lift the mutes room staff gave (the owner any of them); the platform's stay with the platform. */
  async 'POST /api/rooms/unmute'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = int(b.sanction, 1, Number.MAX_SAFE_INTEGER);
    const s = id && (await db.query(`${SANCTION_SELECT} WHERE s.id = $1 AND s.scope = 'room'`, [id])).rows[0];
    if (!s) throw new HttpError(404, 'Susturma bulunamadı');
    const room = await roomRow(s.room_id);
    const owner = room.owner === me.id;
    const rank = await staffRank(room, me.id);
    if (!['room_admin', 'room_owner'].includes(s.created_role)) throw new HttpError(403, 'Platform susturmasını oda yetkilisi kaldıramaz');
    await mayUndo(room, rank, me.id, s.user_id, s.created_by, 'Kendi susturmanı kaldıramazsın; oda sahibiyle konuş', 'Bu susturmayı senden yetkili biri verdi; yalnızca o ya da oda sahibi kaldırabilir');
    const why = b.reason === undefined || b.reason === '' ? 'Oda yetkilisi kaldırdı' : text(b.reason, 3, 300, 'Gerekçe');
    await liftSanction({ id: me.id, role: owner ? 'room_owner' : 'room_admin' }, s, why);
    announceRoom(liveKitName(room.id));
    return { lifted: true };
  },

  /** Before the "Oda oluştur" form: may I open a room (the same rule POST /api/rooms checks)? */
  async 'GET /api/rooms/open-check'(req) {
    const me = await auth(req);
    const short = await roomOpenShortfall(me);
    return short ? { ok: false, ...short } : { ok: true };
  },

  async 'GET /api/rooms/mutes'(req, url) {
    const me = await auth(req);
    const room = await roomRow(url.searchParams.get('room'));
    if (room.owner !== me.id && !(await isAdmin(room.id, me.id))) throw new HttpError(403, 'Bu işlem için oda yetkisi gerekli');
    const r = await db.query(
      `${SANCTION_SELECT} JOIN users t ON t.id = s.user_id WHERE s.room_id = $1 AND ${LIVE_SANCTION} ORDER BY s.id DESC`.replace('SELECT s.*', 'SELECT t.name AS user_name, t.avatar_url AS user_avatar, s.*'),
      [room.id],
    );
    // userAvatar (Güncelleme 7, item 1): the list shows faces; an older app reads only the fields it knows.
    return { mutes: r.rows.map((s) => ({ ...sanctionView(s), userId: s.user_id, userName: s.user_name, userAvatar: s.user_avatar ?? null })) };
  },

  /** Who runs the room: everyone sees the admins (role badges); only the owner and admins see who is kept out. */
  async 'GET /api/rooms/staff'(req, url) {
    const me = await auth(req);
    const room = await roomRow(url.searchParams.get('room'));
    const admins = await db.query(
      'SELECT u.id, u.name, u.avatar_url, u.public_no, a.super FROM room_admins a JOIN users u ON u.id = a.user_id WHERE a.room_id = $1 AND u.deleted_at IS NULL ORDER BY a.super DESC, u.name, u.id',
      [room.id],
    );
    const djs = await db.query(
      'SELECT u.id, u.name, u.avatar_url, u.public_no FROM room_djs d JOIN users u ON u.id = d.user_id WHERE d.room_id = $1 AND u.deleted_at IS NULL ORDER BY d.created_at, u.id',
      [room.id],
    );
    const staff = room.owner === me.id || admins.rows.some((a) => a.id === me.id);
    // avatarUrl (Güncelleme 7, item 1): Oda ayarları shows these lists with faces; an older app reads id and name.
    const result = {
      owner: room.owner,
      admins: admins.rows.map((a) => ({ id: a.id, name: a.name, avatarUrl: a.avatar_url ?? null, publicNo: publicNoOf(a), super: a.super })),
      djs: djs.rows.map((d) => ({ id: d.id, name: d.name, avatarUrl: d.avatar_url ?? null, publicNo: publicNoOf(d) })),
    };
    if (!staff) return result;
    const bans = await db.query(
      'SELECT b.user_id, u.name, u.avatar_url, b.until FROM room_bans b JOIN users u ON u.id = b.user_id WHERE b.room_id = $1 AND (b.until IS NULL OR b.until > now()) ORDER BY b.created_at DESC LIMIT 200',
      [room.id],
    );
    return { ...result, bans: bans.rows.map((x) => ({ userId: x.user_id, name: x.name, avatarUrl: x.avatar_url ?? null, until: x.until })) };
  },

  /**
   * The room card's Oda üyeleri: `total` how many people the room has (ROOM_PEOPLE: its owner and staff with its
   * members, as the full list counts them), `members` the first of them for the card's row (staff first, then
   * who joined first), how many it may have, my own membership ('owner' | 'admin' | 'member' | 'pending' | null;
   * 'admin' for a Yönetici or Süper Yönetici, who are members as staff) and, for whoever answers members
   * (rules.manageMembers), who asked to join.
   */
  async 'GET /api/rooms/members'(req, url) {
    const me = await auth(req);
    const room = await roomRow(url.searchParams.get('room'));
    await purgeMembers(room);
    const rules = rulesOf(room.rules);
    const rank = await rankOf(room, me.id);
    const canManage = mayManageMembers(rules, rank);
    const people = await db.query(
      `SELECT p.user_id, p.rank, m.created_at, u.name, u.avatar_url, u.public_no
         FROM (${ROOM_PEOPLE}) p JOIN users u ON u.id = p.user_id
         LEFT JOIN room_members m ON m.room_id = $1 AND m.user_id = p.user_id AND m.status = 'member'
        WHERE u.deleted_at IS NULL
        ORDER BY p.rank DESC, m.created_at NULLS FIRST, p.user_id LIMIT 100`,
      [room.id],
    );
    const asked = await db.query(
      `${PLAN_PER_CALL} SELECT m.user_id, m.status, m.created_at, u.name, u.avatar_url FROM room_members m JOIN users u ON u.id = m.user_id
        WHERE m.room_id = $1 AND u.deleted_at IS NULL AND (m.user_id = $2 OR ($3 AND m.status = 'pending'))
        ORDER BY m.created_at, m.user_id LIMIT 1000`,
      [room.id, me.id, canManage],
    );
    const person = (x) => ({ id: x.user_id, name: x.name, avatarUrl: x.avatar_url ?? null, publicNo: publicNoOf(x), since: x.created_at ?? null });
    return {
      members: people.rows.map(person),
      total: await peopleCount(room.id),
      // The members the cap counts (the owner and staff left out); an older app compares `total` with the cap.
      joined: await memberCount(room.id),
      cap: memberCap(roomLevel(room.owner_room_xp ?? 0)),
      mine: rank === OWNER ? 'owner' : rank > 0 ? 'admin' : (asked.rows.find((x) => x.user_id === me.id)?.status ?? null),
      joinMode: joinModeOf(room.room_type, rules),
      canManage,
      pending: canManage ? asked.rows.filter((x) => x.status === 'pending').map(person) : [],
    };
  },

  /**
   * Become a member: at once in an open room, as a request in an 'apply' room; a closed room takes nobody. An Özel oda
   * takes members only by application (joinModeOf): membership is what lets someone past its door and its password.
   */
  async 'POST /api/rooms/members/join'(req) {
    const me = await auth(req);
    const room = await roomRow((await readJson(req)).room);
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    if (room.owner === me.id) throw new HttpError(400, 'Zaten oda sahibisin');
    limit(`roommember:${me.id}`, 20);
    const ban = await db.query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [room.id, me.id]);
    if (ban.rowCount || (await blockedBetween(room.owner, me.id))) throw new HttpError(403, 'Bu odaya üye olamazsın');
    return { status: await joinRoomMembers(room, me.id) };
  },

  /** Leave the room's members (or take a request back). */
  async 'POST /api/rooms/members/leave'(req) {
    const me = await auth(req);
    const room = await roomRow((await readJson(req)).room);
    const r = await db.query('DELETE FROM room_members WHERE room_id = $1 AND user_id = $2', [room.id, me.id]);
    if (r.rowCount) refreshRoomVoices(room.id, me.id);
    return { status: null };
  },

  /** Accept or refuse a request to join (whoever answers members: rules.manageMembers). */
  async 'POST /api/rooms/members/answer'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    const target = userId(b.user);
    if (typeof b.accept !== 'boolean') throw new HttpError(400, 'Kabul ya da ret seç');
    if (!mayManageMembers(rulesOf(room.rules), await rankOf(room, me.id))) throw new HttpError(403, 'Üyeleri yönetme yetkin yok');
    const had = (await db.query('SELECT status FROM room_members WHERE room_id = $1 AND user_id = $2', [room.id, target])).rows[0]?.status;
    if (had !== 'pending') throw new HttpError(404, 'Bekleyen başvuru yok');
    const role = roleOfRank(await rankOf(room, me.id));
    if (!b.accept) {
      await db.query('DELETE FROM room_members WHERE room_id = $1 AND user_id = $2', [room.id, target]);
      await audit(db, { actor: me.id, role, action: 'room_member_refuse', target, detail: { room: room.id } });
      return { status: null };
    }
    const cap = memberCap(roomLevel(room.owner_room_xp ?? 0));
    if ((await memberCount(room.id)) >= cap) throw new HttpError(403, `Üye kapasitesi dolu (${cap.toLocaleString('tr-TR')})`);
    await db.query("UPDATE room_members SET status = 'member', created_at = now(), seen_at = now() WHERE room_id = $1 AND user_id = $2", [room.id, target]);
    await audit(db, { actor: me.id, role, action: 'room_member_accept', target, detail: { room: room.id } });
    refreshRoomVoices(room.id, target);
    return { status: 'member' };
  },

  /** Take someone off the room's members (never the room's staff). */
  async 'POST /api/rooms/members/remove'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    const target = userId(b.user);
    if (!mayManageMembers(rulesOf(room.rules), await rankOf(room, me.id))) throw new HttpError(403, 'Üyeleri yönetme yetkin yok');
    if (target === room.owner || (await isAdmin(room.id, target))) throw new HttpError(403, 'Oda yetkilileri üyelikten çıkarılamaz');
    const r = await db.query('DELETE FROM room_members WHERE room_id = $1 AND user_id = $2', [room.id, target]);
    if (!r.rowCount) throw new HttpError(404, 'Bu kişi oda üyesi değil');
    await audit(db, { actor: me.id, role: roleOfRank(await rankOf(room, me.id)), action: 'room_member_remove', target, detail: { room: room.id } });
    // A private room without a password is for its members only (voiceAccess, mayStay): out of its voice now too.
    if (room.room_type === 'private' && !room.password_hash) await removeFromVoice(liveKitName(room.id), target);
    else refreshRoomVoices(room.id, target);
    return { status: null };
  },

  /**
   * Room staff move someone's mic: off it (remove) or to another free one (move), as that person's own `seat`
   * attribute in LiveKit, which their phone then follows. Lock / unlock changes the locked mics in the LiveKit
   * room (and its LiveKit metadata). Staff move only people below their own rank, or themselves.
   */
  async 'POST /api/rooms/seat'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    const name = liveKitName(room.id);
    if (b.action === 'take' || b.action === 'leave') return { seat: await ownSeat(room, me.id, b) };
    const rank = await staffRank(room, me.id);
    if (b.action === 'remove' || b.action === 'move') {
      const target = userId(b.user);
      // Making room for a smaller layout (`mics`: its mic count): anyone sitting beyond it, the owner too, may be moved
      // inside it by whoever may change the layout (owners, 3 Dec 2026: an AFK owner kept the room from changing).
      const mics = b.action === 'move' && b.mics !== undefined ? int(b.mics, 1, 99) : null;
      if (b.action === 'move' && b.mics !== undefined && mics === null) throw new HttpError(400, 'Geçersiz mikrofon sayısı');
      if (target !== me.id && mics === null) await mustOutrank(room, rank, target, 'koltuk işlemi yapamazsın');
      // Mic 0 too, unless the owner keeps it to themself (room-rules.mjs micFor).
      const seat = b.action === 'move' ? micFor(room, b.seat, target) : null;
      if (mics !== null && seat >= mics) throw new HttpError(400, 'Geçersiz koltuk');
      limit(`roomseat:${me.id}`, 60, 'Çok sık işlem yaptın, biraz bekle');
      // Off a mic frees one; onto one, it must still be free when written (staffSeat).
      const done = b.action === 'remove' ? await seatWrite(name, target, null) : await staffSeat(room, target, seat, { mics, guest: mics === null && target !== me.id });
      if (!done) throw new HttpError(409, 'Bu kişi şu an sesli odada değil');
      await audit(db, { actor: me.id, role: roleOfRank(rank), action: b.action === 'move' ? 'room_seat_move' : 'room_seat_remove', target, detail: { room: room.id, seat } });
      return { done: true };
    }
    if (b.action === 'lock' || b.action === 'unlock') {
      // Mic 0 locks like the others while it is open to everyone; kept for the owner, it has nothing to lock.
      const seat = b.action === 'unlock' ? int(b.seat, 0, 99) : micFor(room, b.seat, null);
      if (seat === null) throw new HttpError(400, 'Geçersiz koltuk');
      limit(`roomseat:${me.id}`, 60, 'Çok sık işlem yaptın, biraz bekle');
      // One statement, so two staff phones locking at once both count. Kept on the room, so an emptied room keeps
      // its locks; every phone in it sees them through the metadata.
      const r = await db.query(
        b.action === 'lock'
          ? 'UPDATE rooms SET locked_seats = (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(array_append(locked_seats, $2::int)) x) WHERE id = $1 RETURNING locked_seats'
          : 'UPDATE rooms SET locked_seats = array_remove(locked_seats, $2::int) WHERE id = $1 RETURNING locked_seats',
        [room.id, seat],
      );
      await pushRoomMeta(room.id);
      // Only a lock that changed goes into the Moderasyon geçmişi (room-modlog.mjs).
      const was = (room.locked_seats ?? []).map(Number).includes(seat);
      if (was !== (b.action === 'lock')) await audit(db, { actor: me.id, role: roleOfRank(rank), action: b.action === 'lock' ? 'room_seat_lock' : 'room_seat_unlock', detail: { room: room.id, seat } });
      return { lockedSeats: r.rows[0].locked_seats.map(Number) };
    }
    throw new HttpError(400, 'Geçersiz işlem');
  },

  /**
   * The mic queue (on in the room's settings): a member asks for a mic (join) or stops asking (leave); the owner or
   * an admin lets them up on mic `seat` (approve: their `seat` attribute in LiveKit, which their phone follows) or
   * turns them down (reject). Leaving the voice room takes them off it (live.mjs). Who waits is in the LiveKit
   * room's metadata, so every staff phone sees a raised hand at once.
   */
  async 'POST /api/rooms/queue'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const room = await roomRow(b.room);
    if (room.closed_at) throw new HttpError(410, 'Oda kapandı');
    const waiting = async (uid) => (await db.query('SELECT 1 FROM room_mic_queue WHERE room_id = $1 AND user_id = $2', [room.id, uid])).rowCount > 0;
    const drop = (uid) => db.query('DELETE FROM room_mic_queue WHERE room_id = $1 AND user_id = $2', [room.id, uid]);
    if (b.action === 'join' || b.action === 'leave') {
      limit(`roomqueue:${me.id}`, 30, 'Çok sık işlem yaptın, biraz bekle');
      if (b.action === 'join') {
        if (!room.mic_queue) throw new HttpError(409, 'Bu odada mikrofon kuyruğu kapalı');
        if ((await db.query('SELECT 1 FROM room_bans WHERE room_id = $1 AND user_id = $2 AND (until IS NULL OR until > now())', [room.id, me.id])).rowCount)
          throw new HttpError(403, 'Bu odaya giremezsin');
        if (!(await waiting(me.id)) && (await queueOf(room.id)).length >= 50) throw new HttpError(409, 'Mikrofon kuyruğu dolu, biraz sonra tekrar dene');
        await db.query('INSERT INTO room_mic_queue (room_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [room.id, me.id]);
      } else await drop(me.id);
      await pushRoomMeta(room.id);
      return { queue: await queueOf(room.id) };
    }
    if (b.action === 'approve' || b.action === 'reject') {
      const rank = await staffRank(room, me.id);
      const target = userId(b.user);
      if (!(await waiting(target))) throw new HttpError(404, 'Bu kişi kuyrukta değil');
      limit(`roomseat:${me.id}`, 60, 'Çok sık işlem yaptın, biraz bekle');
      if (b.action === 'approve') {
        const seat = micFor(room, b.seat, target);
        if ((room.locked_seats ?? []).map(Number).includes(seat)) throw new HttpError(409, 'Bu mikrofon kilitli');
        // A mic taken meanwhile is refused and they keep waiting; the staff phone, which offers the first free mic,
        // offers the next one when approving again.
        const done = await staffSeat(room, target, seat, { guest: true, full: 'Bu mikrofon az önce doldu; isteği yeniden onayla' });
        await drop(target);
        await pushRoomMeta(room.id);
        if (!done) throw new HttpError(409, 'Bu kişi şu an sesli odada değil');
        await audit(db, { actor: me.id, role: roleOfRank(rank), action: 'room_seat_move', target, detail: { room: room.id, seat, queue: true } });
      } else {
        await drop(target);
        await pushRoomMeta(room.id);
        await audit(db, { actor: me.id, role: roleOfRank(rank), action: 'room_queue_reject', target, detail: { room: room.id } });
      }
      return { queue: await queueOf(room.id) };
    }
    throw new HttpError(400, 'Geçersiz işlem');
  },
};
