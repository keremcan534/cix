// Aile: families on the server, so every phone sees the same families, members and chat.
//
//   GET  /api/families?q=&tab=&offset=          → { families, mine, foundPrice, tab }   (no tab, as older apps ask: the 50 with
//                                                  the most gifts this week; tab suggested|weekly|rising|new|friends: Keşfet)
//   GET  /api/family?id=                        → { family, members, myRole, myRank, requested, requests, rejoinAt, leaveDays,
//                                                  leaveHours, ranks, may, quotas, transfer, offer }   (no id: mine, or family null)
//   POST /api/families      { name, ref, price?, tag?, slogan?, description?, category?, language?, country?, interests?,
//                             emblem?, color?, access? } → { family, user, replay }   (founding fee: live familyFoundPrice;
//                                                  a newer app sends the price it showed, an older one showed FAMILY_COST)
//   POST /api/family/join   { id, join?, note? } → { joined } | { requested }  (join: false takes my request back)
//   POST /api/family/request { userId, accept } → { members }              (Aile yetkileri: members)
//   POST /api/family/invite { userId }          → { invited }              (members: someone with no family)
//   GET  /api/family/invites                    → { invites }              (mine, open families only, newest first)
//   POST /api/family/invite/answer { id, accept } → { joined }             (accept joins; decline drops the invite)
//   POST /api/family/leave                      → { left: true, rejoinAt } (the leader of others: refused)
//   POST /api/family/kick   { userId, reason? } → { members }              (kick: someone below my rank)
//   POST /api/family/role   { userId, role }    → { members }              (older apps: helper/member as ranks; owner offers
//                                                  the family, answered 409 with what happens)
//   POST /api/family/settings { announcement?, joinMode?, access?, tag?, theme?, name?, slogan?, description?, category?,
//                               language?, country?, interests?, emblem?, color?, minLevel?, minDays?, joinLanguage?,
//                               joinCountry? } → { family }   (announcement: announce; the rest: profile)
// The ranks, handover, disband, invite link, history and cover are in family-manage.mjs; the family chat in
// family-chat.mjs (Faz 2); staff's routes and the minute's count in family-admin.mjs.
//
// One family per person (family_members' key). Five ranks (family-rules.mjs FAMILY_RANKS): someone acts only on ranks
// below their own, and what each rank may do is set in Canlı ayarlar › Aile yetkileri. `role` is kept for older apps
// (owner, helper, member). A family's power is still the coins its members spent on gifts since they joined
// (gift_events): its level and size limit follow from that (FAMILY_XP) until Faz 3 moves them to activity. The lists
// read each family's numbers from family_stats (counted every minute, family-admin.mjs); one family's own page counts
// them now. Neither sums anyone's whole gift history: each member's gifts of the weeks before this one are stored once
// a week, a day into the new week (power_settled, settlePower), and only the ones after are summed. Names, texts and
// chat pass the contact filter, and a mute on public text stops chatting.
//
// Who may come in: open, approve, invite (invites and the invite link only), closed (nobody for now); the family's own
// conditions (level, account age, language, country) hold for joining, asking and the link, not for an invite a manager
// chose to send. After leaving of one's own accord everyone waits family_rejoin_hours before joining any family, and a
// streamer (streamer-rule.mjs) family_rejoin_days before joining another one (going back is allowed); someone the
// family put out doesn't wait. The leader can't leave while others are in it: they hand it over (the new leader
// accepts) or disband it. Founding needs Cömertlik at family_found_min_level (owners, 6 Dec 2026: as opening a room,
// rooms.mjs mayOpenRoom; Yankı no longer counts, since received gifts would raise it and a big enough family's owner
// may cash out, streamer-rule.mjs), an account
// family_found_min_days old and no live mute or ban.
import { growthLevel, memberLevelView } from './family-score.mjs';
import { ecoOn, equippedView } from './family-eco.mjs';
import { HttpError, LIVE_SANCTION, auth, blockedBetween, db, int, limit, once, publicText, readJson, tx, userId } from './core.mjs';
import { crewSeen } from './crew-rule.mjs';
import { notify } from './push.mjs';
import { spendCoins } from './wallet.mjs';
import { familyRulesOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { isStreamer } from './streamer-rule.mjs';
import { FAMILY_COLORS, FAMILY_EMBLEMS, JOIN_MODES, RANK_FAMILY_EMBLEMS, RANK_IDS, rankOfRole, rankStep, roleOfRank } from './family-rules.mjs';
import { COUNTRIES, LANGUAGES, languageName } from './profile-rules.mjs';
import { INTERESTS } from './social.mjs';
import { levelsOf } from './profiles.mjs';
import { assistantSay } from './family-assistant.mjs';
import { shownGender, shownGenderSql } from './woman-rule.mjs';

/** The founding fee older apps show (compiled); the price now is live familyFoundPrice (Canlı ayarlar › Aile). */
export const FAMILY_COST = 500;

/**
 * The founding fee now; a newer app sends the price it showed (another one now: 409 price_changed), an older one
 * sends none and showed FAMILY_COST (another one now: 409 update_required). Nothing moves on either.
 */
function foundPrice(shown) {
  const price = live().familyFoundPrice;
  const fmt = (n) => n.toLocaleString('tr-TR');
  if (shown !== undefined && shown !== null) {
    if (shown !== price) throw Object.assign(new HttpError(409, `Aile kurma ücreti değişti: artık ${fmt(price)} jeton. Yeni ücreti görüp yeniden dene.`), { extra: { code: 'price_changed', price } });
  } else if (price !== FAMILY_COST) {
    throw Object.assign(new HttpError(409, 'Aile kurma ücreti değişti. Aile kurmak için uygulamayı güncelle.'), { extra: { code: 'update_required' } });
  }
  return price;
}
/** Power needed for each level (app: data/rules FAMILY_XP). */
export const FAMILY_XP = [0, 1_000, 3_000, 6_000, 10_000, 16_000, 24_000, 35_000, 50_000, 70_000, 95_000, 130_000, 175_000, 230_000, 300_000];
export const familyLevel = (power) => FAMILY_XP.reduce((lvl, t, i) => (power >= t ? i + 1 : lvl), 1);
export const familyCapacity = (level) => 50 + (level - 1) * 25;

export const WEEK = `(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`;
/**
 * Where the stored part of each member's power ends (family_members.power_settled_to, migration 218): the start of the
 * week a day ago, Turkey time, so never after WEEK. A gift row carries its transaction's start time and no transaction
 * stays open anywhere near a day (core.mjs PG_LIMITS), so no gift from before it can still arrive.
 */
export const SETTLE_TO = `(date_trunc('week', (now() - interval '1 day') AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`;
const ROLES = ['owner', 'helper', 'member'];
/** Ranks in order, for ORDER BY. */
export const RANK_ORDER = `array_position(ARRAY['reis','yardimci','yonetici','kidemli','uye']::text[], fm.rank)`;

export const rules = () => familyRulesOf(live());
export const iso = (t) => (t === null || t === undefined ? null : new Date(t).toISOString());

export const familyId = (v) => {
  const id = typeof v === 'string' && /^\d{1,18}$/.test(v) ? Number(v) : int(v, 1, Number.MAX_SAFE_INTEGER);
  if (!id || !Number.isSafeInteger(id)) throw new HttpError(400, 'Geçersiz aile');
  return id;
};

/** Members and power (all time, this week) of each family in `ids`, counted now. */
export async function statsOf(ids, q = db) {
  const out = Object.fromEntries(ids.map((id) => [id, { members: 0, power: 0, weekly: 0 }]));
  if (!ids.length) return out;
  // Each member's stored part and their gifts since it ends (index gift_events_by_sender): a week and a day of gifts
  // at most, not their whole history (Dec 2026 audit: a family of heavy gifters took a second to open).
  const r = await q.query(
    `SELECT fm.family_id, count(*)::int AS n, sum(fm.power_settled + x.live)::bigint AS power, sum(x.week)::bigint AS weekly
       FROM family_members fm
       CROSS JOIN LATERAL (SELECT COALESCE(sum(g.total), 0) AS live, COALESCE(sum(g.total) FILTER (WHERE g.created_at >= GREATEST(fm.joined_at, (SELECT ${WEEK}))), 0) AS week
                             FROM gift_events g WHERE g.sender = fm.user_id AND g.created_at >= COALESCE(fm.power_settled_to, fm.joined_at)) x
      WHERE fm.family_id = ANY($1::bigint[]) GROUP BY fm.family_id`,
    [ids],
  );
  for (const x of r.rows) out[x.family_id] = { members: x.n, power: Number(x.power), weekly: Number(x.weekly) };
  return out;
}

/** Members whose stored power one statement of settlePower moves forward. */
const SETTLE_BATCH = 2_000;
/**
 * Moves each member's stored power forward to SETTLE_TO: their gifts from where it stood (from joining, the first
 * time) up to it are added once. Run by the minute's count once a week and on staff's recount (family-admin.mjs).
 * In batches by member, each one short statement; a member a request holds locked right now is left for the next
 * time (their gifts still count, read from further back). Returns how many members moved.
 */
export async function settlePower(q = db) {
  let moved = 0;
  for (let after = '00000000-0000-0000-0000-000000000000'; ; ) {
    const r = (
      await q.query(
        `WITH b AS (SELECT user_id, COALESCE(power_settled_to, joined_at) AS since FROM family_members
                     WHERE user_id > $1::uuid AND COALESCE(power_settled_to, joined_at) < ${SETTLE_TO}
                     ORDER BY user_id LIMIT ${SETTLE_BATCH} FOR UPDATE SKIP LOCKED),
              u AS (UPDATE family_members fm
                       SET power_settled = fm.power_settled + (SELECT COALESCE(sum(g.total), 0) FROM gift_events g
                                                               WHERE g.sender = b.user_id AND g.created_at >= b.since AND g.created_at < ${SETTLE_TO}),
                           power_settled_to = ${SETTLE_TO}
                      FROM b WHERE fm.user_id = b.user_id RETURNING fm.user_id)
         SELECT (SELECT count(*) FROM u)::int AS n, (SELECT user_id FROM b ORDER BY user_id DESC LIMIT 1) AS last`,
        [after],
      )
    ).rows[0];
    moved += r.n;
    if (!r.last) return moved;
    after = r.last;
  }
}

/** A family as phones read it. Older apps read the first fields; the rest are Faz 1's (a newer app reads them). */
export function view(f, s) {
  // Aile Faz 3 (family-score.mjs): with the new levels on, the level and capacity come from the family's experience.
  const g = growthLevel(f.xp);
  const level = g ? g.level : familyLevel(s.power);
  return {
    id: String(f.id),
    name: f.name,
    announcement: f.announcement,
    // Older apps know open and approve: a family that takes only invites, or nobody, reads as approve there.
    joinMode: f.join_mode === 'open' ? 'open' : 'approve',
    leader: { id: f.leader, name: f.leader_name ?? '', avatarUrl: f.leader_avatar ?? null },
    members: s.members,
    power: s.power,
    weekly: s.weekly,
    // The week's points (family_stats, counted each minute; Aile sıralaması): only in the lists, an older app ignores it.
    ...(s.points === undefined ? {} : { points: s.points }),
    level,
    capacity: g ? g.capacity : familyCapacity(level),
    createdAt: f.created_at,
    // What the leader picked (family-more.mjs): a short tag beside the name and a theme (by family level).
    tag: f.tag ?? '',
    theme: f.theme ?? 'gece',
    // Faz 1: who may come in, the profile and look, the family's own conditions, and staff's status.
    access: f.join_mode,
    slogan: f.slogan ?? '',
    description: f.description ?? '',
    category: f.category ?? '',
    language: f.language ?? 'Türkçe',
    country: f.country ?? 'TR',
    interests: f.interests ?? [],
    emblem: f.emblem ?? 'cadir',
    color: f.color ?? 'turkuaz',
    coverUrl: f.cover_url ?? null,
    conditions: { minLevel: f.join_min_level ?? 0, minDays: f.join_min_days ?? 0, language: f.join_language ?? null, country: f.join_country ?? null },
    status: f.status ?? 'active',
    disbandAt: iso(f.disband_at),
    // Members seen in the app this week (the lists' count; 0 when not counted yet).
    active: s.active ?? 0,
    // Faz 3: the experience, its level's name and steps, the union points and the activity status (null: still off).
    xp: Number(f.xp ?? 0),
    abp: Number(f.abp ?? 0),
    levelName: g?.name ?? null,
    xpFrom: g?.from ?? null,
    xpNext: g?.next ?? null,
    activity: g ? (s.activity ?? f.st_activity ?? null) : null,
    // Faz 5: the pieces the family wears (badge, frame, chat theme, medal) and whether the ecosystem is on.
    equipped: equippedView(f.equipped),
    eco: ecoOn(),
  };
}

export const FAMILY = `SELECT f.*, u.name AS leader_name, u.avatar_url AS leader_avatar FROM families f JOIN users u ON u.id = f.leader WHERE f.closed_at IS NULL`;

export async function familyView(id, q = db) {
  const r = await q.query(`${FAMILY} AND f.id = $1`, [id]);
  if (!r.rowCount) throw new HttpError(404, 'Bu aile artık yok');
  const st = await statsOf([id], q);
  const a = (await q.query('SELECT active7, activity FROM family_stats WHERE family_id = $1', [id])).rows[0];
  return view(r.rows[0], { ...st[id], active: a?.active7 ?? 0, activity: a?.activity ?? null });
}

const person = (x) => ({ id: x.user_id, name: x.name, avatarUrl: x.avatar_url ?? null, gender: x.gender ?? null });

export async function membersOf(id, q = db) {
  const r = await q.query(
    `SELECT fm.user_id, fm.role, fm.rank, fm.joined_at, u.name, u.avatar_url, ${shownGenderSql('u')} AS gender,
            (SELECT COALESCE(sum(g.total), 0) FROM gift_events g WHERE g.sender = fm.user_id AND g.created_at >= GREATEST(fm.joined_at, ${WEEK}))::bigint AS weekly
       FROM family_members fm JOIN users u ON u.id = fm.user_id
      WHERE fm.family_id = $1 AND u.deleted_at IS NULL
      ORDER BY ${RANK_ORDER}, fm.joined_at`,
    [id],
  );
  return r.rows.map((x) => ({ ...person(x), role: x.role, rank: x.rank, joinedAt: x.joined_at, weekly: Number(x.weekly) }));
}

async function requestsOf(id, q = db) {
  const r = await q.query(
    `SELECT fr.user_id, fr.created_at, fr.note, u.name, u.avatar_url, ${shownGenderSql('u')} AS gender FROM family_requests fr JOIN users u ON u.id = fr.user_id
      WHERE fr.family_id = $1 AND u.deleted_at IS NULL ORDER BY fr.created_at LIMIT 100`,
    [id],
  );
  return r.rows.map((x) => ({ ...person(x), at: x.created_at, note: x.note ?? '' }));
}

export const myMembership = async (uid, q = db) => (await q.query('SELECT family_id, role, rank, joined_at FROM family_members WHERE user_id = $1', [uid])).rows[0] ?? null;

/** The open family `id`, locked for a membership change, or 404. */
export async function lockFamily(c, id) {
  const r = await c.query('SELECT * FROM families WHERE id = $1 AND closed_at IS NULL FOR UPDATE', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Bu aile artık yok');
  return r.rows[0];
}

const PERM_REFUSED = {
  profile: 'Aileyi düzenlemeye rütben yetmiyor',
  announce: 'Duyuru yazmaya rütben yetmiyor',
  members: 'Başvuru ve davetlere bakmaya rütben yetmiyor',
  link: 'Davet bağlantısı almaya rütben yetmiyor',
  ranks: 'Rütbe vermeye rütben yetmiyor',
  kick: 'Aileden çıkarmaya rütben yetmiyor',
  log: 'Yönetim kayıtlarını görmeye rütben yetmiyor',
  chat: 'Sohbette susturma ve silme için rütben yetmiyor',
  rooms: 'Aile odası bağlamaya rütben yetmiyor',
  challenge: 'Aile Mücadelesi için rütben yetmiyor (Aile Reisi ve Reis Yardımcısı)',
  treasury: 'Hazineden sandık açmaya rütben yetmiyor (Aile Reisi ve Reis Yardımcısı)',
};
/** Whether rank `rank` may do `perm` (Canlı ayarlar › Aile yetkileri). */
export const mayDo = (rank, perm, r = rules()) => rankStep(rank) <= (r.perms[perm] ?? 1);
/** My rank in family `id` (`c`: a transaction that locked it), or 403; with `perm`, also whether my rank may do it. */
export async function memberIn(c, uid, id, perm = null) {
  const m = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [uid, id])).rows[0];
  if (!m) throw new HttpError(403, 'Bu ailede değilsin');
  if (perm && !mayDo(m.rank, perm)) throw new HttpError(403, PERM_REFUSED[perm]);
  return { rank: m.rank, step: rankStep(m.rank) };
}

/** A family staff suspended can't be changed by its members. */
export function assertNotSuspended(f) {
  if (f.status === 'suspended') throw Object.assign(new HttpError(403, 'Bu aile yönetim tarafından askıya alındı; şu an değişiklik yapılamaz'), { extra: { code: 'family_suspended' } });
}
/** Refuses a new member when the family takes nobody now: staff's status, a disband under way, or closed. */
export function assertTakesMembers(f) {
  if (f.status !== 'active') throw new HttpError(409, 'Bu aile şu an yeni üye alamıyor');
  if (f.disband_at) throw new HttpError(409, 'Bu aile dağılıyor; yeni üye alamaz');
  if (f.join_mode === 'closed') throw new HttpError(409, 'Bu aile şu an yeni üye almıyor');
}

export async function assertRoom(c, id) {
  const s = (await statsOf([id], c))[id];
  const g = growthLevel((await c.query('SELECT xp FROM families WHERE id = $1', [id])).rows[0]?.xp);
  if (s.members >= (g ? g.capacity : familyCapacity(familyLevel(s.power)))) throw new HttpError(409, 'Aile dolu');
}

/** The higher of `uid`'s Cömertlik and Yankı levels (the "kullanıcı seviyesi" of the family rules). */
export async function userLevel(uid) {
  const l = (await levelsOf([uid], { fresh: true }))[uid];
  return Math.max(l?.wealth ?? 0, l?.charm ?? 0);
}
/** `uid`'s Cömertlik level (purchased coins only, wealth-points.mjs): what founding a family asks for. */
export async function wealthLevelOf(uid) {
  return (await levelsOf([uid], { fresh: true }))[uid]?.wealth ?? 0;
}
const ageDays = (u) => Math.floor((Date.now() - new Date(u.created_at).getTime()) / 86_400_000);

/** The family's own conditions for `u` coming in by themself (joining, asking, the link). */
export async function assertConditions(c, u, f) {
  if (f.join_min_days > 0 && ageDays(u) < f.join_min_days) throw Object.assign(new HttpError(409, `Bu aileye katılmak için hesabın en az ${f.join_min_days} günlük olmalı`), { extra: { code: 'family_condition' } });
  if (f.join_min_level > 0 && (await userLevel(u.id)) < f.join_min_level) throw Object.assign(new HttpError(409, `Bu aileye katılmak için Cömertlik ya da Yankı seviyen en az ${f.join_min_level} olmalı`), { extra: { code: 'family_condition' } });
  if (f.join_language || f.join_country) {
    const x = (await c.query('SELECT languages, country FROM profile_extras WHERE user_id = $1', [u.id])).rows[0];
    if (f.join_language && !(x?.languages ?? []).includes(f.join_language)) throw Object.assign(new HttpError(409, `Bu aile ${languageName(f.join_language)} konuşanları alıyor: profilinde bu dili seç`), { extra: { code: 'family_condition' } });
    if (f.join_country && x?.country !== f.join_country) throw Object.assign(new HttpError(409, 'Bu aile başka bir ülkeden üye alıyor: profilindeki ülke uymuyor'), { extra: { code: 'family_condition' } });
  }
}

/** One row of the family's history (family_log). scope: social (members), manage (managers), staff (the panel). */
export const logFamily = (c, family, kind, { actor = null, target = null, detail = {}, scope = 'social' } = {}) =>
  c.query('INSERT INTO family_log (family_id, kind, actor, target, detail, scope) VALUES ($1, $2, $3, $4, $5, $6)', [family, kind, actor, target, JSON.stringify(detail), scope]);

/** Adds `uid` to family `id` (locked by the caller) with `rank`, drops their other requests and invites, and logs it. */
export async function addMember(c, id, uid, rank = 'uye', { actor = null, via = 'join' } = {}) {
  await c.query('INSERT INTO family_members (user_id, family_id, role, rank) VALUES ($1, $2, $3, $4)', [uid, id, roleOfRank(rank), rank]);
  await c.query('DELETE FROM family_requests WHERE user_id = $1', [uid]);
  await c.query('DELETE FROM family_invites WHERE user_id = $1', [uid]);
  await logFamily(c, id, 'joined', { actor, target: uid, detail: { via } });
  // Aile Asistanı greets everyone who comes in, not the one who founded it.
  if (via !== 'found' && via !== 'staff') {
    const name = (await c.query('SELECT name FROM users WHERE id = $1', [uid])).rows[0]?.name ?? '';
    await assistantSay(c, id, 'welcome', { ad: name });
  }
}

/**
 * A member's own rooms linked to family `id` come off it as their membership ends (left, put out, the family closed):
 * the room is theirs, and a members-only gate of a family they are no longer in would stay on it with no way to lift
 * it (family-rooms.mjs). `uid` null: every member's (the family closes).
 */
async function unlinkRoomsOf(c, id, uid, actor) {
  const r = await c.query(
    `DELETE FROM family_rooms fr USING rooms r WHERE r.id = fr.room_id AND fr.family_id = $1 AND ($2::uuid IS NULL OR r.owner = $2::uuid)
     RETURNING fr.room_id, r.title`,
    [id, uid],
  );
  for (const x of r.rows) await logFamily(c, id, 'room_unlinked', { actor, detail: { room: x.room_id, title: x.title ?? '', membershipEnded: true } });
}

/** Closes family `id` (locked by the caller): everyone out, requests, invites, links and offers gone, the row archived. */
export async function closeFamily(c, id, reason, actor = null) {
  const left = (await c.query('DELETE FROM family_members WHERE family_id = $1 RETURNING user_id', [id])).rows.map((x) => x.user_id);
  for (const uid of left) await logFamily(c, id, 'left', { actor, target: uid, detail: { closed: reason } });
  await unlinkRoomsOf(c, id, null, actor);
  await c.query('DELETE FROM family_requests WHERE family_id = $1', [id]);
  await c.query('DELETE FROM family_invites WHERE family_id = $1', [id]);
  await c.query('UPDATE family_invite_links SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [id]);
  await c.query("UPDATE family_transfers SET outcome = 'cancelled', answered_at = now() WHERE family_id = $1 AND outcome IS NULL", [id]);
  await c.query('UPDATE families SET closed_at = now(), closed_reason = $2, disband_at = NULL WHERE id = $1', [id, reason]);
  await logFamily(c, id, 'closed', { actor, detail: { reason, members: left.length } });
  return left;
}

/**
 * The family `leader` leads closes at once because their agency was closed (owners, 20 Dec 2026), without the hours a
 * disband waits. Nobody in it waits before joining another family: a wait they still had goes, and so does the wait of
 * whoever had left this one. { id, name, members } or null when they lead none.
 */
export async function closeFamilyOfAgency(c, leader, actor) {
  const f = (await c.query('SELECT id, name FROM families WHERE leader = $1 AND closed_at IS NULL FOR UPDATE', [leader])).rows[0];
  if (!f) return null;
  const id = Number(f.id);
  const members = await closeFamily(c, id, 'staff', actor);
  await c.query('DELETE FROM family_cooldowns WHERE user_id = ANY($1::uuid[]) OR family_id = $2', [members, id]);
  return { id, name: f.name, members };
}
export const tellAgencyFamilyClosed = (f) =>
  notify(f.members, { title: f.name, body: 'Reisinin ajansı kapandığı için aile dağıldı. Beklemeden başka bir aileye katılabilirsin.', data: { type: 'family_closed', family: String(f.id) } });

/** Offers made to or by `uid` in family `id` end (they left or were put out). */
const endOffersOf = (c, id, uid) =>
  c.query("UPDATE family_transfers SET outcome = 'cancelled', answered_at = now() WHERE family_id = $1 AND outcome IS NULL AND (to_user = $2 OR from_user = $2)", [id, uid]);

/**
 * Takes `uid` out of their family (if any). The last one out closes it. A leader who goes while others stay (their
 * account deleted: leaving by hand is refused before this) is followed by the most senior member as acting leader,
 * marked for staff (Panel › Aileler › Liderlik sorunları). Used by leave and account deletion (social.mjs eraseAccount).
 */
export async function leaveFamily(c, uid) {
  const m = await myMembership(uid, c);
  if (!m) return null;
  await lockFamily(c, m.family_id).catch(() => null);
  await endOffersOf(c, m.family_id, uid);
  await c.query('DELETE FROM family_members WHERE user_id = $1', [uid]);
  await logFamily(c, m.family_id, 'left', { actor: uid, target: uid });
  await unlinkRoomsOf(c, m.family_id, uid, uid);
  if (m.rank === 'reis') {
    const next = await c.query(`SELECT user_id FROM family_members fm WHERE fm.family_id = $1 ORDER BY ${RANK_ORDER}, fm.joined_at LIMIT 1`, [m.family_id]);
    if (next.rowCount) {
      const heir = next.rows[0].user_id;
      await c.query("UPDATE family_members SET rank = 'reis', role = 'owner' WHERE user_id = $1", [heir]);
      await c.query("UPDATE families SET leader = $2, leader_issue = 'acting', leader_issue_at = now() WHERE id = $1", [m.family_id, heir]);
      await logFamily(c, m.family_id, 'leader_acting', { target: heir, detail: { from: uid }, scope: 'staff' });
    }
  }
  const left = Number((await c.query('SELECT count(*) AS n FROM family_members WHERE family_id = $1', [m.family_id])).rows[0].n);
  if (!left) await closeFamily(c, m.family_id, 'empty');
  return m.family_id;
}

/**
 * The family a profile shows: { id, name, role, rank, tag, emblem, color, level, since } or null. `viewer`: someone
 * else looking, who sees nothing when the person hides their family (family_prefs.show_on_profile, Aile Faz 2).
 */
export async function familyOf(uid, q = db, { viewer = null } = {}) {
  const r = await q.query(
    `SELECT f.id, f.name, f.tag, f.emblem, f.color, f.xp, f.equipped AS f_equipped, fm.equipped AS m_equipped, fm.role, fm.rank, fm.joined_at, fm.akp, COALESCE(st.power, 0)::bigint AS power, COALESCE(p.show_on_profile, true) AS shown
       FROM family_members fm JOIN families f ON f.id = fm.family_id LEFT JOIN family_stats st ON st.family_id = f.id LEFT JOIN family_prefs p ON p.user_id = fm.user_id
      WHERE fm.user_id = $1 AND f.closed_at IS NULL`,
    [uid],
  );
  const x = r.rows[0];
  if (!x || (viewer && viewer !== uid && !x.shown)) return null;
  return { id: String(x.id), name: x.name, role: x.role, rank: x.rank, tag: x.tag ?? '', emblem: x.emblem, color: x.color, level: growthLevel(x.xp)?.level ?? familyLevel(Number(x.power)), since: iso(x.joined_at), ...memberLevelView(x.akp), ...(ecoOn() && { worn: equippedView(x.f_equipped), mine: equippedView(x.m_equipped) }) };
}

/**
 * When `uid` may join a family again; null when they may now. `family`: the one they want (a streamer may go back to
 * the one they left). The everyone-wait holds for every family.
 */
export async function rejoinAt(q, uid, family = null) {
  return (await waitOf(q, uid, family))?.until ?? null;
}
/** The wait that holds for `uid` joining `family` now: { until, other } (other: the streamer's, for other families), or null. */
async function waitOf(q, uid, family) {
  const r = (await q.query('SELECT family_id, until, any_until FROM family_cooldowns WHERE user_id = $1', [uid])).rows[0];
  if (!r) return null;
  const now = Date.now();
  const any = r.any_until && new Date(r.any_until).getTime() > now ? r.any_until : null;
  const streamer = r.until && new Date(r.until).getTime() > now && (family === null || Number(r.family_id) !== Number(family)) ? r.until : null;
  if (streamer && (!any || new Date(streamer) >= new Date(any))) return { until: streamer, other: true };
  return any ? { until: any, other: false } : null;
}
const dayText = (d) => new Date(d).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' });
const timeText = (d) => new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
/** Refuses a move into a family while a wait runs. `self`: the person is asking themself. */
export async function assertRejoin(q, uid, family, self = true) {
  const w = await waitOf(q, uid, family);
  if (!w) return;
  const when = new Date(w.until).getTime() - Date.now() > 3 * 86_400_000 ? `${dayText(w.until)} tarihine` : `${timeText(w.until)} saatine`;
  const where = w.other ? 'başka bir aileye' : 'bir aileye';
  const text = self ? `Aileden kendi isteğinle ayrıldın: ${when} kadar ${where} katılamazsın` : `Bu kişi ${when} kadar ${where} katılamaz`;
  throw Object.assign(new HttpError(409, text), { extra: { code: 'family_rejoin_wait', until: w.until } });
}

export const managers = async (id, perm = 'members') => {
  const r = rules();
  return (await db.query('SELECT user_id, rank FROM family_members WHERE family_id = $1', [id])).rows.filter((x) => mayDo(x.rank, perm, r)).map((x) => x.user_id);
};
export const membersIds = async (id, q = db) => (await q.query('SELECT user_id FROM family_members WHERE family_id = $1', [id])).rows.map((x) => x.user_id);

/** Whether family `id` has room for one more `rank` (Canlı ayarlar quotas; 0: no limit), not counting `except`. */
export async function rankHasRoom(c, id, rank, except = null) {
  const quota = rules().quotas[rank] ?? 0;
  if (!quota) return true;
  const n = Number((await c.query('SELECT count(*) AS n FROM family_members WHERE family_id = $1 AND rank = $2 AND user_id IS DISTINCT FROM $3', [id, rank, except])).rows[0].n);
  return n < quota;
}

/**
 * `me` gives `who` the rank `rank` in family `id` (locked by the caller): the ranks permission, both the person and the
 * rank below mine, and room in the rank's quota. Never the leader's (that is a handover).
 */
export async function setRank(c, me, id, who, rank) {
  if (!RANK_IDS.includes(rank) || rank === 'reis') throw new HttpError(400, 'Geçersiz rütbe');
  if (who === me.id) throw new HttpError(400, 'Kendi rütbeni değiştiremezsin');
  const mine = await memberIn(c, me.id, id, 'ranks');
  const them = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [who, id])).rows[0];
  if (!them) throw new HttpError(404, 'Bu kişi bu ailede değil');
  if (rankStep(them.rank) <= mine.step || rankStep(rank) <= mine.step) throw new HttpError(403, 'Yalnızca kendi rütbenin altındakilere, kendi rütbenin altında bir rütbe verebilirsin');
  if (them.rank === rank) return false;
  if (!(await rankHasRoom(c, id, rank, who))) {
    const name = rules().ranks.find((r) => r.id === rank)?.name ?? rank;
    throw Object.assign(new HttpError(409, `${name} kontenjanı dolu`), { extra: { code: 'rank_full' } });
  }
  await c.query('UPDATE family_members SET rank = $3, role = $4 WHERE user_id = $1 AND family_id = $2', [who, id, rank, roleOfRank(rank)]);
  await logFamily(c, id, 'rank', { actor: me.id, target: who, detail: { from: them.rank, to: rank } });
  // A promotion is told in the chat; a step down is not.
  if (rankStep(rank) < rankStep(them.rank)) {
    const name = (await c.query('SELECT name FROM users WHERE id = $1', [who])).rows[0]?.name ?? '';
    await assistantSay(c, id, 'rank', { ad: name, rütbe: rules().ranks.find((r) => r.id === rank)?.name ?? rank });
  }
  return true;
}

/** Validated profile fields from a request body (only those it has). */
async function profileFields(b, me) {
  const r = rules();
  const out = {};
  if (b.name !== undefined) out.name = await publicText(b.name, 2, 24, 'Aile adı', me, 'family.name', 'name');
  if (b.tag !== undefined) {
    // A short tag (letters and digits, at most 8).
    out.tag = await publicText(b.tag, 0, 8, 'Aile etiketi', me, 'family.tag', 'tag');
    if (out.tag && !/^[\p{L}\p{N}]+$/u.test(out.tag)) throw new HttpError(400, 'Aile etiketi yalnızca harf ve rakam olabilir');
  }
  if (b.slogan !== undefined) out.slogan = await publicText(b.slogan, 0, 60, 'Slogan', me, 'family.slogan', 'slogan');
  if (b.description !== undefined) out.description = await publicText(b.description, 0, 300, 'Açıklama', me, 'family.description', 'description');
  if (b.category !== undefined) {
    if (b.category !== '' && !r.categories.includes(b.category)) throw new HttpError(400, 'Kategoriyi listeden seç');
    out.category = b.category;
  }
  if (b.language !== undefined) {
    if (!LANGUAGES.includes(b.language)) throw new HttpError(400, 'Dili listeden seç');
    out.language = b.language;
  }
  if (b.country !== undefined) {
    if (!COUNTRIES.includes(b.country)) throw new HttpError(400, 'Ülkeyi listeden seç');
    out.country = b.country;
  }
  if (b.interests !== undefined) {
    if (!Array.isArray(b.interests) || b.interests.length > 5 || b.interests.some((i) => !INTERESTS.includes(i))) throw new HttpError(400, 'En fazla 5 ilgi alanı, listeden');
    out.interests = [...new Set(b.interests)];
  }
  if (b.emblem !== undefined) {
    // A Rütbe arması too: who may pick it is checked where it is written (rankEmblemOk).
    if (!FAMILY_EMBLEMS.includes(b.emblem) && !RANK_FAMILY_EMBLEMS.some((e) => e.id === b.emblem)) throw new HttpError(400, 'Armayı listeden seç');
    out.emblem = b.emblem;
  }
  if (b.color !== undefined) {
    if (!FAMILY_COLORS.includes(b.color)) throw new HttpError(400, 'Rengi listeden seç');
    out.color = b.color;
  }
  // access (a newer app) or joinMode (older ones: open or approve).
  const access = b.access ?? b.joinMode;
  if (access !== undefined) {
    if (!JOIN_MODES.includes(access) || (b.access === undefined && !['open', 'approve'].includes(access))) throw new HttpError(400, 'Geçersiz katılım');
    out.join_mode = access;
  }
  if (b.minLevel !== undefined) {
    const n = int(b.minLevel, 0, 100);
    if (n === null) throw new HttpError(400, 'En düşük seviye 0 ile 100 arasında olmalı');
    out.join_min_level = n;
  }
  if (b.minDays !== undefined) {
    const n = int(b.minDays, 0, 365);
    if (n === null) throw new HttpError(400, 'Hesap yaşı 0 ile 365 gün arasında olmalı');
    out.join_min_days = n;
  }
  if (b.joinLanguage !== undefined) {
    if (b.joinLanguage !== null && !LANGUAGES.includes(b.joinLanguage)) throw new HttpError(400, 'Dili listeden seç');
    out.join_language = b.joinLanguage;
  }
  if (b.joinCountry !== undefined) {
    if (b.joinCountry !== null && !COUNTRIES.includes(b.joinCountry)) throw new HttpError(400, 'Ülkeyi listeden seç');
    out.join_country = b.joinCountry;
  }
  return out;
}
/**
 * A Rütbe arması in `fields` that the family doesn't wear yet (`was`: its emblem now): my Rütbe must give it
 * (family-rank-emblem.mjs, loaded here: it imports the Rütbe engine). The one it wears is kept without a check.
 */
async function rankEmblemOk(c, uid, fields, was) {
  if (fields.emblem === undefined || fields.emblem === was || !RANK_FAMILY_EMBLEMS.some((e) => e.id === fields.emblem)) return;
  await (await import('./family-rank-emblem.mjs')).assertRankEmblem(c, uid, fields.emblem);
}
const COLUMNS = ['name', 'tag', 'slogan', 'description', 'category', 'language', 'country', 'interests', 'emblem', 'color', 'join_mode', 'join_min_level', 'join_min_days', 'join_language', 'join_country'];
/** Writes `fields` (from profileFields) to family `id`. */
export async function writeProfile(c, id, fields) {
  const cols = COLUMNS.filter((k) => fields[k] !== undefined);
  if (!cols.length) return;
  await c.query(`UPDATE families SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map((k) => fields[k])]);
}

/** Why `me` can't found a family now, as the conditions' list (Aile kur shows it); none when they can. */
export async function foundConditions(c, me) {
  const s = live();
  const level = s.familyFoundMinLevel > 0 ? await wealthLevelOf(me.id) : null;
  const days = ageDays(me);
  const penalty = (await c.query(`SELECT 1 FROM user_sanctions s WHERE s.user_id = $1 AND s.sanction_type = ANY($2::text[]) AND ${LIVE_SANCTION} LIMIT 1`, [me.id, ['mute_global_text', 'mute_global_voice', 'mute_all', 'account_ban']])).rowCount > 0;
  const inFamily = !!(await myMembership(me.id, c));
  const wait = await rejoinAt(c, me.id, null);
  // A condition staff set to 0 is not one: left out of the list.
  return [
    ...(s.familyFoundMinLevel > 0 ? [{ id: 'level', label: `Cömertlik seviyesi en az ${s.familyFoundMinLevel}`, ok: level >= s.familyFoundMinLevel, need: s.familyFoundMinLevel, have: level }] : []),
    ...(s.familyFoundMinDays > 0 ? [{ id: 'age', label: `Hesap en az ${s.familyFoundMinDays} günlük`, ok: days >= s.familyFoundMinDays, need: s.familyFoundMinDays, have: days }] : []),
    { id: 'penalty', label: 'Aktif cezan yok', ok: !penalty },
    { id: 'family', label: 'Başka bir ailede değilsin', ok: !inFamily },
    { id: 'wait', label: 'Aileden ayrıldıktan sonraki bekleme bitti', ok: !wait, until: wait ? iso(wait) : null },
  ];
}
const FOUND_REFUSED = {
  level: (x) => `Aile kurmak için Cömertlik seviyen en az ${x.need} olmalı (şu an ${x.have})`,
  age: (x) => `Aile kurmak için hesabın en az ${x.need} günlük olmalı (şu an ${x.have} gün)`,
  penalty: () => 'Aktif bir cezan varken aile kuramazsın',
  family: () => 'Zaten bir ailedesin',
};

/** The Keşfet tabs a newer app asks for. */
const TABS = ['suggested', 'weekly', 'rising', 'new', 'friends'];
const LIST_FROM = `SELECT f.*, u.name AS leader_name, u.avatar_url AS leader_avatar, COALESCE(st.power, 0)::bigint AS st_power, COALESCE(st.weekly, 0)::bigint AS st_weekly, COALESCE(st.points, 0)::int AS st_points,
         COALESCE(st.active7, 0) AS st_active, COALESCE(st.joined7, 0) AS st_joined, st.activity AS st_activity
    FROM families f JOIN users u ON u.id = f.leader LEFT JOIN family_stats st ON st.family_id = f.id`;
const LISTED = `f.closed_at IS NULL AND f.status = 'active'`;

/** One page of families for the lists, by the counted numbers (family_stats), each with its members now. */
async function listOf(me, { q, tab, offset }) {
  const args = [];
  const p = (v) => `$${args.push(v)}`;
  // A test account's family (crew-rule.mjs) only the test accounts find.
  let where = `${LISTED} AND ${crewSeen('f.leader', p(me.id))}`;
  let order = 'st_points DESC, st_weekly DESC, st_power DESC, f.id';
  let join = '';
  if (q) {
    // An Aile ID or a name.
    const byId = /^\d{1,18}$/.test(q) ? ` OR f.id = ${p(Number(q))}` : '';
    where += ` AND (f.name ILIKE ${p(`%${q.replace(/[\\%_]/g, '\\$&')}%`)}${byId})`;
  }
  // Haftanın (and Sıralama › Aileler): by the week's points (owners, 21 Dec 2026: not by coins).
  if (tab === 'weekly') order = 'st_points DESC, st_active DESC, st_weekly DESC, f.id';
  else if (tab === 'rising') {
    where += ' AND COALESCE(st.joined7, 0) > 0';
    order = 'st_joined DESC, st_active DESC, f.id';
  } else if (tab === 'new') {
    where += " AND f.created_at > now() - interval '30 days'";
    order = 'f.created_at DESC';
  } else if (tab === 'friends') {
    join = ` JOIN (SELECT fm.family_id, count(*)::int AS n FROM follows fl JOIN family_members fm ON fm.user_id = fl.followee WHERE fl.follower = ${p(me.id)} GROUP BY fm.family_id) fr ON fr.family_id = f.id`;
    order = 'fr.n DESC, st_active DESC, f.id';
  } else if (tab === 'suggested') {
    // Not by gifts: shared interests, the family's language among mine, my country, people I follow in it, and how
    // alive it is this week; families that take nobody now come last.
    const x = (await db.query('SELECT languages, country FROM profile_extras WHERE user_id = $1', [me.id])).rows[0];
    const interests = p(me.interests ?? []);
    const langs = p(x?.languages ?? []);
    const country = p(x?.country ?? 'TR');
    join = ` LEFT JOIN (SELECT fm.family_id, count(*)::int AS n FROM follows fl JOIN family_members fm ON fm.user_id = fl.followee WHERE fl.follower = ${p(me.id)} GROUP BY fm.family_id) fr ON fr.family_id = f.id`;
    order = `(cardinality(ARRAY(SELECT unnest(f.interests) INTERSECT SELECT unnest(${interests}::text[]))) * 3
              + CASE WHEN f.language = ANY(${langs}::text[]) THEN 4 ELSE 0 END + CASE WHEN f.country = ${country} THEN 2 ELSE 0 END
              + COALESCE(fr.n, 0) * 5 + LEAST(COALESCE(st.active7, 0), 20) + CASE WHEN f.join_mode = 'closed' THEN -50 ELSE 0 END) DESC, st_active DESC, f.id`;
  }
  const rows = (await db.query(`${LIST_FROM}${join} WHERE ${where} ORDER BY ${order} LIMIT 51 OFFSET ${p(offset)}`, args)).rows;
  const ids = rows.map((f) => Number(f.id));
  const counts = ids.length ? (await db.query('SELECT family_id, count(*)::int AS n FROM family_members WHERE family_id = ANY($1::bigint[]) GROUP BY family_id', [ids])).rows : [];
  const members = new Map(counts.map((x) => [Number(x.family_id), x.n]));
  return {
    families: rows
      .slice(0, 50)
      .map((f) => view(f, { members: members.get(Number(f.id)) ?? 0, power: Number(f.st_power), weekly: Number(f.st_weekly), points: f.st_points, active: f.st_active }))
      .filter((f) => f.members > 0),
    more: rows.length > 50,
  };
}

export const familyRoutes = {
  async 'GET /api/families'(req, url) {
    const me = await auth(req);
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 24);
    const tab = TABS.includes(url.searchParams.get('tab')) ? url.searchParams.get('tab') : null;
    const offset = Math.min(Math.max(Number(url.searchParams.get('offset')) || 0, 0), 1000);
    const { families, more } = await listOf(me, { q, tab, offset });
    const mine = await myMembership(me.id);
    // foundPrice: what founding one costs now (an older app ignores it and shows its own).
    return { families, mine: mine ? String(mine.family_id) : null, foundPrice: live().familyFoundPrice, tab, more };
  },

  async 'GET /api/family'(req, url) {
    const me = await auth(req);
    const mine = await myMembership(me.id);
    const raw = url.searchParams.get('id');
    const id = raw ? familyId(raw) : mine ? Number(mine.family_id) : null;
    const wait = await rejoinAt(db, me.id);
    const r = rules();
    const ranks = r.ranks.map((x) => ({ id: x.id, name: x.name, quota: r.quotas[x.id] ?? 0 }));
    // An offer to me to lead a family (from any family I am in), shown wherever I look.
    const offer = (
      await db.query(
        `SELECT t.id, t.family_id, t.expires_at, u.id AS from_id, u.name AS from_name, f.name AS family_name FROM family_transfers t JOIN users u ON u.id = t.from_user JOIN families f ON f.id = t.family_id
          WHERE t.to_user = $1 AND t.outcome IS NULL AND t.expires_at > now() LIMIT 1`,
        [me.id],
      )
    ).rows[0];
    const offerView = offer ? { id: String(offer.id), family: { id: String(offer.family_id), name: offer.family_name }, from: { id: offer.from_id, name: offer.from_name }, expiresAt: iso(offer.expires_at) } : null;
    const empty = { family: null, members: [], myRole: null, myRank: null, requested: false, requests: [], rejoinAt: wait, leaveDays: null, leaveHours: null, ranks, may: {}, quotas: {}, transfer: null, offer: offerView };
    if (!id) return empty;
    const family = await familyView(id);
    const myRole = mine && Number(mine.family_id) === id ? mine.role : null;
    const myRank = myRole ? mine.rank : null;
    const requested = !myRole && (await db.query('SELECT 1 FROM family_requests WHERE family_id = $1 AND user_id = $2', [id, me.id])).rowCount > 0;
    const may = myRank ? Object.fromEntries(Object.keys(r.perms).map((k) => [k, mayDo(myRank, k, r)])) : {};
    const counts = myRank ? Object.fromEntries((await db.query('SELECT rank, count(*)::int AS n FROM family_members WHERE family_id = $1 GROUP BY rank', [id])).rows.map((x) => [x.rank, x.n])) : {};
    const t = myRank === 'reis' ? (await db.query('SELECT t.id, t.to_user, t.expires_at, u.name FROM family_transfers t JOIN users u ON u.id = t.to_user WHERE t.family_id = $1 AND t.outcome IS NULL AND t.expires_at > now()', [id])).rows[0] : null;
    const s = live();
    return {
      family,
      // Who its members are: for its own members only (and the app's staff); someone outside it sees the family's card
      // (name, emblem, level, member count in `family`) and no list (owners, 17 Dec 2026), on older apps too.
      members: myRole || me.role === 'admin' || me.role === 'moderator' ? await membersOf(id) : [],
      myRole,
      myRank,
      requested,
      requests: myRank && may.members ? await requestsOf(id) : [],
      rejoinAt: wait,
      // A streamer's wait if they left this family now, for the question the app asks first; null: none.
      leaveDays: myRole && s.familyRejoinDays > 0 && (await isStreamer(db, me.id)) ? s.familyRejoinDays : null,
      // Everyone's short wait after leaving (hours; null: none).
      leaveHours: myRole && s.familyRejoinHours > 0 ? s.familyRejoinHours : null,
      ranks,
      may: { ...may, transfer: myRank === 'reis', disband: myRank === 'reis' },
      quotas: Object.fromEntries(ranks.map((x) => [x.id, { used: counts[x.id] ?? 0, max: x.quota }])),
      transfer: t ? { id: String(t.id), to: { id: t.to_user, name: t.name }, expiresAt: iso(t.expires_at) } : null,
      offer: offerView,
      // Faz 2: my family chat's unread lines (family-chat.mjs; loaded here, it imports this module).
      unread: myRank ? await (await import('./family-chat.mjs')).unreadOf(me.id, id) : 0,
    };
  },

  async 'POST /api/families'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const name = await publicText(b.name, 2, 24, 'Aile adı', me, 'family.name', 'name');
    // A newer app sends the profile with the founding; validated before anything moves.
    const fields = await profileFields({ ...b, name: undefined, joinMode: undefined }, me);
    let again = false;
    const res = await once(me.id, 'coin', b.ref, async (c) => {
      await c.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [me.id]);
      // The same request twice at once: the second waited for the first and finds its fee already taken.
      if ((await c.query("SELECT 1 FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [me.id, b.ref])).rowCount) return void (again = true);
      const mine = await myMembership(me.id, c);
      if (mine) {
        // A free founding (price 0) leaves no ledger row; its 'created' entry keeps the ref, so a retry of one that went
        // through gets its family back, not "Zaten bir ailedesin".
        const founded = await c.query("SELECT 1 FROM family_log WHERE family_id = $1 AND kind = 'created' AND actor = $2 AND detail->>'ref' = $3", [mine.family_id, me.id, b.ref]);
        if (founded.rowCount) return void (again = true);
        throw new HttpError(409, 'Zaten bir ailedesin');
      }
      await assertRejoin(c, me.id, null);
      for (const x of await foundConditions(c, me)) if (!x.ok && FOUND_REFUSED[x.id]) throw Object.assign(new HttpError(409, FOUND_REFUSED[x.id](x)), { extra: { code: 'family_condition', condition: x.id } });
      if ((await c.query('SELECT 1 FROM families WHERE lower(name) = lower($1) AND closed_at IS NULL', [name])).rowCount) throw new HttpError(409, 'Bu isimde bir aile var');
      await rankEmblemOk(c, me.id, fields, null);
      // After the ref check above, so a retry of a founding that went through gets its replay.
      const price = foundPrice(b.price);
      if (price > 0) await spendCoins(c, me.id, price, `Aile kurma: ${name}`, b.ref);
      const f = await c.query('INSERT INTO families (name, leader) VALUES ($1, $2) RETURNING id', [name, me.id]);
      const id = Number(f.rows[0].id);
      await writeProfile(c, id, fields);
      await addMember(c, id, me.id, 'reis', { actor: me.id, via: 'found' });
      // The ref: a free founding's only record of it (the retry check above). The members' history leaves it out.
      await logFamily(c, id, 'created', { actor: me.id, detail: { name, price, ref: b.ref } });
    });
    const mine = await myMembership(me.id);
    return { family: mine ? await familyView(Number(mine.family_id)) : null, user: res.user, replay: res.replay || again };
  },

  async 'POST /api/family/join'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = familyId(b.id);
    if (b.join === false) {
      await db.query('DELETE FROM family_requests WHERE family_id = $1 AND user_id = $2', [id, me.id]);
      return { requested: false };
    }
    limit(`family-join:${me.id}`, 10, 'Çok hızlı, biraz bekle');
    const note = b.note === undefined || b.note === null ? '' : await publicText(b.note, 0, 200, 'Başvuru notu', me, 'family.request', 'note');
    const out = await tx(async (c) => {
      const f = await lockFamily(c, id);
      if (await myMembership(me.id, c)) throw new HttpError(409, 'Zaten bir ailedesin');
      assertTakesMembers(f);
      if (f.join_mode === 'invite') throw new HttpError(409, 'Bu aile yalnızca davetle üye alıyor');
      await assertRejoin(c, me.id, id);
      await assertRoom(c, id);
      await assertConditions(c, me, f);
      if (f.join_mode === 'open') {
        await addMember(c, id, me.id);
        return { joined: true, name: f.name };
      }
      const pending = Number((await c.query('SELECT count(*) AS n FROM family_requests WHERE user_id = $1 AND family_id <> $2', [me.id, id])).rows[0].n);
      if (pending >= live().familyRequestsMax) throw new HttpError(409, `En fazla ${live().familyRequestsMax} aileye başvurabilirsin; önce birini geri çek`);
      const r = await c.query('INSERT INTO family_requests (family_id, user_id, note) VALUES ($1, $2, $3) ON CONFLICT (family_id, user_id) DO UPDATE SET note = EXCLUDED.note RETURNING (xmax::text = \'0\') AS fresh', [id, me.id, note]);
      return { requested: true, fresh: r.rows[0].fresh, name: f.name };
    });
    if (out.fresh) notify(await managers(id), { title: out.name, body: `${me.name} ailene katılmak istiyor`, data: { type: 'family_request', family: String(id) } });
    if (out.joined) notify(await managers(id), { title: out.name, body: `${me.name} aileye katıldı`, data: { type: 'family_joined', family: String(id) } });
    return out.joined ? { joined: true } : { requested: true };
  },

  async 'POST /api/family/request'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    const mine = await myMembership(me.id);
    if (!mine) throw new HttpError(403, 'Bir ailede değilsin');
    const id = Number(mine.family_id);
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      await memberIn(c, me.id, id, 'members');
      assertNotSuspended(f);
      const r = await c.query('DELETE FROM family_requests WHERE family_id = $1 AND user_id = $2', [id, who]);
      if (!r.rowCount) throw new HttpError(404, 'Bu başvuru artık yok');
      if (b.accept !== true) {
        await logFamily(c, id, 'request_declined', { actor: me.id, target: who, scope: 'manage' });
        return null;
      }
      if (await myMembership(who, c)) throw new HttpError(409, 'Bu kişi artık başka bir ailede');
      assertTakesMembers(f);
      await assertRejoin(c, who, id, false);
      await assertRoom(c, id);
      await addMember(c, id, who, 'uye', { actor: me.id, via: 'request' });
      return f.name;
    });
    if (name) notify([who], { title: name, body: 'Aile başvurun kabul edildi', data: { type: 'family_joined', family: String(id) } });
    return { members: await membersOf(id) };
  },

  /** Invites someone with no family to mine; they see it in Aileler and join with one tap. */
  async 'POST /api/family/invite'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    if (who === me.id) throw new HttpError(400, 'Kendini davet edemezsin');
    limit(`family-invite:${me.id}`, 30, 'Çok hızlı, biraz bekle');
    const mine = await myMembership(me.id);
    if (!mine) throw new HttpError(403, 'Bir ailede değilsin');
    const id = Number(mine.family_id);
    if (await blockedBetween(me.id, who)) throw new HttpError(403, 'Bu kişiyi davet edemezsin');
    const out = await tx(async (c) => {
      const f = await lockFamily(c, id);
      await memberIn(c, me.id, id, 'members');
      assertTakesMembers(f);
      if (!(await c.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [who])).rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
      if (await myMembership(who, c)) throw new HttpError(409, 'Bu kişi zaten bir ailede');
      await assertRejoin(c, who, id, false);
      await assertRoom(c, id);
      const r = await c.query(
        `INSERT INTO family_invites (family_id, user_id, invited_by) VALUES ($1, $2, $3)
         ON CONFLICT (family_id, user_id) DO UPDATE SET invited_by = EXCLUDED.invited_by RETURNING (xmax::text = '0') AS fresh`,
        [id, who, me.id],
      );
      return { name: f.name, fresh: r.rows[0].fresh };
    });
    if (out.fresh) notify([who], { title: out.name, body: `${me.name} seni ailesine davet etti`, data: { type: 'family_invite', family: String(id) } });
    return { invited: true };
  },

  /** My invites from open families, newest first. */
  async 'GET /api/family/invites'(req) {
    const me = await auth(req);
    const r = await db.query(
      `SELECT i.family_id, i.created_at, u.id AS by_id, u.name AS by_name, u.avatar_url AS by_avatar
         FROM family_invites i JOIN families f ON f.id = i.family_id AND f.closed_at IS NULL JOIN users u ON u.id = i.invited_by
        WHERE i.user_id = $1 ORDER BY i.created_at DESC LIMIT 20`,
      [me.id],
    );
    const invites = [];
    for (const x of r.rows) {
      const family = await familyView(Number(x.family_id)).catch(() => null);
      if (family) invites.push({ family, by: { id: x.by_id, name: x.by_name, avatarUrl: x.by_avatar ?? null }, at: x.created_at });
    }
    return { invites };
  },

  /** Answers an invite: accept joins (one family per person, within the family's size); decline drops it. */
  async 'POST /api/family/invite/answer'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const id = familyId(b.id);
    if (b.accept !== true) {
      await db.query('DELETE FROM family_invites WHERE family_id = $1 AND user_id = $2', [id, me.id]);
      return { joined: false };
    }
    limit(`family-join:${me.id}`, 10, 'Çok hızlı, biraz bekle');
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      const inv = await c.query('DELETE FROM family_invites WHERE family_id = $1 AND user_id = $2 RETURNING invited_by', [id, me.id]);
      if (!inv.rowCount) throw new HttpError(404, 'Bu davet artık yok');
      if (await myMembership(me.id, c)) throw new HttpError(409, 'Zaten bir ailedesin');
      assertTakesMembers(f);
      await assertRejoin(c, me.id, id);
      await assertRoom(c, id);
      await addMember(c, id, me.id, 'uye', { actor: inv.rows[0].invited_by, via: 'invite' });
      return f.name;
    });
    notify(await managers(id), { title: name, body: `${me.name} davetini kabul etti, aileye katıldı`, data: { type: 'family_joined', family: String(id) } });
    return { joined: true };
  },

  async 'POST /api/family/leave'(req) {
    const me = await auth(req);
    const s = live();
    const out = await tx(async (c) => {
      const m = await myMembership(me.id, c);
      if (!m) return { family: null };
      await lockFamily(c, m.family_id).catch(() => null);
      if (m.rank === 'reis' && Number((await c.query('SELECT count(*) AS n FROM family_members WHERE family_id = $1', [m.family_id])).rows[0].n) > 1)
        throw Object.assign(new HttpError(409, 'Aile Reisi aileden ayrılamaz: önce reisliği birine devret ya da aileyi dağıt'), { extra: { code: 'leader_must_hand_over' } });
      // Asked before they leave: leading the family may be what makes them a streamer.
      const streamer = s.familyRejoinDays > 0 && (await isStreamer(c, me.id));
      const family = await leaveFamily(c, me.id);
      // Gone already: a second leave (a double tap) waited on the family's lock while the first one went through.
      if (!family) return { family: null };
      if (!streamer && !(s.familyRejoinHours > 0)) return { family, until: null };
      await c.query(
        `INSERT INTO family_cooldowns (user_id, family_id, until, any_until)
         VALUES ($1, $2, CASE WHEN $3::int > 0 THEN now() + make_interval(days => $3::int) END, CASE WHEN $4::int > 0 THEN now() + make_interval(hours => $4::int) END)
         ON CONFLICT (user_id) DO UPDATE SET family_id = CASE WHEN EXCLUDED.until IS NOT NULL THEN EXCLUDED.family_id ELSE family_cooldowns.family_id END,
                                             until = COALESCE(EXCLUDED.until, family_cooldowns.until), any_until = EXCLUDED.any_until, created_at = now()`,
        [me.id, family, streamer ? s.familyRejoinDays : 0, s.familyRejoinHours],
      );
      return { family, until: await rejoinAt(c, me.id, null) };
    });
    if (!out.family) throw new HttpError(409, 'Bir ailede değilsin');
    return { left: true, rejoinAt: out.until };
  },

  async 'POST /api/family/kick'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    if (who === me.id) throw new HttpError(400, 'Kendini çıkaramazsın; aileden ayrılabilirsin');
    const reason = b.reason === undefined || b.reason === null ? '' : await publicText(b.reason, 0, 200, 'Gerekçe', me, 'family.kick', 'reason');
    const mine = await myMembership(me.id);
    if (!mine) throw new HttpError(403, 'Bir ailede değilsin');
    const id = Number(mine.family_id);
    const name = await tx(async (c) => {
      const f = await lockFamily(c, id);
      assertNotSuspended(f);
      const my = await memberIn(c, me.id, id, 'kick');
      const them = (await c.query('SELECT rank FROM family_members WHERE user_id = $1 AND family_id = $2', [who, id])).rows[0];
      if (!them) throw new HttpError(404, 'Bu kişi bu ailede değil');
      if (rankStep(them.rank) <= my.step) throw new HttpError(403, 'Bu kişiyi çıkaramazsın: rütbesi seninkinden aşağıda değil');
      await endOffersOf(c, id, who);
      await c.query('DELETE FROM family_members WHERE user_id = $1', [who]);
      // Members see that they were put out; why is the managers' (moderation stays out of the social history).
      await logFamily(c, id, 'removed', { actor: me.id, target: who });
      await logFamily(c, id, 'kicked', { actor: me.id, target: who, detail: { reason, rank: them.rank }, scope: 'manage' });
      await unlinkRoomsOf(c, id, who, me.id);
      return f.name;
    });
    notify([who], { title: name, body: reason ? `Aileden çıkarıldın. Gerekçe: ${reason}` : 'Aileden çıkarıldın', data: { type: 'family_removed', family: String(id) } });
    return { members: await membersOf(id) };
  },

  /**
   * Older apps' rank change: helper and member are Reis Yardımcısı and Aile Üyesi. owner (their "Liderliği devret")
   * becomes an offer the other person must accept: answered 409 with that, so the older app says what happened.
   */
  async 'POST /api/family/role'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const who = userId(b.userId);
    if (!ROLES.includes(b.role)) throw new HttpError(400, 'Geçersiz rol');
    if (who === me.id) throw new HttpError(400, 'Kendi rolünü değiştiremezsin');
    const mine = await myMembership(me.id);
    if (!mine) throw new HttpError(403, 'Bir ailede değilsin');
    const id = Number(mine.family_id);
    if (b.role === 'owner') {
      const { offerTransfer } = await import('./family-manage.mjs');
      const t = await offerTransfer(me, id, who);
      throw Object.assign(new HttpError(409, `Devir teklifi gönderildi: ${t.name} kabul edince aile ona geçer. Kabul etmesi için uygulamasını güncellemesi gerekebilir.`), { extra: { code: 'transfer_offered' } });
    }
    const changed = await tx(async (c) => {
      const f = await lockFamily(c, id);
      assertNotSuspended(f);
      return setRank(c, me, id, who, rankOfRole(b.role));
    });
    if (changed) notify([who], { title: 'Aile', body: b.role === 'helper' ? 'Reis Yardımcısı oldun' : 'Aile rütben değişti', data: { type: 'family_rank', family: String(id) } });
    return { members: await membersOf(id) };
  },

  async 'POST /api/family/settings'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    const mine = await myMembership(me.id);
    if (!mine) throw new HttpError(403, 'Bir ailede değilsin');
    const id = Number(mine.family_id);
    const announcement = b.announcement === undefined ? undefined : await publicText(b.announcement, 0, 200, 'Duyuru', me, 'family.announcement', 'announcement');
    const fields = await profileFields(b, me);
    let theme;
    if (b.theme !== undefined) {
      const t = rules().themes.find((x) => x.id === b.theme);
      if (!t) throw new HttpError(400, 'Geçersiz tema');
      const level = (await familyView(id)).level;
      if (level < t.minLevel) throw new HttpError(403, `Bu tema Lv.${t.minLevel} ailede açılır`);
      theme = t.id;
    }
    const profile = Object.keys(fields).length > 0 || theme !== undefined;
    await tx(async (c) => {
      const f = await lockFamily(c, id);
      assertNotSuspended(f);
      if (announcement !== undefined) await memberIn(c, me.id, id, 'announce');
      if (profile) await memberIn(c, me.id, id, 'profile');
      await rankEmblemOk(c, me.id, fields, f.emblem);
      if (fields.name !== undefined && fields.name.toLocaleLowerCase('tr-TR') !== f.name.toLocaleLowerCase('tr-TR') && (await c.query('SELECT 1 FROM families WHERE lower(name) = lower($1) AND closed_at IS NULL AND id <> $2', [fields.name, id])).rowCount)
        throw new HttpError(409, 'Bu isimde bir aile var');
      if (announcement !== undefined) await c.query('UPDATE families SET announcement = $2 WHERE id = $1', [id, announcement]);
      await writeProfile(c, id, fields);
      if (theme !== undefined) await c.query('UPDATE families SET theme = $2 WHERE id = $1', [id, theme]);
      if (profile) await logFamily(c, id, 'profile', { actor: me.id, detail: { fields: [...Object.keys(fields), ...(theme !== undefined ? ['theme'] : [])] }, scope: 'manage' });
    });
    return { family: await familyView(id) };
  },
};

