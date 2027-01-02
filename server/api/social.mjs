// Profiles, follows, blocks, reports and account deletion.
//
//   PATCH  /api/me      { name?, username?, gender?, birthDate?, city?, bio?, interests?, avatarUrl?, coverUrl? } → { user }
//   (DELETE /api/me: account-delete.mjs; what an erasure takes away is eraseAccount here)
//   GET    /api/user?id=&visit=1                          → { user }  (public profile + counts (oneWay: Takipçi / Takip without friends) + relation; visit=1 from the profile screen records a visit;
//                                                                       levels, friends, gifts, staff, extras and album: profiles.mjs;
//                                                                       room: the room they are in now or null, presence-room.mjs;
//                                                                       marks: Profil izleri on their photo, profile-marks.mjs;
//                                                                       &medals=1 adds user.medals, &card=1 leaves out giftsReceived:
//                                                                       the room's person card)
//   GET    /api/me/visitors                               → { count, visitors, hidden, days }  (last 7 days; who with
//                                                                       the Abonelik or a Rütbe's days, the rest `hidden`:
//                                                                       when, never who)
//   POST   /api/follow  { to, follow }                    → { following }
//   GET    /api/following · GET /api/followers            → { users }  (mine only; ?user= naming anyone else: 403)
//   POST   /api/block   { to, block }                     → { blocked }
//   GET    /api/blocks                                    → { users }
//   POST   /api/report  { type, id, reason, note?, line?, lines?, room?, photos? } → { reported: true, updated }  (of something that
//                                                                       exists, else 404; 10 a minute and 30 new in 24 hours a person: 429;
//                                                                       evidence: photos (≤3, media kind report), a person's room
//                                                                       lines (≤10), the room; the last 20 direct messages between
//                                                                       the two are copied by the server)
//   POST   /api/contact/refusals { category, place }      → { counted: true, strikesLeft?, muted?, until? }  (a refusal the app made on its own)
import { HttpError, PLAN_PER_CALL, UUID, ageOf, allow, assertClean, auth, blockedBetween, countRefusal, db, env, limit, profileOf, publicNoOf, publicText, readJson, selfUser, subActive, text, tx, unfinishedSql, userId } from './core.mjs';
import { crewSeen } from './crew-rule.mjs';
import { cleanDisplayName, reservedName } from './display-name.mjs';
import { CATEGORIES } from './contact-filter.mjs';
import { withSignIn } from './auth.mjs';
import { notify } from './push.mjs';
import { line } from './live-line.mjs';
import { endRings } from './match-rings.mjs';
import { autoFromReports } from './sanctions.mjs';
import { adReport } from './ad-reports.mjs';
import { announceLook, looksOf, revokeAllForDelete } from './economy.mjs';
import { hasPerk } from './levels.mjs';
import { privilegeOf, rankTierOf } from './rank-privileges.mjs';
import { eraseWelcomes } from './rank-room-welcome.mjs';
import { eraseCustomEntry } from './rank-custom-entry.mjs';
import { familyOf, leaveFamily } from './families.mjs';
import { dropFromQueues } from './music.mjs';
import { keyOf, removeFiles, verifyUpload } from './media.mjs';
import { presenceOf, privacyMap, privacyOf, shownToViewer } from './privacy.mjs';
import { cardsMore, medalsOf, privateMore, profileMore } from './profiles.mjs';
import { cityDistance } from './city-coords.mjs';
import { nearFrom, nearPage } from './nearby.mjs';
import { eraseDecor } from './room-decor.mjs';
import { shownRoomOf } from './presence-room.mjs';
import { clearMarks, eraseMarks, profileMarksOf } from './profile-marks.mjs';
import { endBondOnBlock } from './bonds.mjs';
import { followersChanged } from './room-follow.mjs';
import { lockSendAccounts } from './send-locks.mjs';
import { live } from './live-settings.mjs';
import { eraseChecks, genderChecked, sweepSoon } from './verify.mjs';
import { shownGender, womanOk } from './woman-rule.mjs';

/** The interests the app offers (app/src/data/mock.ts INTERESTS). */
export const INTERESTS = ['🎤 Karaoke', '🎮 Oyun', '💬 Sohbet', '⚽ Spor', '✈️ Seyahat', '🎬 Film', '💃 Dans', '📚 Kitap', '🎧 Müzik', '☕ Kahve'];
const REPORT_TYPES = ['user', 'room', 'message', 'moment', 'comment', 'family'];
/**
 * What a report can be of: the shape of its id, the row that must exist (an account not deleted; a room, message,
 * Anlar post or comment or family while its row is kept, closed or taken down too) and what the refusal calls it.
 */
// A numeric target's id in the form the report queue matches it by (admin.mjs: no leading zeros; UUIDs are
// lower-case): another spelling of the same target would be stored as a report the queue can't place.
const TARGET_NUM = /^[1-9][0-9]{0,17}$/;
const REPORT_TARGETS = {
  user: { shape: UUID, sql: 'SELECT 1 FROM users WHERE id = $1::uuid AND deleted_at IS NULL', what: 'hesap' },
  room: { shape: UUID, sql: 'SELECT 1 FROM rooms WHERE id = $1::uuid', what: 'oda' },
  message: { shape: TARGET_NUM, sql: 'SELECT 1 FROM messages WHERE id = $1::bigint', what: 'mesaj' },
  moment: { shape: TARGET_NUM, sql: 'SELECT 1 FROM moments WHERE id = $1::bigint', what: 'an' },
  comment: { shape: TARGET_NUM, sql: 'SELECT 1 FROM moment_comments WHERE id = $1::bigint', what: 'yorum' },
  family: { shape: TARGET_NUM, sql: 'SELECT 1 FROM families WHERE id = $1::bigint', what: 'aile' },
};
/**
 * The room chat line a report of a person carries (the app's Mesajı şikâyet et, owners 16 Dec 2026):
 * `line: { text, room?, at? }`, text as the line showed it (1–500 characters), the room's id and when the line came.
 * Only with a report of a person; null when there is none.
 */
function lineOf(b) {
  if (b.line === undefined || b.line === null) return null;
  if (b.type !== 'user' || typeof b.line !== 'object' || Array.isArray(b.line)) throw new HttpError(400, 'Geçersiz satır');
  const lineText = text(b.line.text, 1, 500, 'Satır');
  if (b.line.room !== undefined && b.line.room !== null && !(typeof b.line.room === 'string' && UUID.test(b.line.room))) throw new HttpError(400, 'Geçersiz oda');
  return { text: lineText, room: b.line.room ?? null, at: fairAt(b.line.at) };
}
/** When a line came, as the phone saw it: only a time of the last day (a wrong clock is left out, not refused). */
function fairAt(v) {
  const at = typeof v === 'string' ? new Date(v) : null;
  const fair = at && Number.isFinite(at.getTime()) && at.getTime() > Date.now() - 86_400_000 && at.getTime() < Date.now() + 300_000;
  return fair ? at.toISOString() : null;
}
/** Evidence a report may carry (owners, 17 Dec 2026): screenshots, the person's room lines, direct messages copied. */
const REPORT_PHOTOS = 3;
const REPORT_LINES = 10;
const REPORT_CHAT = 20;
/**
 * The reported person's last room chat lines the reporter's phone had: `lines: [{ text, at? }]`, oldest first, at most
 * REPORT_LINES, each 1–500 characters. Only with a report of a person; [] when there are none.
 */
function linesOf(b) {
  if (b.lines === undefined || b.lines === null) return [];
  if (b.type !== 'user' || !Array.isArray(b.lines) || b.lines.length > REPORT_LINES) throw new HttpError(400, `En fazla ${REPORT_LINES} sohbet satırı eklenebilir`);
  return b.lines.map((l) => {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw new HttpError(400, 'Geçersiz satır');
    return { text: text(l.text, 1, 500, 'Satır'), at: fairAt(l.at), picked: l.picked === true };
  });
}
/**
 * The direct messages the reporter picked (`messages`: their ids, at most REPORT_LINES; owners, 25 Dec 2026). Only with
 * a report of a person; the route takes only those that person wrote to the reporter.
 */
function pickedOf(b) {
  if (b.messages === undefined || b.messages === null) return [];
  if (b.type !== 'user' || !Array.isArray(b.messages) || b.messages.length > REPORT_LINES) throw new HttpError(400, `En fazla ${REPORT_LINES} mesaj seçebilirsin`);
  if (!b.messages.every((x) => Number.isSafeInteger(x) && x > 0)) throw new HttpError(400, 'Geçersiz mesaj');
  return [...new Set(b.messages)];
}
/**
 * A report staff can judge (owners, 25 Dec 2026: "bomboş kayıt bir işe yaramıyor"). An explanation counts from
 * PROOF_NOTE characters; what an app writes by itself (the room's name, "Bire bir görüşme") is no explanation. The
 * automatic messages the system sends in a person's name (auto-chat.mjs) are not their words.
 */
const PROOF_NOTE = 10;
const PLACE_NOTE = /^(Oda: [^\n]*|Bire bir görüşme)$/;
const AUTO_SOURCES = ['auto_streamer', 'auto_opener'];
const isAuto = (source) => AUTO_SOURCES.includes(source);
const explained = (note) => note.length >= PROOF_NOTE && !PLACE_NOTE.test(note);
/** The room the report was made in (`room`, a person reported from a room): its id, or null. */
function roomOf(b) {
  const v = b.room ?? (b.line && typeof b.line === 'object' ? b.line.room : null);
  if (v === undefined || v === null) return null;
  if (b.type !== 'user' || typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz oda');
  return v.toLowerCase();
}
/** Screenshots: only files this person put in the storage for a report (report/<their id>/…), at most REPORT_PHOTOS. */
function reportPhotosOf(v, me) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > REPORT_PHOTOS) throw new HttpError(400, `En fazla ${REPORT_PHOTOS} ekran görüntüsü eklenebilir`);
  const base = (env.S3_PUBLIC_URL ?? '').replace(/\/$/, '');
  const mine = `${base}/report/${me.id}/`;
  for (const p of v) {
    if (!base || typeof p !== 'string' || p.length > 500 || !p.startsWith(mine) || !/^[A-Za-z0-9._-]+$/.test(p.slice(mine.length))) throw new HttpError(400, 'Geçersiz ekran görüntüsü');
  }
  return [...new Set(v)];
}
/** Reports one person may send: a minute's (repeats too), and new ones in 24 hours (any status; a repeat isn't new). */
const REPORTS_PER_MINUTE = 10;
const REPORTS_PER_DAY = 30;
const MIN_AGE = 18;
/**
 * A birth date as the app may hold it: 'YYYY-MM-DD', at least MIN_AGE and at most 100 years old (core.mjs ageOf).
 * PATCH /api/me and the panel's correction (admin.mjs POST /api/admin/users/birth-date) both check with it.
 */
export function checkBirthDate(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new HttpError(400, 'Doğum tarihi YYYY-AA-GG olmalı');
  const age = ageOf(d);
  if (age < MIN_AGE) throw new HttpError(403, `Uygulamayı kullanmak için ${MIN_AGE} yaşından büyük olmalısın`);
  if (age > 100) throw new HttpError(400, 'Geçersiz doğum tarihi');
  return age;
}
/**
 * Where the app refuses contact details on its own, named like the server's places ('room.chat', 'moment.post',
 * 'tayfa.announcement', 'dm.sequence' …).
 */
const APP_PLACE = /^(?:dm|profile|room|moment|tayfa|agency)(?:\.[a-z_]{2,20}){0,2}$/;

/** A public profile row for lists. */
// publicNo: the ID on their profile, so a list never makes the app wait (or guess) for it (owners, 17 Dec 2026).
const card = (u) => ({ id: u.id, name: u.name, avatarUrl: u.avatar_url ?? null, publicNo: publicNoOf(u) });

/**
 * One side of my follows (the app splits them into Takipçilerim, Takip ettiklerim and Arkadaşlar; the "Yeni takipçi"
 * notice reads the followers). Only ever my own: who follows someone, whom they follow and who their friends are is
 * theirs alone, whatever their Gizlilik says, so `user` naming anyone else is a 403 (an older app shows "Liste
 * yüklenemedi" for it). The moderators' tools read accounts through their own admin routes, not this one.
 */
async function followList(me, url, side) {
  const raw = url?.searchParams?.get('user');
  if (raw && userId(raw) !== me.id) throw Object.assign(new HttpError(403, 'Takip listelerini yalnızca hesabın sahibi görebilir'), { extra: { code: 'lists_private' } });
  const [mine, other] = side === 'followers' ? ['followee', 'follower'] : ['follower', 'followee'];
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT u.*, f.created_at AS followed_at FROM follows f JOIN users u ON u.id = f.${other}
      WHERE f.${mine} = $1 AND u.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = $1))
      ORDER BY f.created_at DESC LIMIT 500`,
    [me.id],
  );
  return { users: r.rows.map((u) => ({ ...card(u), followedAt: u.followed_at })) };
}

async function liveUser(id) {
  const r = await db.query('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
  return r.rows[0];
}

/** At most this many visit notices a minute for one profile: many accounts opening it at once don't flood its phone. */
const VISIT_NOTICE_BURST = 5;
let visitsPrunedAt = 0;

/**
 * Whether `user` (a users row) may see who opened their profile: "Profiline bakanları gör" where Seviye ayarları give
 * it (levels.mjs: the Abonelik while it runs, vip.mjs; a VIP level only if the panel adds it there). Without it they
 * see that someone came and when, never who.
 */
export const seesVisitors = (user) => hasPerk('visitors', { svipXp: user.svip_xp, sub: subActive(user) });
/** The visits everyone sees (how many, when) and the Abonelik's "Profiline bakanları gör" names: the last week. */
const VISIT_DAYS = 7;
/**
 * How long visits are kept (owners, 29 Nov 2026: 30 days, for the Dük's "Profil ziyaretçi geçmişi"; the privacy policy
 * says so; recordVisit prunes a day after). Older ones are gone for good.
 */
const VISIT_KEEP_DAYS = 30;
/**
 * For how many of the last days `user` (a users row) may see who came: their Rütbe's "Profil ziyaretçi geçmişi"
 * (the owners' Rütbe şartnamesi: Vikont 3, Kont 7, Markiz 15, Dük 30 days, panel-set; never past the 30 days visits
 * are kept), and at least the week with "Profiline bakanları gör" (the larger of the two, §37 MAX). 0: they see that
 * someone came and when, never who.
 */
async function visitorDays(user) {
  const v = await privilegeOf(db, user.id, 'RANK_VISITOR_HISTORY');
  const rank = v.active ? Math.min(VISIT_KEEP_DAYS, Math.max(0, Math.floor(Number(v.quota) || 0))) : 0;
  return Math.max(rank, seesVisitors(user) ? VISIT_DAYS : 0);
}

/**
 * `me` opened `owner`'s profile. A visit within 10 minutes of the last one counts once; after a week without one
 * the count starts again. Not recorded with "Sessiz ziyaret" (so no notice either). The owner is told at most once a
 * day for each visitor (profile_visits.notified_at, claimed in the same statement, so two opens at once tell once).
 * Once an hour, rows past the week (and a day) go.
 */
async function recordVisit(owner, me) {
  // "Sessiz ziyaret" (silent visit): where Seviye ayarları give it (VIP 7 until the panel moves it) no trace is left,
  // while my Ayarlar › Gizlilik switch is on (on at first; owners, 16 Dec 2026).
  if (hasPerk('silent_visit', { svipXp: me.svip_xp, nobleTier: await rankTierOf(db, me.id) }) && (await privacyOf(db, me.id)).silentVisit) return;
  const r = await db.query(
    `INSERT INTO profile_visits (owner_id, visitor_id, notified_at) VALUES ($1, $2, now())
     ON CONFLICT (owner_id, visitor_id) DO UPDATE SET
       visits = CASE WHEN profile_visits.last_at < now() - interval '7 days' THEN 1
                     WHEN profile_visits.last_at < now() - interval '10 minutes' THEN profile_visits.visits + 1
                     ELSE profile_visits.visits END,
       last_at = now(),
       notified_at = CASE WHEN profile_visits.notified_at IS NULL OR profile_visits.notified_at <= now() - interval '1 day' THEN now()
                          ELSE profile_visits.notified_at END
     RETURNING notified_at = now() AS tell`,
    [owner, me.id],
  );
  if (r.rows[0]?.tell) tellVisit(owner, me).catch((e) => console.error('visit notice', String(e).slice(0, 200)));
  // Every other visit too (owners, 25 Nov 2026: the lists are to follow at once): no notice or push, only a quiet sign on
  // the owner's open app, which reads its visitors again (Mesajlar and Ziyaretçiler). At most 20 a minute per owner.
  else if (r.rowCount && allow(`visit-line:${owner}`, 20)) line([owner], 'visitors');
  if (Date.now() - visitsPrunedAt > 3_600_000) {
    visitsPrunedAt = Date.now();
    await db.query("DELETE FROM profile_visits WHERE last_at < now() - interval '31 days'").catch((e) => console.error('visits prune', e.message));
  }
}

/**
 * Tells `owner` that `visitor` opened their profile: a push and the open app's live line. Who it was goes only to
 * someone who may see their visitors (visitorDays: a visit now is within any of their days); anyone else hears that
 * someone came, and nothing in the notice (its text or its data) names the visitor.
 */
async function tellVisit(owner, visitor) {
  if (!allow(`visit-notice:${owner}`, VISIT_NOTICE_BURST)) return;
  const u = (await db.query('SELECT id, svip_xp, vip_sub_until FROM users WHERE id = $1 AND deleted_at IS NULL', [owner])).rows[0];
  if (!u) return;
  if ((await visitorDays(u)) > 0) notify([owner], { title: 'Profil ziyareti', body: `${visitor.name} profiline baktı`, data: { type: 'visit', from: visitor.id } });
  else notify([owner], { title: 'Profil ziyareti', body: 'Biri profiline baktı. Kim olduğunu abonelikle görebilirsin.', data: { type: 'visit' } });
}

/**
 * Takes account `id` off everything that is live, in the caller's transaction (its row locked): signed out everywhere,
 * no notifications, out of calls, seats and game tables. "Hesabı sil" does this at once (account-delete.mjs), the
 * erasure again for what came since.
 */
export async function leaveNow(c, id) {
  await c.query('DELETE FROM push_tokens WHERE user_id = $1', [id]);
  await c.query('DELETE FROM sessions WHERE user_id = $1', [id]);
  // 1v1: out of the match queue, an open call ends (the paid rows stay as accounting records).
  await c.query('DELETE FROM match_queue WHERE user_id = $1', [id]);
  await endRings(c, [id]);
  await c.query("UPDATE calls SET status = CASE WHEN status = 'live' THEN 'ended' ELSE 'cancelled' END, end_reason = 'deleted', ended_at = now() WHERE (caller = $1 OR callee = $1) AND status IN ('ringing', 'live')", [id]);
  // Off any Patron koltuğu they sit on (boss-seat.mjs); the rooms read it empty.
  await c.query('UPDATE rooms SET boss_id = NULL, boss_since = NULL, boss_until = NULL, boss_spent = 0 WHERE boss_id = $1', [id]);
  // Their mic invites (room-social.mjs).
  await c.query('DELETE FROM room_mic_invites WHERE from_user = $1 OR to_user = $1', [id]);
  // The game table they opened, sit at or held a seat of in this hand (tables.mjs): free, kept only while it is played.
  await c.query("DELETE FROM game_tables WHERE opened_by = $1 OR players @> ARRAY[$1::uuid] OR state->'held' ? $1::text", [id]);
}

/**
 * The erasure of account `id` (its phone `phone`) inside transaction `c`: when "Hesabı sil"s wait is over
 * (account-delete.mjs eraseDue), or at once by an admin (admin.mjs). Personal data goes: profile fields, phone number,
 * sign-in key, the linked Google account and e-mail address (with their pending codes and phone checks), sessions, push
 * tokens, follows, blocks, messages, contact-filter refusal counts, own rooms. The id, ledger, gifts and purchases stay,
 * because financial records must be kept; they no longer point to anything personal. The phone number, the address, the
 * Google account and the device are free again for a new account. Never refused for a mute: the sanction records and the
 * device link stay, and a general mute still running moves to a new account made on the same device (sanctions.mjs
 * carryMutes).
 */
export async function eraseAccount(c, id, phone) {
    // Its row first, for the whole erasure: a follow under way (POST /api/follow, which locks both rows) finishes
    // before, and its row goes below; one that comes later waits and finds the account gone. The UPDATE alone would
    // not wait for it when no key column changes (an account with no phone, device key or user name).
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [id]);
    await c.query(
      `UPDATE users SET name = 'Silinmiş hesap', username = NULL, gender = NULL, birth_date = NULL, city = NULL, bio = '',
         interests = '{}', avatar_url = NULL, cover_url = NULL, avatar_anim_url = NULL, avatar_anim_until = NULL, avatar_anim_src = NULL, voice_url = NULL, voice_ms = NULL, voice_at = NULL, device_key_hash = NULL, phone = NULL, equipped = '{}',
         deleted_at = now(), erase_at = NULL, erase_hold = NULL WHERE id = $1`,
      [id],
    );
    // Shop items are revoked (a special ID is free again); the rows stay as accounting records.
    await revokeAllForDelete(c, id);
    if (phone) await c.query("DELETE FROM otp_codes WHERE channel = 'sms' AND target = $1", [phone]);
    await c.query("DELETE FROM otp_codes WHERE channel = 'email' AND target IN (SELECT subject FROM auth_identities WHERE user_id = $1 AND provider = 'email')", [id]);
    await c.query('DELETE FROM phone_claims WHERE user_id = $1', [id]);
    await c.query('DELETE FROM auth_identities WHERE user_id = $1', [id]);
    await c.query('DELETE FROM user_passwords WHERE user_id = $1', [id]);
    await c.query('DELETE FROM phone_logins WHERE user_id = $1', [id]);
    await leaveNow(c, id);
    await c.query('DELETE FROM follows WHERE follower = $1 OR followee = $1', [id]);
    await c.query('DELETE FROM blocks WHERE blocker = $1 OR blocked = $1', [id]);
    await c.query('DELETE FROM profile_visits WHERE owner_id = $1 OR visitor_id = $1', [id]);
    await eraseWelcomes(c, id);
    await eraseCustomEntry(c, id);
    // Profil izleri: the marks on them go; the ones they left elsewhere lose their name (profile-marks.mjs).
    await eraseMarks(c, id);
    // Their level drops and what the drops took off (levels-admin.mjs): no accounting record, nobody else's.
    await c.query('DELETE FROM level_drops WHERE user_id = $1', [id]);
    await c.query('DELETE FROM level_offsets WHERE user_id = $1', [id]);
    // Kimlik ve yüz doğrulaması (verify.mjs): the document data and the photo's address go now; the provider's copy
    // and then the rows go with the sweep, started right after.
    await eraseChecks(c, id);
    sweepSoon();
    // Gizlilik choices and the "Arama geçmişini temizle" mark (privacy.mjs, call-log.mjs).
    await c.query('DELETE FROM privacy_settings WHERE user_id = $1', [id]);
    // The phone's approximate location and Uzaklığımı gizle (nearby.mjs).
    await c.query('DELETE FROM user_nearby WHERE user_id = $1', [id]);
    // Where the install came from (install-source.mjs).
    await c.query('DELETE FROM user_install_source WHERE user_id = $1', [id]);
    // Their steps in Jeton Yükle as a new member (ad-buyers.mjs).
    await c.query('DELETE FROM shop_steps WHERE user_id = $1', [id]);
    // Google ölçümü: that their first payment was reported (first-topup.mjs).
    await c.query('DELETE FROM first_topup_claims WHERE user_id = $1', [id]);
    // Bildirimler choices (notify-prefs.mjs).
    await c.query('DELETE FROM notify_settings WHERE user_id = $1', [id]);
    await c.query('DELETE FROM call_history_cleared WHERE user_id = $1', [id]);
    // Coins Bank ödeme bilgileri (coins-bank-pay.mjs): the number and IBANs go; cards already sent stay in the chats.
    await c.query('DELETE FROM coins_bank_pay WHERE user_id = $1', [id]);
    // Profile extras, the album rows (their files go with removeUserFiles) and the gender choice (profiles.mjs).
    await c.query('DELETE FROM profile_extras WHERE user_id = $1', [id]);
    await c.query('DELETE FROM profile_photos WHERE user_id = $1', [id]);
    // Özel albüm: the photos go (their files with the account's, media.mjs removeUserFiles); the unlocks stay as money records.
    await c.query('DELETE FROM private_album_photos WHERE user_id = $1', [id]);
    await c.query('UPDATE users SET gender_hidden = false, message_right_at = NULL WHERE id = $1', [id]);
    await c.query('DELETE FROM messages WHERE sender = $1 OR recipient = $1', [id]);
    // Their own wording of the automatic messages (auto-chat.mjs). The rights used and the sends stay as records; a
    // paid message still waiting for an answer goes back to its payer at its time (message-holds.mjs sweep).
    await c.query('DELETE FROM auto_templates WHERE user_id = $1', [id]);
    // With them, how much they chatted with each other person (the heart's chat_days).
    await c.query('DELETE FROM chat_days WHERE lo = $1 OR hi = $1', [id]);
    // The wait after leaving a family as a streamer (families.mjs).
    await c.query('DELETE FROM family_cooldowns WHERE user_id = $1', [id]);
    // Anlar: their posts (with the likes and comments on them), their likes and comments elsewhere.
    await c.query('DELETE FROM moment_likes WHERE user_id = $1', [id]);
    await c.query('DELETE FROM moment_comment_likes WHERE user_id = $1', [id]);
    // Similar Ekibi: what was written to them alone, and what they had read.
    await c.query('DELETE FROM team_notices WHERE target = $1', [id]);
    await c.query('DELETE FROM team_notice_seen WHERE user_id = $1', [id]);
    await c.query('DELETE FROM moment_comments WHERE author = $1', [id]);
    await c.query('DELETE FROM moments WHERE author = $1', [id]);
    await c.query('DELETE FROM contact_refusals WHERE user_id = $1', [id]);
    await c.query('DELETE FROM room_admins WHERE user_id = $1', [id]);
    // The events they entered as someone else's Süper Yönetici stay the room's, without the cover they uploaded (their
    // files go with them, media.mjs removeUserFiles).
    await c.query("UPDATE events SET cover_url = NULL, updated_at = now() WHERE created_by = $1 AND owner_id <> $1 AND position('/eventcover/' || $1::text || '/' IN cover_url) > 0", [id]);
    // Room music: no longer a DJ; their library goes, and with it what they had queued in rooms.
    await c.query('DELETE FROM room_djs WHERE user_id = $1', [id]);
    await c.query('UPDATE music_tracks SET removed_at = now() WHERE owner = $1 AND removed_at IS NULL', [id]);
    await dropFromQueues(c, 'added_by = $1 OR track_id IN (SELECT id FROM music_tracks WHERE owner = $1)', [id]);
    // Aile: out of their family (a leader hands it on), their requests and chat lines.
    await leaveFamily(c, id);
    await c.query('DELETE FROM family_requests WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_invites WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_messages WHERE author = $1', [id]);
    // Aile Faz 1: offers made to them end and the invite links they made stop working.
    await c.query("UPDATE family_transfers SET outcome = 'cancelled', answered_at = now() WHERE outcome IS NULL AND (to_user = $1 OR from_user = $1)", [id]);
    await c.query('UPDATE family_invite_links SET revoked_at = now() WHERE created_by = $1 AND revoked_at IS NULL', [id]);
    // Aile Faz 2: where they read up to, their notification choices and mutes; their rooms leave the families.
    await c.query('DELETE FROM family_reads WHERE user_id = $1', [id]);
    // Aile Faz 3: the day counts and people talked to go; the score events stay (the family's experience is made of
    // them; the account itself is anonymised).
    await c.query('DELETE FROM family_day_counts WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_day_peers WHERE user_id = $1 OR peer = $1', [id]);
    // Aile Faz 5: their own pieces and the celebrations they saw (the chests they opened stay with the family).
    await c.query('DELETE FROM family_member_owned WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_monument_seen WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_prefs WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_mutes WHERE user_id = $1', [id]);
    await c.query('DELETE FROM family_rooms WHERE room_id IN (SELECT id FROM rooms WHERE owner = $1)', [id]);
    // Their lines in agency groups (agency-chat.mjs).
    await c.query('DELETE FROM agency_messages WHERE author = $1', [id]);
    // No longer an agency assistant (agency-assistants.mjs): no share from now on; the share records stay.
    await c.query("UPDATE agency_assistants SET ended_at = now(), end_reason = 'deleted' WHERE user_id = $1 AND ended_at IS NULL", [id]);
    // Room social (room-social.mjs): their poll votes and polls, and the follower invites they sent or
    // that were for their account.
    await c.query('DELETE FROM room_poll_votes WHERE user_id = $1', [id]);
    await c.query('UPDATE room_polls SET closed_by = NULL WHERE closed_by = $1', [id]);
    await c.query('DELETE FROM room_polls WHERE creator = $1', [id]);
    await c.query('DELETE FROM room_follower_invites WHERE owner_id = $1 OR sent_by = $1', [id]);
    // Following rooms (room-follow.mjs): the rooms they follow, who follows theirs, and their "room opened" notices.
    // The follow counts the room reads keep drop for theirs and each room they followed (at most ROOM_FOLLOW_MAX).
    await c.query('DELETE FROM room_follows WHERE owner_id = $1', [id]);
    const followed = await c.query('DELETE FROM room_follows WHERE user_id = $1 RETURNING owner_id', [id]);
    followersChanged([id, ...followed.rows.map((x) => x.owner_id)]);
    await c.query('DELETE FROM room_open_notices WHERE owner_id = $1', [id]);
    // Odalar arası PK (pk-cross.mjs): the match stays the rooms' record without who invited, answered or ended it;
    // an open one of their room ends when the room closes just below.
    await c.query('UPDATE room_cross_pks SET invited_by = NULL WHERE invited_by = $1', [id]);
    await c.query('UPDATE room_cross_pks SET answered_by = NULL WHERE answered_by = $1', [id]);
    await c.query('UPDATE room_cross_pks SET ended_by = NULL WHERE ended_by = $1', [id]);
    await c.query('UPDATE rooms SET closed_at = now() WHERE owner = $1 AND closed_at IS NULL', [id]);
    // Oda süslemesi and Oda kapağı (room-decor.mjs): their own picture and its term, and the covers they uploaded
    // (the files go with removeUserFiles).
    await eraseDecor(c, id);
    // Destek: their tickets and threads (the photos go with removeUserFiles); the data copy's date; the spending limit.
    await c.query('DELETE FROM support_tickets WHERE user_id = $1', [id]);
    await c.query('DELETE FROM data_exports WHERE user_id = $1', [id]);
    await c.query('DELETE FROM spend_limits WHERE user_id = $1', [id]);
    // Çantam (backpack.mjs): what was in it and its moves; the gift events it sent stay as accounting records.
    await c.query('DELETE FROM backpack_moves WHERE user_id = $1', [id]);
    await c.query('DELETE FROM backpack_items WHERE user_id = $1', [id]);
    // Arkadaşını Getir (referrals.mjs): my code and who entered whose code, both ways; the coins paid stay in the ledger.
    await c.query('DELETE FROM referrals WHERE invitee_id = $1 OR inviter_id = $1', [id]);
    await c.query('DELETE FROM referral_codes WHERE user_id = $1', [id]);
    // Etkinlik Merkezi (events.mjs): the reminders sent to them and their choice to have none; their places stay as the
    // events' records (the account reads as deleted).
    await c.query('DELETE FROM event_reminders_sent WHERE user_id = $1', [id]);
    await c.query('DELETE FROM event_reminder_optout WHERE user_id = $1', [id]);
    // API oyunları (game-providers.mjs): the launches (a provider's later call finds no player) and the wallet rows; the
    // ledger keeps the money trail.
    await c.query('DELETE FROM game_sessions WHERE user_id = $1', [id]);
    await c.query('DELETE FROM game_wallet_tx WHERE user_id = $1', [id]);
    // Oyun kuruşu stays with the account like its coins; with its rows gone it is all game_cents_base (money-check gamecents).
    await c.query('UPDATE users SET game_cents_base = game_cents WHERE id = $1', [id]);
    await c.query('DELETE FROM game_players WHERE user_id = $1', [id]);
    // Yörünge's notes of the rounds they flew in (orbit.mjs).
    await c.query('DELETE FROM orbit_fuel WHERE user_id = $1', [id]);
    // Rüzgâr's notes of their turns and what of it they could still give (wind.mjs).
    await c.query('DELETE FROM wind_spins WHERE user_id = $1', [id]);
}

/** Choosing or changing a username (PATCH /api/me): closed until it opens as a paid feature (owners, 22 Nov 2026). */
export const USERNAME_OPEN = false;
export const USERNAME_SOON = 'Kullanıcı adı değiştirme yakında açılacak. Kullanıcı adını eski haline getirip yeniden kaydet.';

/** The text of a follow's line in the private chat (an older app shows it as the follower's message). */
export const FOLLOW_LINE = 'Seni takip etti';
/** A follow line's ref: one a day (Turkey's calendar) from one follower to one person. */
const followRef = (to) => `follow:${to}:${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })}`;

/** The week's start, Monday 00:00 Türkiye. */
const TR_WEEK = "(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')";
/**
 * Öne çıkanlar (owners, 25 Nov 2026): each person's 1v1 score this week (from Monday 00:00, Turkish time), as rows
 * (uid, score): every message they wrote or got (people's own: manual and quick replies; no automatic message or
 * follow line) times $1, every minute of a voice call or match they made or took (free or paid; to its end, or now
 * while it lasts) times $2, of a video one times $3, and the coins of every chat gift (in a call too) they sent or got
 * divided by $4. The weights are live settings (Birebir ve eşleşme, featured_*).
 */
const FEATURED_SCORES = `
  SELECT uid, sum(pts) AS score FROM (
    SELECT x AS uid, count(*) * $1::numeric AS pts
      FROM messages m CROSS JOIN LATERAL (VALUES (m.sender), (m.recipient)) v(x)
     WHERE m.created_at >= ${TR_WEEK} AND m.source IN ('manual', 'quick_reply')
     GROUP BY x
    UNION ALL
    SELECT x, sum(extract(epoch FROM coalesce(k.ended_at, now()) - k.started_at) / 60 * (CASE k.mode WHEN 'video' THEN $3::numeric ELSE $2::numeric END))
      FROM calls k CROSS JOIN LATERAL (VALUES (k.caller), (k.callee)) v(x)
     WHERE k.started_at >= ${TR_WEEK} AND k.status IN ('live', 'ended')
     GROUP BY x
    UNION ALL
    SELECT x, sum(g.total) / $4::numeric
      FROM gift_events g CROSS JOIN LATERAL (VALUES (g.sender), (g.recipient)) v(x)
     WHERE g.place = 'chat' AND g.created_at >= ${TR_WEEK}
     GROUP BY x
  ) t GROUP BY uid`;

/** How long the week's scores are kept, shared by everyone (RANKINGS_CACHE_MS, as Sıralama's boards; 0: every call). */
const SCORES_MS = Math.max(0, Number(env.RANKINGS_CACHE_MS ?? 30_000) || 0);
let scoresKept = null;
/**
 * The week's scores (FEATURED_SCORES) with these weights, highest first: { ids, scores }, the scores as Postgres
 * wrote them. Summing the week's messages, calls and chat gifts is costly, so it is read once for everyone for
 * SCORES_MS; a call while it runs waits for the same read (perf audit, Dec 2026).
 */
function featuredScores(s) {
  const w = [s.featuredMsg, s.featuredVoice, s.featuredVideo, s.featuredGiftCoins];
  const key = w.join(':');
  if (scoresKept?.key === key && Date.now() - scoresKept.at < SCORES_MS) return scoresKept.rows;
  const rows = db.query(`SELECT uid, score FROM (${FEATURED_SCORES}) t ORDER BY score DESC NULLS LAST`, w).then((r) => ({ ids: r.rows.map((x) => x.uid), scores: r.rows.map((x) => x.score) }));
  if (SCORES_MS) {
    scoresKept = { key, at: Date.now(), rows };
    rows.catch(() => scoresKept?.rows === rows && (scoresKept = null));
  }
  return rows;
}

export const socialRoutes = {
  async 'PATCH /api/me'(req) {
    const u = await auth(req);
    const b = await readJson(req);
    const set = {};
    // What other people read is checked for contact details (contact-filter.mjs); `set` is written only once
    // every field passes, so a refusal changes nothing.
    if (b.name !== undefined) {
      const name = cleanDisplayName(b.name);
      // A DM's push carries the sender's name as its title, as the company's own notices do: their names are staff's.
      if (typeof name === 'string' && u.role !== 'admin' && u.role !== 'moderator' && reservedName(name)) throw new HttpError(400, 'Bu ad Similar Club ekibine ayrılmış; başka bir ad seçip tekrar kaydet');
      set.name = await publicText(name, 1, 40, 'Ad', u, 'profile.name', 'name');
    }
    if (b.username !== undefined) {
      const name = typeof b.username === 'string' ? b.username.trim().toLowerCase() : '';
      // Kullanıcı adı (owners, 22 Nov 2026): choosing or changing it will be a paid feature; until it opens nobody
      // does, older apps included. Every app's form sends the name already held on each save: that changes nothing.
      if (!USERNAME_OPEN && name !== (u.username ?? '')) throw new HttpError(403, USERNAME_SOON);
      if (!/^[a-z0-9_.]{3,20}$/.test(name)) throw new HttpError(400, 'Kullanıcı adı 3–20 karakter; harf, rakam, nokta ve alt çizgi');
      // 'insta_ayse', 'ayse.05321234567': read with the dots and underscores as spaces.
      await assertClean(name.replace(/[._]+/g, ' '), u, 'profile.username', 'username');
      set.username = name;
    }
    if (b.gender !== undefined) {
      if (!['Kadın', 'Erkek'].includes(b.gender)) throw new HttpError(400, 'Geçersiz cinsiyet');
      // Set once, like the birth date: who may be an agency streamer depends on it (streamer_policy).
      if (u.gender && u.gender !== b.gender) throw new HttpError(409, 'Cinsiyet bir kez seçilir; değişiklik için destekle iletişime geç');
      set.gender = b.gender;
    }
    if (b.birthDate !== undefined) {
      checkBirthDate(b.birthDate);
      // The birth date is set once (age gates depend on it); support corrects it in the panel (admin.mjs
      // POST /api/admin/users/birth-date).
      if (u.birth_date && new Date(u.birth_date).toISOString().slice(0, 10) !== b.birthDate) throw new HttpError(409, 'Doğum tarihi bir kez girilir; değişiklik için destekle iletişime geç');
      set.birth_date = b.birthDate;
    }
    if (b.city !== undefined) set.city = (await publicText(b.city, 0, 40, 'Şehir', u, 'profile.city', 'city')) || null;
    if (b.bio !== undefined) set.bio = await publicText(b.bio, 0, 160, 'Hakkında', u, 'profile.bio', 'bio');
    if (b.interests !== undefined) {
      if (!Array.isArray(b.interests) || b.interests.length > 5 || b.interests.some((i) => !INTERESTS.includes(i))) throw new HttpError(400, 'En fazla 5 ilgi alanı, listeden');
      set.interests = [...new Set(b.interests)];
    }
    if (b.avatarUrl !== undefined) {
      if (b.avatarUrl !== null && (typeof b.avatarUrl !== 'string' || !/^https:\/\/\S{1,490}$/.test(b.avatarUrl))) throw new HttpError(400, 'Geçersiz fotoğraf adresi');
      // With a storage set up, only a photo this person uploaded as one (the app always does): an outside address
      // would have every phone that shows the face call someone else's server, and another file (a DM or paid
      // album photo, someone else's) isn't a profile photo.
      if (b.avatarUrl !== null && env.S3_PUBLIC_URL && !/^(avatar|album)\//.test(keyOf(b.avatarUrl, u.id) ?? '')) throw new HttpError(400, 'Profil fotoğrafını uygulamadan yükleyip tekrar dene');
      set.avatar_url = b.avatarUrl;
    }
    // Kapak resmi: null takes it away (the profile shows the profile photo there again). Only a photo this person
    // uploaded as a cover, for the avatar's reasons; never their avatar or album file, which is deleted when replaced
    // or taken out of the album and would leave the cover blank.
    if (b.coverUrl !== undefined) {
      if (b.coverUrl !== null && (typeof b.coverUrl !== 'string' || !/^https:\/\/\S{1,490}$/.test(b.coverUrl))) throw new HttpError(400, 'Geçersiz kapak resmi adresi');
      if (b.coverUrl !== null && env.S3_PUBLIC_URL && !/^cover\//.test(keyOf(b.coverUrl, u.id) ?? '')) throw new HttpError(400, 'Kapak resmini uygulamadan yükleyip tekrar dene');
      set.cover_url = b.coverUrl;
    }
    const keys = Object.keys(set);
    if (!keys.length) return { user: await withSignIn(u) };
    // A new photo of ours must really be in the storage, within the avatar's type and size.
    if (set.avatar_url) await verifyUpload(set.avatar_url, 'avatar');
    if (set.cover_url) await verifyUpload(set.cover_url, 'cover');
    try {
      const r = await db.query(`UPDATE users SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [u.id, ...keys.map((k) => set[k])]);
      // The photo it replaced leaves the storage (only one this person uploaded).
      if (set.avatar_url !== undefined && u.avatar_url && u.avatar_url !== set.avatar_url) removeFiles([u.avatar_url], u.id);
      if (set.cover_url !== undefined && u.cover_url && u.cover_url !== set.cover_url) removeFiles([u.cover_url], u.id);
      // A new photo, name or gender: the room they are in shows it on their mic and in the Balkon now.
      const renamed = set.name !== undefined && set.name !== u.name;
      if (renamed || (set.avatar_url !== undefined && set.avatar_url !== u.avatar_url) || (set.gender !== undefined && set.gender !== u.gender)) void announceLook(u.id, renamed ? set.name : undefined);
      return { user: await withSignIn(r.rows[0]) };
    } catch (e) {
      if (e.code === '23505') throw new HttpError(409, 'Bu kullanıcı adı alınmış');
      throw e;
    }
  },

  async 'GET /api/user'(req, url) {
    const me = await auth(req);
    const id = userId(url.searchParams.get('id'));
    const u = await liveUser(id);
    // Someone who blocked you doesn't exist for you; someone you blocked still opens (to unblock).
    const theyBlocked = await db.query('SELECT 1 FROM blocks WHERE blocker = $1 AND blocked = $2', [id, me.id]);
    if (theyBlocked.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    // Totals only: the one-way counts below are these less the friends. Counting them here visited every follower
    // and its account (a host with 40,000 followers: 70–170 ms a read, and the room's card asks on every tap).
    const r = await db.query(
      `SELECT (SELECT count(*) FROM follows WHERE followee = $1) AS followers,
              (SELECT count(*) FROM follows WHERE follower = $1) AS following,
              EXISTS (SELECT 1 FROM follows WHERE follower = $2 AND followee = $1) AS is_following,
              EXISTS (SELECT 1 FROM blocks WHERE blocker = $2 AND blocked = $1) AS blocked_by_me`,
      [id, me.id],
    );
    const x = r.rows[0];
    if (url.searchParams.get('visit') === '1' && id !== me.id && !x.blocked_by_me) await recordVisit(id, me);
    // Their agency, shown on the profile: the approved one they own, else the one they stream for now (an approved
    // contract). `role` says which (owner / streamer); an older app reads only id and name.
    const ag = await db.query(
      `SELECT id, name, role FROM (
         SELECT a.id, a.name, 'owner' AS role, 0 AS o FROM agencies a WHERE a.owner_id = $1 AND a.status = 'approved'
         UNION ALL
         SELECT a.id, a.name, 'streamer', 1 FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id
          WHERE s.streamer_id = $1 AND s.ended_at IS NULL AND s.contract = 'approved' AND a.status = 'approved'
       ) x ORDER BY o, name LIMIT 1`,
      [id],
    );
    // "Profilim herkese açık" off: someone they don't follow gets no age, city, bio or interests (privacy.mjs).
    const [shown] = await shownToViewer(db, me.id, [{ id: u.id, name: u.name, ...profileOf(u) }]);
    // The room's person card (card=1) doesn't show the received-gift count, a sum over all their gifts: left out; its
    // levels may be a minute old (profiles.mjs levelsOf), as Keşfet's cards are.
    const card = url.searchParams.get('card') === '1';
    const more = await profileMore(u, id === me.id, { gifts: !card, fresh: !card, viewer: me.id });
    // noMarks for me, as GET /api/looks answers it.
    const looks = (await looksOf([u.id], db, me.id))[u.id] ?? null;
    // "Çevrimiçi" / "Son görülme" on the profile, as far as they (and I) show it (privacy.mjs presenceOf); none for me.
    const seen = id === me.id ? null : (await presenceOf(db, me.id, [id])).get(id);
    const near = (await nearFrom(me.id, [id])).get(id);
    return {
      user: {
        ...shown,
        ...(seen && { online: seen.online, lastSeenAt: seen.lastSeenAt }),
        // Cinsiyet doğrulaması (verify.mjs genderChecked): their gender check passed, a woman's or a man's. Yes or no
        // only, never the day; false when their gender isn't shown (it would tell it), except to themselves: Ben's Kimlik Doğrulamam dot reads
        // it. An added field: older apps read none.
        genderVerified: (id === me.id || !!shownGender(u)) && (await genderChecked(u.id, u)),
        followers: Number(x.followers),
        following: Number(x.following),
        // Takipçi and Takip as the profile shows them: one-way only, since someone who follows back is a friend
        // (`friends`, profiles.mjs) and counted there alone; the owner's three lists are the same people (GET
        // /api/me/friends, split by the app). The totals above stay for older apps. The totals less the friends: no
        // follow row is left with an erased account (eraseAccount deletes them; POST /api/follow can't race it).
        oneWay: { followers: Math.max(0, Number(x.followers) - more.friends), following: Math.max(0, Number(x.following) - more.friends) },
        isFollowing: x.is_following,
        blockedByMe: x.blocked_by_me,
        // How far they are from me by our two cities (city-coords.mjs): none for me, for a city either of us didn't
        // give or that isn't in the table, and for a private profile (its city is hidden above).
        distance: id === me.id ? null : cityDistance(me.city, shown.city),
        // By the two phones' approximate locations, when both have one (nearby.mjs); an older app reads only `distance`.
        ...(near && { near }),
        // A private profile keeps its personal extras and album from people it doesn't follow, like age and city.
        ...(shown.private ? privateMore(more) : more),
        // Their medals (Vitrin's Madalyalar, the same rules) for the person card, only when asked: older apps don't.
        ...(url.searchParams.get('medals') === '1' && { medals: await medalsOf(u, more.friends) }),
      },
      looks,
      // Profil izleri (profile-marks.mjs): the marks on their photo now; on my own profile with who left each.
      marks: id === me.id ? await profileMarksOf(id, true) : (looks?.marks ?? []),
      agency: ag.rowCount ? { id: String(ag.rows[0].id), name: ag.rows[0].name, role: ag.rows[0].role } : null,
      // Their family as their profile shows it; null when they chose not to show it (family_prefs, Aile Faz 2) to others.
      family: await familyOf(id, undefined, { viewer: me.id }),
      // "Şu an odada" (presence-room.mjs): the room they are in now, as I may see it; null for none, for my own
      // profile and for someone I blocked. An added field: an older app reads none.
      room: x.blocked_by_me ? null : await shownRoomOf(id, me.id),
    };
  },

  /**
   * Profil ziyaretçileri: who opened my profile in the last 7 days (or my Rütbe's longer `days`, up to the 30 days
   * visits are kept), newest first, at most 100. The list is open to
   * everyone; who they are is the Abonelik's right (seesVisitors), and a Rütbe's for its own last `days` (visitorDays).
   * With it, `visitors` names the visits of those days and `hidden` has the older ones; without it `visitors` is null
   * (older apps show the count alone) and `hidden` has every visit. A hidden visit has only how many times and when
   * (to the minute): no id, name or photo, so the app's blurred rows can't be turned back into people. Blocked people
   * either way and deleted accounts are left out. `days`: the window (0 without one; an added field).
   */
  async 'GET /api/me/visitors'(req) {
    const me = await auth(req);
    const days = await visitorDays(me);
    const r = await db.query(
      `${PLAN_PER_CALL} SELECT v.visitor_id AS id, u.name, u.avatar_url, u.public_no, v.visits, v.last_at, count(*) OVER () AS total
         FROM profile_visits v JOIN users u ON u.id = v.visitor_id
        WHERE v.owner_id = $1 AND v.last_at > now() - make_interval(days => $2::int) AND u.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = v.visitor_id) OR (b.blocker = v.visitor_id AND b.blocked = $1))
        ORDER BY v.last_at DESC LIMIT 100`,
      [me.id, Math.max(VISIT_DAYS, days)],
    );
    const since = Date.now() - days * 86_400_000;
    const named = days ? r.rows.filter((x) => x.last_at.getTime() > since) : [];
    const older = days ? r.rows.filter((x) => x.last_at.getTime() <= since) : r.rows;
    return {
      count: Number(r.rows[0]?.total ?? 0),
      visitors: days ? named.map((x) => ({ id: x.id, name: x.name, avatarUrl: x.avatar_url ?? null, publicNo: publicNoOf(x), visits: x.visits, lastAt: x.last_at })) : null,
      hidden: older.map((x) => ({ visits: x.visits, lastAt: new Date(Math.floor(x.last_at.getTime() / 60_000) * 60_000) })),
      days,
    };
  },

  async 'POST /api/follow'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const to = userId(b.to);
    if (to === me.id) throw new HttpError(400, 'Kendini takip edemezsin');
    if (b.follow === false) {
      await db.query('DELETE FROM follows WHERE follower = $1 AND followee = $2', [me.id, to]);
      return { following: false };
    }
    await liveUser(to);
    if (await blockedBetween(me.id, to)) throw new HttpError(403, 'Bu kişiyi takip edemezsin');
    // The two accounts first, in id order (as the bond and gift routes take theirs): the row's foreign keys would take
    // them follower-then-followee and could wait on a bond answer holding the other (a deadlock the concurrent money
    // test found, 21 Nov 2026; why not FOR KEY SHARE: send-locks.mjs). Read again under the lock: an account erased meanwhile (eraseAccount
    // locks its row first) is gone, so no follow row outlives an erasure (profile counts rely on it, GET /api/user).
    const r = await tx(async (c) => {
      if (!(await lockSendAccounts(c, [me.id, to]))) throw new HttpError(404, 'Kullanıcı bulunamadı');
      const f = await c.query('INSERT INTO follows (follower, followee) VALUES ($1, $2) ON CONFLICT DO NOTHING', [me.id, to]);
      // Mesajlar (owners, 22 Nov 2026): a new follow is a line in the two's private chat, "Seni takip etti", which only
      // the person followed sees (messages.mjs). At most one a day from the same follower (its ref, a server ref with
      // ':'), so following and unfollowing over and over can't fill the chat. Unfollowing tells nobody, anywhere.
      if (f.rowCount) await c.query("INSERT INTO messages (sender, recipient, body, ref, source) VALUES ($1, $2, $3, $4, 'follow') ON CONFLICT (sender, ref) DO NOTHING", [me.id, to, FOLLOW_LINE, followRef(to)]);
      return f;
    });
    // Told when the follow is new; unfollowing and following again in the same minute doesn't ring twice.
    if (r.rowCount && allow(`follow-notify:${me.id}:${to}`, 1)) {
      notify([to], { title: 'Yeni takipçi', body: `${me.name} seni takip etmeye başladı`, data: { type: 'follow', from: me.id } });
    }
    return { following: true };
  },

  /**
   * Keşfet: real people. Men see women and women see men (anyone, while either of the two hasn't given a gender);
   * blocks either way, deleted accounts, unfinished sign-ups (core.mjs unfinishedSql) and, for real people, the test accounts (crew-rule.mjs) are left out. `list`: 'home' (most recently active first), 'new' (newest
   * accounts first) or 'featured' (owners, 25 Nov 2026): this week's 1v1 score, highest first (featuredScores). A woman
   * sees the men who use 1v1 most (only those with a score); anyone else the agency streamers (all of them, the
   * highest first). 'near' (28 Dec 2026): nearby.mjs nearPage, with `located`: whether it went by my phone's location.
   */
  async 'GET /api/discover'(req, url) {
    const me = await auth(req);
    const list = url.searchParams.get('list') ?? 'home';
    if (!['home', 'new', 'featured', 'near'].includes(list)) throw new HttpError(400, 'Geçersiz liste');
    const featured = list === 'featured';
    const streamerOnly = `EXISTS (SELECT 1 FROM agency_streamers s WHERE s.streamer_id = u.id AND s.ended_at IS NULL AND s.contract = 'approved')`;
    // A woman sees the men with a score; anyone else the agency streamers.
    const only = !featured ? '' : womanOk(me) ? "AND u.gender = 'Erkek' AND coalesce(f.score, 0) > 0" : `AND ${streamerOnly}`;
    const order = list === 'new' ? 'u.created_at DESC' : featured ? 'score DESC, a.seen DESC NULLS LAST' : 'a.seen DESC NULLS LAST, u.created_at DESC';
    // One page of the list among `ids` (null: everyone); `f`, the week's scores ({ ids, scores }) for 'featured'.
    // 'new' carries PLAN_PER_CALL (core.mjs): a kept plan reads it far more slowly for someone who blocked many.
    const page = async (ids, f) =>
      (
        await db.query(
          `${list === 'new' ? `${PLAN_PER_CALL} ` : ''}${f ? 'WITH f AS (SELECT * FROM unnest($4::uuid[], $5::numeric[]) AS f(uid, score)) ' : ''}SELECT u.*, a.seen, ${f ? 'coalesce(f.score, 0)' : '0'} AS score
             FROM users u
             JOIN LATERAL (SELECT max(s.last_seen_at) AS seen FROM sessions s WHERE s.user_id = u.id) a ON true
             ${f ? 'LEFT JOIN f ON f.uid = u.id' : ''}
            WHERE u.id <> $1 AND u.deleted_at IS NULL AND NOT ${unfinishedSql('u')} ${ids ? 'AND u.id = ANY($3::uuid[])' : ''}
              AND ${crewSeen('u.id', '$1')}
              AND ($2::text IS NULL OR u.gender IS NULL OR u.gender <> $2)
              AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = $1))
              ${only}
            ORDER BY ${order}
            LIMIT 60`,
          [me.id, me.gender ?? null, ...(ids || f ? [ids] : []), ...(f ? [f.ids, f.scores] : [])],
        )
      ).rows;
    // Every call looked at every account (perf audit, Dec 2026). Now each list first reads the few who can be on it:
    let rows = null;
    let located = false;
    if (list === 'near') {
      ({ rows, located } = await nearPage(me));
    } else if (list === 'home') {
      // The people of the most recently seen sessions (index sessions_seen), those seen after the window's last one:
      // nobody outside is seen later, so when they fill the page after the filters, it is the whole list's first page.
      // Otherwise a wider window; with every session in it, every account is read (people never seen come last).
      for (let win = 2000; !rows && win <= 32_000; win *= 4) {
        const w = (await db.query('SELECT user_id, last_seen_at FROM sessions ORDER BY last_seen_at DESC LIMIT $1', [win])).rows;
        if (w.length < win) break;
        const edge = w.at(-1).last_seen_at.getTime();
        const got = await page([...new Set(w.filter((x) => x.last_seen_at.getTime() > edge).map((x) => x.user_id))]);
        if (got.length === 60) rows = got;
      }
    } else if (featured) {
      const f = await featuredScores(live());
      if (womanOk(me)) {
        // Only men with a score: the highest scores first, more of them while the page isn't full. Everyone with the
        // last one's score is taken too, so nobody left out could come before anyone on the page.
        const n = f.scores.findIndex((x) => !(Number(x) > 0));
        const scored = n < 0 ? f.ids.length : n;
        for (let k = 240; !rows; k *= 4) {
          let end = Math.min(k, scored);
          while (end < scored && Number(f.scores[end]) === Number(f.scores[end - 1])) end++;
          const ids = f.ids.slice(0, end);
          const got = await page(ids, { ids, scores: f.scores.slice(0, end) });
          if (got.length === 60 || end === scored) rows = got;
        }
      } else {
        // The agency streamers (all of them, with or without a score).
        const st = (await db.query("SELECT streamer_id FROM agency_streamers WHERE ended_at IS NULL AND contract = 'approved'")).rows.map((x) => x.streamer_id);
        const on = new Set(st);
        const keep = f.ids.flatMap((id, i) => (on.has(id) ? [i] : []));
        rows = await page(st, { ids: keep.map((i) => f.ids[i]), scores: keep.map((i) => f.scores[i]) });
      }
    }
    // 'new' reads the newest accounts first (index users_newest) and stops at the page.
    rows ??= await page(null);
    const fresh = Date.now() - 5 * 60_000;
    // Each card's levels and country, for the whole list in a few queries (profiles.mjs); then what each one shows me:
    // "Profilim herkese açık" (no country either) and "Çevrimiçi durumumu göster" (privacy.mjs).
    const more = await cardsMore(rows.map((u) => u.id));
    // "Ana Sayfa'da öne çıkma" turned off (privacy.mjs discoverBoost): their Yankı level doesn't lift them on Ana Sayfa
    // (the app orders online people by it); `noBoost` only then, so an older app reads nothing new.
    const choices = await privacyMap(db, rows.map((u) => u.id));
    const users = await shownToViewer(db, me.id, rows.map((u) => ({ id: u.id, name: u.name, ...profileOf(u), online: !!u.seen && new Date(u.seen).getTime() > fresh, ...more[u.id], ...(choices.get(u.id)?.discoverBoost === false && { noBoost: true }) })));
    // How far each one is from me by our two cities (city-coords.mjs); none where a city is unknown or hidden.
    for (const u of users) u.distance = cityDistance(me.city, u.city);
    // And by the two phones, where both have a location (nearby.mjs).
    const near = await nearFrom(me.id, users.map((u) => u.id));
    for (const u of users) if (near.has(u.id)) u.near = near.get(u.id);
    return { ...(list === 'near' && { located }), users: users.map((u) => (u.private ? { ...u, country: null } : u)) };
  },

  /** Who `user` follows (default: me). Another person's list leaves out anyone either of us blocked. */
  async 'GET /api/following'(req, url) {
    return followList(await auth(req), url, 'following');
  },

  /** Who follows `user` (default: me), newest first, with when; the app tells me about new followers from it. */
  async 'GET /api/followers'(req, url) {
    return followList(await auth(req), url, 'followers');
  },

  /** Blocking also ends follows both ways and a bond between us; the other person is not told. */
  async 'POST /api/block'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const to = userId(b.to);
    if (to === me.id) throw new HttpError(400, 'Kendini engelleyemezsin');
    if (b.block === false) {
      await db.query('DELETE FROM blocks WHERE blocker = $1 AND blocked = $2', [me.id, to]);
      return { blocked: false };
    }
    await liveUser(to);
    await tx(async (c) => {
      // Both accounts first, in id order, as the bond and gift routes lock them (bonds.mjs lockPair): the blocks row's
      // foreign keys would otherwise take them one by one in blocker-then-blocked order and could wait on a bond
      // answer holding the other one (a deadlock the concurrent money test found, 21 Nov 2026).
      await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[me.id, to]]);
      await c.query('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2) ON CONFLICT DO NOTHING', [me.id, to]);
      await c.query('DELETE FROM follows WHERE (follower = $1 AND followee = $2) OR (follower = $2 AND followee = $1)', [me.id, to]);
      // Following each other's room ends with it too (room-follow.mjs).
      await c.query('DELETE FROM room_follows WHERE (owner_id = $1 AND user_id = $2) OR (owner_id = $2 AND user_id = $1)', [me.id, to]);
      // So does a bond between us, told to nobody (bonds.mjs).
      await endBondOnBlock(c, me.id, to);
    });
    followersChanged([me.id, to]);
    // Profil izleri: a mark the blocked person left on me comes off (its own transaction, my row locked first).
    await clearMarks(me.id, { how: 'block', by: me.id, from: to });
    return { blocked: true };
  },

  async 'GET /api/blocks'(req) {
    const me = await auth(req);
    const r = await db.query('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked WHERE b.blocker = $1 ORDER BY b.created_at DESC', [me.id]);
    return { users: r.rows.map(card) };
  },

  async 'POST /api/report'(req) {
    const me = await auth(req);
    // One account can't fill the moderators' queue (audit, Dec 2026: made-up ids in a loop made thousands of open
    // reports a minute, and real reports waited behind them until staff dismissed every one by hand).
    limit(`report:${me.id}`, REPORTS_PER_MINUTE, 'Çok fazla şikâyet gönderdin; bir dakika bekleyip tekrar dene');
    const b = await readJson(req);
    if (!REPORT_TYPES.includes(b.type)) throw new HttpError(400, 'Geçersiz şikâyet türü');
    if (typeof b.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(b.id)) throw new HttpError(400, 'Geçersiz hedef');
    const reason = text(b.reason, 1, 60, 'Sebep');
    const note = b.note === undefined ? '' : text(b.note, 0, 500, 'Not');
    const said = lineOf(b);
    const lines = linesOf(b);
    const wanted = pickedOf(b);
    const photos = reportPhotosOf(b.photos, me);
    let inRoom = roomOf(b);
    const target = REPORT_TARGETS[b.type];
    if (!target.shape.test(b.id) || !(await db.query(target.sql, [b.id])).rowCount) {
      throw new HttpError(404, `Şikâyet ettiğin ${target.what} bulunamadı, silinmiş olabilir. Sayfayı yenileyip tekrar dene.`);
    }
    // A repeat of a report still open only updates it (below), so only a new one counts against the day's reports.
    const repeat = await db.query("SELECT 1 FROM reports WHERE reporter = $1 AND target_type = $2 AND target_id = $3 AND status = 'open'", [me.id, b.type, b.id]);
    if (!repeat.rowCount) {
      const day = await db.query("SELECT count(*)::int AS n FROM reports WHERE reporter = $1 AND created_at > now() - interval '24 hours'", [me.id]);
      if (day.rows[0].n >= REPORTS_PER_DAY) {
        throw Object.assign(new HttpError(429, `Bir günde en fazla ${REPORTS_PER_DAY} şikâyet gönderebilirsin. Yarın tekrar dene; acil bir durum varsa Destek merkezinden bize yaz.`), {
          extra: { code: 'reports_day' },
        });
      }
    }
    // The messages picked: only what this person wrote to me themselves.
    const picks = wanted.length && b.id !== me.id
      ? (await db.query('SELECT id, body FROM messages WHERE id = ANY($1::bigint[]) AND sender = $2 AND recipient = $3 AND source <> ALL($4) ORDER BY id', [wanted, b.id, me.id, [...AUTO_SOURCES, 'follow', 'call', 'ready']])).rows
      : [];
    // Nothing for staff to judge by: refused, with what to add. A message, an Anlar post or a comment is its own
    // evidence; a repeat of an open report only adds to it. An older app's report (it picks nothing) also passes with
    // the person's room lines it sends along, or when they wrote to the reporter (copied below).
    if (!repeat.rowCount && ['user', 'room', 'family'].includes(b.type) && !photos.length && !explained(note) && !said && !lines.length && !picks.length) {
      const wrote = b.type === 'user' && !wanted.length && (await db.query(
        `SELECT 1 FROM (SELECT m.sender, m.source FROM messages m
                         WHERE LEAST(m.sender, m.recipient) = LEAST($1::uuid, $2::uuid) AND GREATEST(m.sender, m.recipient) = GREATEST($1::uuid, $2::uuid)
                         ORDER BY m.id DESC LIMIT $3) t WHERE t.sender = $2::uuid AND t.source <> ALL($4) LIMIT 1`,
        [me.id, b.id, REPORT_CHAT, [...AUTO_SOURCES, 'follow', 'call', 'ready']],
      )).rowCount;
      if (!wrote) {
        throw Object.assign(new HttpError(400, `Şikâyetinde bakacağımız bir şey yok. Ne olduğunu en az ${PROOF_NOTE} karakterle yaz ya da ekran görüntüsü ekle; ekibimiz buna bakarak karar verir.`), {
          extra: { code: 'report_empty' },
        });
      }
    }
    // A screenshot must really be in the storage, within the type and size of a report's photo; checked before
    // anything is written, so a bad one leaves no report behind.
    for (const p of photos) await verifyUpload(p, 'report');
    if (inRoom && !(await db.query('SELECT 1 FROM rooms WHERE id = $1', [inRoom])).rowCount) inRoom = null;
    // One open report per person and target (reports_open_once): reporting it again while it is open keeps the
    // newer reason (and note, if one is given) instead of dropping it. updated: it was such a repeat.
    const r = await db.query(
      `INSERT INTO reports (reporter, target_type, target_id, reason, note, room_id) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (reporter, target_type, target_id) WHERE status = 'open'
       DO UPDATE SET reason = EXCLUDED.reason, note = CASE WHEN EXCLUDED.note <> '' THEN EXCLUDED.note ELSE reports.note END,
                     room_id = coalesce(EXCLUDED.room_id, reports.room_id), created_at = now()
       RETURNING id, (xmax::text <> '0') AS updated`,
      [me.id, b.type, b.id, reason, note, inRoom],
    );
    const reportId = r.rows[0].id;
    // Screenshots (Ekran görüntüsü ekle): a repeat that brings photos replaces the earlier ones, whose files go
    // once nothing holds them (media.mjs keeps a file a report still holds).
    if (photos.length) {
      const old = await db.query('DELETE FROM report_photos WHERE report_id = $1 RETURNING url', [reportId]);
      await db.query('INSERT INTO report_photos (report_id, n, url) SELECT $1, o.n, o.url FROM unnest($2::text[]) WITH ORDINALITY o(url, n)', [reportId, photos]);
      const dropped = old.rows.map((x) => x.url).filter((u) => !photos.includes(u));
      if (dropped.length) removeFiles(dropped);
    }
    // The person's last room lines as the reporter's phone had them (a report of someone else from a room); a repeat
    // that brings lines replaces them.
    if (lines.length && b.id !== me.id) {
      await db.query('DELETE FROM report_room_lines WHERE report_id = $1', [reportId]);
      await db.query(
        `INSERT INTO report_room_lines (report_id, n, sender, room_id, body, said_at, picked)
         SELECT $1, o.n, $2, $3, o.body, o.said_at, o.picked FROM unnest($4::text[], $5::timestamptz[], $6::boolean[]) WITH ORDINALITY o(body, said_at, picked, n)`,
        [reportId, b.id, inRoom, lines.map((l) => l.text), lines.map((l) => l.at), lines.map((l) => l.picked)],
      );
    }
    // A direct message reported by the person it was sent to: a copy stays with the report as the staff's evidence
    // (admin.mjs), whatever later happens to the message (an account deletion erases it). Someone it wasn't sent to
    // copies nothing: a report doesn't open other people's chats to staff.
    let sender = null;
    let copied = null;
    let byItself = false;
    if (b.type === 'message' && /^\d{1,18}$/.test(b.id)) {
      const copy = await db.query(
        `INSERT INTO report_messages (report_id, message_id, sender, recipient, body, image_url, sent_at, voice_url, voice_ms, source)
         SELECT $1, m.id, m.sender, m.recipient, m.body, m.image_url, m.created_at, m.voice_url, m.voice_ms, m.source FROM messages m WHERE m.id = $2 AND m.recipient = $3
         ON CONFLICT (report_id) DO NOTHING RETURNING sender, body, source`,
        [reportId, b.id, me.id],
      );
      sender = copy.rows[0]?.sender ?? null;
      copied = copy.rows[0]?.body ?? null;
      // The system wrote it in their name: kept (marked) for staff, but it counts against nobody.
      byItself = isAuto(copy.rows[0]?.source);
    }
    // Its sender, also on a repeat (the copy is already there): whose chat with the reporter is copied below.
    const dmWith = b.type === 'message' ? (sender ?? (await db.query('SELECT sender FROM report_messages WHERE report_id = $1 AND recipient = $2', [reportId, me.id])).rows[0]?.sender ?? null) : null;
    // The last direct messages between the reporter and the person reported (or the sender of the reported message):
    // the reporter's own chat, both directions, copied so staff read what was said whatever happens to the messages
    // later. Each repeat adds what came since; a message already copied stays as it was.
    const other = b.type === 'user' ? (b.id !== me.id ? b.id : null) : dmWith;
    if (other) {
      await db.query(
        `INSERT INTO report_chats (report_id, message_id, sender, recipient, body, image_url, voice_url, voice_ms, sent_at, retracted_at, source)
         SELECT $1, m.id, m.sender, m.recipient, m.body, m.image_url, m.voice_url, m.voice_ms, m.created_at, m.retracted_at, m.source FROM messages m
          WHERE LEAST(m.sender, m.recipient) = LEAST($2::uuid, $3::uuid) AND GREATEST(m.sender, m.recipient) = GREATEST($2::uuid, $3::uuid)
          ORDER BY m.id DESC LIMIT $4
         ON CONFLICT (report_id, message_id) DO NOTHING`,
        [reportId, me.id, other, REPORT_CHAT],
      );
    }
    // The ones picked, marked; an older one than those 20 is copied too. A repeat adds its picks to the earlier ones.
    if (picks.length) {
      await db.query(
        `INSERT INTO report_chats (report_id, message_id, sender, recipient, body, image_url, voice_url, voice_ms, sent_at, retracted_at, source, picked)
         SELECT $1, m.id, m.sender, m.recipient, m.body, m.image_url, m.voice_url, m.voice_ms, m.created_at, m.retracted_at, m.source, true FROM messages m WHERE m.id = ANY($2::bigint[])
         ON CONFLICT (report_id, message_id) DO UPDATE SET picked = true`,
        [reportId, picks.map((m) => m.id)],
      );
    }
    // A room chat line (Mesajı şikâyet et, owners 16 Dec 2026): kept with the report as the reporter's phone showed it
    // (room chat isn't stored here); a repeat of the open report keeps the newer line. A room that is gone is left out.
    let room = null;
    if (said && b.id !== me.id) {
      room = said.room && (await db.query('SELECT 1 FROM rooms WHERE id = $1', [said.room])).rowCount ? said.room : null;
      await db.query(
        `INSERT INTO report_lines (report_id, sender, room_id, body, said_at) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (report_id) DO UPDATE SET room_id = EXCLUDED.room_id, body = EXCLUDED.body, said_at = EXCLUDED.said_at, copied_at = now()`,
        [r.rows[0].id, b.id, room, said.text, said.at],
      );
    }
    // Another app's ad in the reported line (ad-reports.mjs): a warning for staff, and the sender muted at once for a
    // direct message (the server's own copy) or once enough people reported their room lines. Never fails the report.
    // Lines picked in the report of a person go the same way (direct messages first), until one is an ad.
    const toCheck = [];
    if (sender && !byItself) toCheck.push({ place: 'dm', sender, body: copied });
    if (b.type === 'user' && b.id !== me.id) {
      if (said) toCheck.push({ place: 'room', sender: b.id, body: said.text, roomId: room });
      for (const m of picks) toCheck.push({ place: 'dm', sender: b.id, body: m.body, picked: true });
      for (const l of lines) if (l.picked) toCheck.push({ place: 'room', sender: b.id, body: l.text, roomId: inRoom, picked: true });
    }
    for (const line of toCheck) if (await adReport({ reportId, reporter: me.id, ...line }).catch((e) => void console.error('ad report', e.message))) break;
    // Many people reporting one account (or messages it sent): the category's policy step (sanctions.mjs). Never fails the report.
    const accused = b.type === 'user' && b.id !== me.id ? b.id : byItself ? null : sender;
    if (accused) await autoFromReports(accused, reason).catch((e) => console.error('auto sanction', e.message));
    return { ok: true, reported: true, updated: r.rows[0].updated };
  },

  /**
   * A refusal the app made before sending (room and group chats, moments, room polls …, lib/contact-filter):
   * nothing reached the server, so the app reports which kind and where, and since Dec 2026 the refused `text`
   * (its first 500 characters are kept) and, in a room's chat, the `room` id; older apps send neither. In a
   * private chat `to`, whom it was written to (apps after 1.2.11): the panel's "Kime". It is
   * counted like the server's own refusals (core.mjs countRefusal, at most 20 a minute), the automatic mute
   * included: the answer carries strikesLeft near the limit, or muted / until when this one started the mute.
   */
  async 'POST /api/contact/refusals'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (!CATEGORIES.includes(b.category)) throw new HttpError(400, 'Geçersiz tür');
    if (typeof b.place !== 'string' || b.place.length > 40 || !APP_PLACE.test(b.place)) throw new HttpError(400, 'Geçersiz yer');
    // The count never fails on them: a text that isn't one, or a room id that isn't one (a demo room), is left out.
    const said = typeof b.text === 'string' ? b.text.slice(0, 4000) : null;
    return { counted: true, ...(await countRefusal(me.id, b.category, b.place, { text: said, room: b.room, to: /^dm(\.|$)/.test(b.place) && UUID.test(b.to ?? '') ? b.to : null })) };
  },
};
