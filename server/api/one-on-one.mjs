// 1v1 ("birebir yayıncılık"): paid messages, voice and video calls, the heart level between two people, and
// Eşleşme (random voice or video matches).
//
//   GET  /api/one-on-one?with=          → { pair }   what a message or a call to them costs me now, the heart level
//   POST /api/calls         { to, mode, ref, price? } → { call }   rings them (mode voice | video)
//   GET  /api/calls/current               → { call }   my open call (ringing or live), or null
//   POST /api/calls/beat    { id }        → { call }   "still here", every few seconds from both phones
//   POST /api/calls/answer  { id }        → { call, token }
//   POST /api/calls/join    { id }        → { token }  a live call's LiveKit token (after a reconnect)
//   POST /api/calls/end     { id }        → { call }   hang up, decline or cancel
//   GET  /api/calls/ready?call=           → { state }  may I tell the streamer whose call was cut for my coins (readyOf)
//   POST /api/calls/ready   { id }        → { sent, replay }   "Şimdi müsaitim, arayabilirsin" to her, free, once a call
//   POST /api/match/join    { mode }      → { state, call, rights }   (state: waiting | matched)
//   POST /api/match/state   { ring? }     → { state, call, rights, nobody?, quiet? }   (state: idle | waiting | matched)
//   POST /api/match/accept  { ring, price? } → { call, rights }   I join the one whose card I see (match-rings.mjs)
//   POST /api/match/leave                 → { state, call, rights }
//
// Who pays: between a streamer (streamer-rule.mjs; never a man here, earnerSql) and anyone else, the other one pays and the streamer
// earns the same number of diamonds. Messages are free when the two follow each other, calls open at a heart
// level (heart_voice_level, heart_video_level); the level protects the streamer, so an approved one calls a man at any
// level (owners, 27 Dec 2026), and he still pays. Between two streamers, or two people who aren't: messages are free
// and calls need a mutual follow; nobody earns from such a call, and its caller has call_free free calls in 24
// hours, each at most call_free_seconds long and one right however long it lasts (a call declined or never
// answered gives its right back). Past them the caller pays its minutes (call_plain_*_price). In a match of two
// people who aren't streamers the man pays and nobody earns. Non-streamers get match_free free matches in 24
// hours, each at most match_free_seconds long, for the matches they ask for themselves: a man who joins a streamer from her
// card (she asked) pays from the first minute and keeps his free ones (owners, 31 Dec 2026).
// Prices are live settings (live-registry.mjs, "Birebir ve eşleşme"); a call keeps the price it started with. A newer
// app sends what a minute costs the caller as its screen showed it (`price`, 0 when they don't pay, Dec 2026): another
// price when they'd pay is a 409 price_changed and nothing rings; an older app sends none.
// Whoever is called decides who may call them (Ayarlar › "Beni kimler arayabilir?", privacy.mjs callRefusals);
// Eşleşme isn't a call to anyone, so it doesn't ask.
//
// A minute is paid when it starts, the next at 60 s, and so on; the first (owners, 25 Nov 2026) only once the call
// passes call_earn_after_seconds (30), when the earner gets it. A call that ends after call_charge_after_seconds (10)
// but before that costs its payer the whole first minute and earns nobody anything (the coins stay with the system,
// no agency commission); one that ends sooner costs nothing. A payer who can't pay the next minute is cut off. Both phones say they are still there (beat); a call nobody hears from in
// 30 s ends, and so does a free match at its time. A call's voice and video go through LiveKit room call-<id>,
// which is deleted when the call ends, so nobody stays in it unpaid.
import crypto from 'node:crypto';

import { recordIncome } from './agency-lib.mjs';
import { HttpError, PLAN_PER_CALL, REF, auth, blockedBetween, db, env, limit, readJson, tx, userId } from './core.mjs';
import { line, lineMessage } from './live-line.mjs';
import { live } from './live-settings.mjs';
import { deleteVoiceRoom, liveKitJwt } from './live.mjs';
import { QUEUE_S, RING_S as MATCH_RING_S, cardJoined, endRings, inCallSql, matchPrice, mayPairSql, ringById, ringsFor, startRing, sweepRings } from './match-rings.mjs';
import { callRefusals, dmRefusal, privacyOf } from './privacy.mjs';
import { notify } from './push.mjs';
import { callXp } from './relationship-xp.mjs';
import { assertMay } from './sanctions.mjs';
import { giftDiamonds, paidCoins, spendCoins } from './wallet.mjs';
import { assertUnderLimit, limitRefusal } from './spend-limit.mjs';
import { approvedStreamerSql, assertWoman, streamerSql } from './streamer-rule.mjs';
import { womanOk } from './woman-rule.mjs';

/**
 * Who earns in 1v1 (calls, matches, paid messages): a streamer who isn't a man. A man pays whatever he is (owners,
 * 6 Dec 2026): an agency owner or a big family's owner is a streamer for taking money out (streamer-rule.mjs), but
 * in a call, a match or a message he pays as any man does, and never earns from one.
 */
export const earnerSql = (x) => `(${streamerSql(x)} AND NOT EXISTS (SELECT 1 FROM users m WHERE m.id = ${x} AND m.gender = 'Erkek'))`;

/** Heart points (heartPoints: what the two spent on each other and their messages, cooling when quiet) for each level. */
export const HEART_LEVELS = [0, 300, 1500, 5000, 15_000, 40_000, 100_000, 250_000, 500_000, 1_000_000, 2_000_000];
export const heartLevel = (points) => HEART_LEVELS.findLastIndex((p) => points >= p);
/** A photo in a chat between a man and a woman, or with a streamer, opens at this heart level (messages.mjs). */
export const PHOTO_HEART_LEVEL = 3;
const MODES = ['voice', 'video'];
const MODE_TEXT = { voice: 'Sesli', video: 'Görüntülü' };
/** A call nobody answers stops ringing; a call nobody hears from ends. Seconds. */
const RING_S = 40;
const LOST_S = 30;
const TOKEN_TTL = 600;

const insufficient = () => Object.assign(new HttpError(409, 'Yetersiz jeton'), { extra: { code: 'insufficient' } });

/**
 * How much a heart point earned at `at` still counts (SQL, numeric): in full for the grace's days, then halving
 * every half's days, so a pair that keeps in touch keeps its heart and one that goes quiet slowly loses it. `grace`
 * and `half` are the query's parameters (Canlı ayarlar heart_grace_days, heart_half_days).
 */
export const heartWarmth = (at, grace, half) =>
  `CASE WHEN ${at} > now() - make_interval(days => ${grace}::int) THEN 1
        ELSE power(0.5, extract(epoch FROM now() - make_interval(days => ${grace}::int) - ${at}) / (${half}::numeric * 86400)) END`;
/** A year back is enough: older points weigh next to nothing. */
export const HEART_WINDOW = "interval '365 days'";
/** A day of chat (chat_days, Turkey's days) counts from its noon. */
export const CHAT_DAY_AT = "(day + time '12:00') AT TIME ZONE 'Europe/Istanbul'";
/** A day's messages in points (`each` per message; `cap` a day at most, 0: no cap): the query's parameters. */
export const chatDayPoints = (each, cap) => `CASE WHEN ${cap}::numeric = 0 THEN n * ${each}::numeric ELSE least(n * ${each}::numeric, ${cap}::numeric) END`;

/**
 * Heart points between two people, both ways: the coins they spent on each other (gifts, paid messages, paid
 * minutes) and their messages (chat_days, a voice message as a typed one: heart_msg_points each, at most heart_msg_daily a day, 0: no cap), each as
 * much as it still counts (heartWarmth). A 5,000-coin gift is level 3 at once; chatting every day keeps a heart warm.
 */
export async function heartPoints(c, a, b) {
  const s = live();
  const r = await c.query(
    `${PLAN_PER_CALL} WITH ev AS (
       SELECT created_at AS at, total::numeric AS pts FROM gift_events
        WHERE ((sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1)) AND created_at > now() - ${HEART_WINDOW}
       UNION ALL
       SELECT created_at, coins::numeric FROM paid_events
        WHERE ((payer = $1 AND earner = $2) OR (payer = $2 AND earner = $1)) AND created_at > now() - ${HEART_WINDOW}
       UNION ALL
       SELECT ${CHAT_DAY_AT}, ${chatDayPoints('$3', '$4')} FROM chat_days
        WHERE lo = LEAST($1::uuid, $2::uuid) AND hi = GREATEST($1::uuid, $2::uuid) AND day > (now() - ${HEART_WINDOW})::date
     )
     SELECT coalesce(sum(pts * ${heartWarmth('at', '$5', '$6')}), 0) AS points FROM ev`,
    [a, b, s.heartMsg, s.heartMsgDaily, s.heartGrace, s.heartHalf],
  );
  return Math.floor(Number(r.rows[0].points));
}

/**
 * My free calls (calls nobody earns from) left in the last 24 hours, and when the first used one comes back. A
 * call counts while it rings and once it was answered: a declined, cancelled or missed one gives its right back.
 */
export async function callRightsOf(c, me) {
  const s = live();
  const r = await c.query(
    `SELECT count(*)::int AS n, min(created_at) AS oldest FROM calls
      WHERE caller = $1 AND kind = 'call' AND free AND created_at > now() - interval '24 hours' AND (started_at IS NOT NULL OR status = 'ringing')`,
    [me],
  );
  const used = r.rows[0].n;
  return {
    total: s.callFree,
    left: Math.max(0, s.callFree - used),
    seconds: s.callSeconds,
    nextAt: used >= s.callFree && r.rows[0].oldest ? new Date(Date.parse(r.rows[0].oldest) + 24 * 3600_000).toISOString() : null,
  };
}

/** Whether `to` wants a notification on their phone for a message from `from` (Mesajlar's preferences, privacy.mjs). */
export async function wantsMessagePush(c, to, from) {
  const p = await privacyOf(c, to);
  if (!p.messagePush) return false;
  if (!p.pushCloseOnly) return true;
  const both = await c.query('SELECT count(*)::int AS n FROM follows WHERE (follower = $1 AND followee = $2) OR (follower = $2 AND followee = $1)', [to, from]);
  return both.rows[0].n === 2 || heartLevel(await heartPoints(c, to, from)) >= 1;
}

/** The two people as 1v1 sees them: who pays, the message price, the heart level, which calls are open. */
export async function pairOf(c, me, other) {
  const s = live();
  const x = (
    await c.query(
      `SELECT ${earnerSql('$1')} AS me_s, ${earnerSql('$2')} AS other_s,
              (${approvedStreamerSql('$1')} AND EXISTS (SELECT 1 FROM users WHERE id = $2 AND gender = 'Erkek')) AS any_heat,
              EXISTS (SELECT 1 FROM follows WHERE follower = $1 AND followee = $2) AS i_follow,
              EXISTS (SELECT 1 FROM follows WHERE follower = $2 AND followee = $1) AS they_follow,
              EXISTS (SELECT 1 FROM users WHERE id = $1 AND role IN ('admin', 'moderator')) AS me_staff,
              EXISTS (SELECT 1 FROM users WHERE id = $1 AND role = 'admin') AS me_admin,
              EXISTS (SELECT 1 FROM users WHERE id = $1 AND role = 'coins_bank') AS me_bank,
              EXISTS (SELECT 1 FROM users WHERE id = $1 AND message_right_at IS NOT NULL) AS me_right,
              (SELECT gender FROM users WHERE id = $1) IS NOT DISTINCT FROM (SELECT gender FROM users WHERE id = $2) AS same_gender`,
      [me, other],
    )
  ).rows[0];
  const mutual = x.i_follow && x.they_follow;
  const paid = x.me_s !== x.other_s;
  const payer = paid ? (x.me_s ? other : me) : null;
  const points = await heartPoints(c, me, other);
  const level = heartLevel(points);
  // Whether a mutual follow is enough for a photo: not between a man and a woman (owners, 30 Dec 2026: without some
  // trust a bad photo may be sent), nor with someone whose gender only one side has given.
  const followOpens = x.same_gender;
  // An admin and a Coins Bank account send one to anyone (owners, 30 Dec and 11 Dec 2026: the price list is a picture).
  // So does an approved streamer writing to a man (owners, 2 Jan 2027): the level guards her from his photos, not him
  // from hers, and without it her menu showed the paid photo alone. His to her keeps the level.
  const anyHeat = paid && x.me_s && x.any_heat;
  const anyPhoto = x.me_admin || x.me_bank || anyHeat;
  const byHeart = paid || !followOpens;
  // A call nobody earns from: free while I have rights, then I pay its minutes (iPay: I'd pay for this call).
  const rights = paid ? null : await callRightsOf(c, me);
  // The heart level each call opens at. It protects the streamer from the ones who call her: none when an approved
  // streamer calls a man (owners, 27 Dec 2026). He keeps his own choices (callRefusals below).
  const needs = { voice: anyHeat ? 0 : s.heartVoice, video: anyHeat ? 0 : s.heartVideo };
  const call = (mode) => {
    const need = needs[mode];
    if (!paid) {
      const price = rights.left > 0 ? 0 : mode === 'voice' ? s.callPlainVoice : s.callPlainVideo;
      return { open: mutual, price, iPay: price > 0, free: rights, why: mutual ? null : 'Arama için karşılıklı takip gerekli' };
    }
    return { open: level >= need, price: mode === 'voice' ? s.callVoice : s.callVideo, iPay: payer === me, free: null, why: level >= need ? null : `${MODE_TEXT[mode]} arama sıcaklık seviyesi ${need} olunca açılır` };
  };
  // "Beni kimler arayabilir?" and Mesajlar's preferences (privacy.mjs): their choice closes a call, with their reason.
  const refused = await callRefusals(c, me, other);
  const closed = (mode, gate) => (refused[mode] ? { ...gate, open: false, why: refused[mode] } : gate);
  return {
    streamer: x.other_s,
    meStreamer: x.me_s,
    mutual,
    payer,
    earner: paid ? (x.me_s ? me : other) : null,
    iPay: payer === me,
    // Staff (admin, moderator) write to anyone free (owners, 11 Dec 2026): nobody pays, the streamer earns nothing.
    // A Coins Bank account writes free too (owners, 11 Dec 2026): its loaded coins are for selling, not for messages.
    // So does an account with Mesaj izni (dm-right.mjs; owners, 24 Dec 2026).
    dmPrice: payer === me && !mutual && !x.me_staff && !x.me_bank && !x.me_right ? s.dmPrice : 0,
    heart: { points, level, next: HEART_LEVELS[level + 1] ?? null, floor: HEART_LEVELS[level], voiceAt: needs.voice, videoAt: needs.video, photoAt: anyPhoto || (mutual && followOpens) ? 0 : PHOTO_HEART_LEVEL },
    calls: { voice: closed('voice', call('voice')), video: closed('video', call('video')) },
    // Sesli mesaj (messages.mjs): whether the chat offers the microphone and a voice message's longest length. It is a
    // message like a typed one (its price is dmPrice), so nothing else gates it here.
    voice: { open: !!s.dmVoiceOn, seconds: s.dmVoiceSeconds },
    // Ücretli fotoğraf (messages.mjs): its price when I, a streamer, may send one to this person (they pay me); else 0.
    paidPhoto: paid && x.me_s ? s.dmPhotoPrice : 0,
    // A photo in the chat: between two women or two men who follow each other; between a man and a woman, and with a
    // streamer, from the heart level (photoAt above: 0 once the follow did, so the bar promises nothing).
    photo:
      anyPhoto || (mutual && followOpens) || (byHeart && level >= PHOTO_HEART_LEVEL)
        ? { open: true, why: null }
        : {
            open: false,
            why: !followOpens
              ? `Mesajda fotoğraf sıcaklık seviyesi ${PHOTO_HEART_LEVEL} olunca açılır`
              : paid
              ? `Fotoğraf karşılıklı takiple ya da sıcaklık seviyesi ${PHOTO_HEART_LEVEL} olunca açılır`
              : 'Fotoğraf göndermek için karşılıklı takip gerekli',
          },
  };
}

/**
 * One paid 1v1 item inside a transaction (both accounts locked): the payer's coins, the earner's diamonds (none
 * when nobody earns), the paid_events row and the agency income. A short balance is a 409 and changes nothing.
 */
export async function payOneOnOne(c, { kind, payer, earner, coins, ref, label, income, messageId = null, callId = null }) {
  const parts = await spendCoins(c, payer, coins, label, ref, earner, { detail: { oneOnOne: kind, ...(callId && { call: callId }), ...(messageId && { message: messageId }) } });
  if (earner) await giftDiamonds(c, { sender: payer, recipient: earner, parts, total: coins, ref, income, reason: label });
  await c.query('INSERT INTO paid_events (kind, payer, earner, coins, message_id, call_id, ref) VALUES ($1,$2,$3,$4,$5,$6,$7)', [kind, payer, earner, coins, messageId, callId, ref]);
  // Never fails the payment: runs in a savepoint (agency-lib.mjs).
  if (earner) await recordIncome(c, earner, kind === 'message' ? 'message' : 'call', income, coins);
}

// --- Calls ---------------------------------------------------------------------------------------------------
const CALL_SELECT = `SELECT k.*, extract(epoch FROM now() - k.started_at) AS elapsed, now() AS now,
       a.name AS caller_name, a.avatar_url AS caller_avatar, b.name AS callee_name, b.avatar_url AS callee_avatar
  FROM calls k JOIN users a ON a.id = k.caller JOIN users b ON b.id = k.callee`;
const callById = async (c, id, lock = false) => (await c.query(`${CALL_SELECT} WHERE k.id = $1${lock ? ' FOR UPDATE OF k' : ''}`, [id])).rows[0] ?? null;
const openCallOf = async (c, uid) => (await c.query(`${CALL_SELECT} WHERE (k.caller = $1 OR k.callee = $1) AND k.status IN ('ringing', 'live') ORDER BY k.id DESC LIMIT 1`, [uid])).rows[0] ?? null;
const lockUsers = (c, ids) => c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[...new Set(ids)]]);
export const callRoom = (id) => `call-${id}`;

/**
 * The gifts the two sent each other since the call went live (to its end), for the call's screen: the coins each of
 * them received, and the last gift. Read on the beat and with the open call (not on the locked paths).
 */
async function withGifts(c, k) {
  if (!k?.started_at) return k;
  const r = await c.query(
    `${PLAN_PER_CALL} SELECT coalesce(sum(total) FILTER (WHERE recipient = $1), 0)::bigint AS to_caller,
            coalesce(sum(total) FILTER (WHERE recipient = $2), 0)::bigint AS to_callee,
            (array_agg(json_build_object('id', id, 'sender', sender, 'giftId', gift_id, 'count', count, 'total', total) ORDER BY id DESC))[1] AS last
       FROM gift_events
      WHERE created_at >= $3 AND ($4::timestamptz IS NULL OR created_at <= $4)
        AND ((sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1))`,
    [k.caller, k.callee, k.started_at, k.ended_at],
  );
  return { ...k, gifts: r.rows[0] };
}

/** A call as one of its two people sees it. */
function view(k, me) {
  const mine = k.caller === me;
  const g = k.gifts;
  return {
    id: Number(k.id),
    kind: k.kind,
    mode: k.mode,
    status: k.status,
    endReason: k.end_reason,
    incoming: !mine && k.kind === 'call',
    other: mine ? { id: k.callee, name: k.callee_name, avatarUrl: k.callee_avatar ?? null } : { id: k.caller, name: k.caller_name, avatarUrl: k.caller_avatar ?? null },
    iPay: k.payer === me,
    iEarn: k.earner === me,
    price: k.price,
    free: k.free,
    maxSeconds: k.max_seconds,
    createdAt: k.created_at,
    startedAt: k.started_at,
    endedAt: k.ended_at,
    minutes: k.minutes,
    coins: Number(k.coins),
    serverNow: k.now,
    // Gifts during the call (withGifts): what I received and sent, and the last one (an older app ignores it).
    ...(g
      ? {
          gifts: {
            received: Number(mine ? g.to_caller : g.to_callee),
            sent: Number(mine ? g.to_callee : g.to_caller),
            last: g.last ? { id: Number(g.last.id), fromMe: g.last.sender === me, giftId: g.last.giftId, count: Number(g.last.count), total: Number(g.last.total) } : null,
          },
        }
      : {}),
  };
}

/** A LiveKit token for the call's room, with the camera only in a video call. */
const tokenFor = (k, u) =>
  liveKitJwt(
    { sub: u.id, name: u.name, video: { room: callRoom(k.id), roomJoin: true, canPublish: true, canPublishSources: k.mode === 'video' ? ['microphone', 'camera'] : ['microphone'], canSubscribe: true, canPublishData: false } },
    TOKEN_TTL,
  );

const minuteLabel = (k, n) => `${MODE_TEXT[k.mode]} ${k.kind === 'match' ? 'eşleşme' : 'arama'} · ${n}. dakika`;

/**
 * Charges minute n of a live call (both accounts locked). Its ref has a ':', which no request's ref may (core.mjs
 * REF), so the payer can't take it first with some other spending and make the minute fail (it was `call-{id}-{n}`).
 */
async function chargeMinute(c, k, n) {
  const ref = `call:${k.id}:${n}`;
  await payOneOnOne(c, { kind: k.kind === 'match' ? `match_${k.mode}` : `${k.mode}_call`, payer: k.payer, earner: k.earner, coins: k.price, ref, label: minuteLabel(k, n), income: `call:${k.id}:${n}`, callId: Number(k.id) });
  await c.query('UPDATE calls SET minutes = $2, coins = coins + $3 WHERE id = $1', [k.id, n, k.price]);
}

/**
 * Why a minute the payer couldn't pay ends the call: 'coins' (too few, or only reward coins) or 'limit' (their
 * daily spending limit, spend-limit.mjs); null for any other error. A refusal moved nothing, so the call ends in
 * the same transaction.
 */
const cutBy = (e) => (e.extra?.code === 'insufficient' || e.extra?.code === 'reward_coins_only' ? 'coins' : e.extra?.code === 'daily_limit' ? 'limit' : null);

/**
 * Ends a call (call lock held; both accounts too when it was live). A ringing call is declined (by the callee),
 * cancelled (by the caller) or missed. A paid live call whose first minute isn't paid yet pays it now when it lasted
 * long enough (firstMinute): with the earner's diamonds from the earning second, else to nobody. The time it lasted
 * is to the end, or (`toQuiet`: phones gone quiet, a match left before its phone heard of it) to the first of them to
 * go quiet. A payer who can't pay it any more pays nothing (the call was let ring only with the first minute in hand).
 */
async function endCall(c, k, reason, by = null, toQuiet = reason === 'lost') {
  if (k.status === 'live' && k.payer && k.price > 0 && Number(k.minutes) === 0 && k.started_at) {
    const quiet = Math.min(Date.parse(k.caller_seen), Date.parse(k.callee_seen));
    const lasted = toQuiet ? Math.max(0, (quiet - Date.parse(k.started_at)) / 1000) : Number(k.elapsed);
    const { chargeAfter, earnAfter } = firstMinute();
    if (lasted > chargeAfter) {
      try {
        await chargeMinute(c, lasted >= earnAfter ? k : { ...k, earner: null }, 1);
      } catch (e) {
        if (!cutBy(e)) throw e;
      }
    }
  }
  const status = k.status !== 'ringing' ? 'ended' : by === k.callee ? 'declined' : by === k.caller ? 'cancelled' : 'missed';
  await c.query('UPDATE calls SET status = $2, end_reason = $3, ended_by = $4, ended_at = now() WHERE id = $1', [k.id, status, reason, by]);
  // Partners' talk time makes İlişki points (relationship-xp.mjs; to the first phone gone quiet when it went quiet).
  if (k.status === 'live' && k.started_at) {
    const quiet = Math.min(Date.parse(k.caller_seen), Date.parse(k.callee_seen));
    const lasted = toQuiet && Number.isFinite(quiet) ? Math.max(0, (quiet - Date.parse(k.started_at)) / 1000) : Number(k.elapsed);
    await callXp(c, k, lasted);
  }
}

/** The first minute's two seconds (live settings); earning never starts before the charge does. */
const firstMinute = () => {
  const s = live();
  return { chargeAfter: s.callChargeAfter, earnAfter: Math.max(s.callChargeAfter, s.callEarnAfter) };
};
/** How many minutes a live call has owed after `elapsed` seconds: none before the earning second, then one a minute. */
export const minutesDue = (elapsed, earnAfter) => (elapsed < earnAfter ? 0 : Math.floor(elapsed / 60) + 1);

/** What a live call owes or whether it is over now: minutes due, a free match's end, phones gone quiet. */
const dueOf = (k) => {
  if (k.status !== 'live') return null;
  const elapsed = Number(k.elapsed);
  const quiet = (Date.parse(k.now) - Math.min(Date.parse(k.caller_seen), Date.parse(k.callee_seen))) / 1000;
  if (k.free && k.max_seconds && elapsed >= k.max_seconds) return 'time';
  if (quiet > LOST_S) return 'lost';
  if (k.payer && k.price > 0 && k.minutes < minutesDue(elapsed, firstMinute().earnAfter)) return 'minute';
  return null;
};

/**
 * Brings a live call up to date: charges due minutes or ends it. Returns the call after. One minute a transaction
 * (several are due after a stall or a restart): a payer's coin lot written twice in one transaction makes Postgres
 * check the lot's keys again (coin_lots.source_lot, source_user), which waits for the Jeton Noktası it came from, and
 * a sale of that bank at the same moment waits for the lot: a deadlock.
 */
async function settle(id) {
  for (;;) {
    let ended = false;
    let charged = false;
    const k = await tx(async (c) => {
      const peek = await callById(c, id);
      if (!peek || !dueOf(peek)) return peek;
      await lockUsers(c, [peek.caller, peek.callee]);
      const k = await callById(c, id, true);
      const due = dueOf(k);
      if (due === 'time' || due === 'lost') {
        await endCall(c, k, due);
        ended = true;
      } else if (due === 'minute') {
        try {
          await chargeMinute(c, k, Number(k.minutes) + 1);
          charged = true;
        } catch (e) {
          const why = cutBy(e);
          if (!why) throw e;
          await endCall(c, k, why);
          ended = true;
        }
      }
      return callById(c, id);
    });
    if (ended) {
      closeRoom(id);
      line([k.caller, k.callee], 'call', { call: Number(id) });
    }
    if (!charged) return k;
  }
}

const closeRoom = (id) => void deleteVoiceRoom(callRoom(id)).catch((e) => console.error('call room delete', id, String(e).slice(0, 200)));

/** The caller's or callee's call, or a 404. */
async function ownCall(c, id, me) {
  const k = Number.isSafeInteger(id) && id > 0 ? await callById(c, id) : null;
  if (!k || (k.caller !== me && k.callee !== me)) throw new HttpError(404, 'Arama bulunamadı');
  return k;
}

// --- "Jetonun hazır" (owners, 31 Dec 2026) ----------------------------------------------------------------------
/** How long after the cut he may still tell her. Hours: a purchase can be credited late, or the app was closed. */
const READY_HOURS = 24;
/** The line and the push she gets; the emoji says which kind of call it was (the app's "Ara" on the line). */
const READY_TEXT = { voice: '📞 Şimdi müsaitim, arayabilirsin', video: '📹 Şimdi müsaitim, arayabilirsin' };
const readyRef = (id) => `ready:${id}`;

/**
 * Whether `me` may tell the streamer who called him that he has coins now, about call `id`:
 *   ready  she called him, he pays, the call ended for his coins in the last day, and she could call him now and he
 *          could pay its first minute
 *   short  the same, but he can't pay that minute yet (`why`: the refusal)
 *   sent   he told her about this call already
 *   over   any other call, or they talked since, or one of them no longer takes the other's calls or messages
 * A call he made himself has no such notice (he can call again), nor has a match.
 */
async function readyOf(c, me, id) {
  const k = Number.isSafeInteger(id) && id > 0 ? await callById(c, id) : null;
  const cut = k?.kind === 'call' && k.callee === me && k.payer === me && k.earner === k.caller && k.status === 'ended' && k.end_reason === 'coins';
  if (!cut) return { state: 'over' };
  if ((await c.query('SELECT 1 FROM messages WHERE sender = $1 AND ref = $2', [me, readyRef(id)])).rowCount) return { state: 'sent', k };
  if (Date.parse(k.now) - Date.parse(k.ended_at) > READY_HOURS * 3600_000) return { state: 'over' };
  // Answered since (they talked, or a newer call was cut: that one has its own notice), whoever called.
  const since = await c.query(
    `SELECT 1 FROM calls WHERE id > $3 AND kind = 'call' AND started_at IS NOT NULL AND created_at >= $4
        AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) LIMIT 1`,
    [k.caller, me, k.id, k.created_at],
  );
  if (since.rowCount) return { state: 'over' };
  // Blocks, a deleted account and her "Bana kimler mesaj gönderebilir?"; then whether her call would ring him now.
  if (await dmRefusal(c, me, k.caller)) return { state: 'over' };
  const pair = await pairOf(c, k.caller, me);
  const gate = pair.calls[k.mode];
  if (!gate.open || pair.payer !== me || !(gate.price > 0)) return { state: 'over' };
  const why = (await paidCoins(c, me)) < gate.price ? insufficient() : await limitRefusal(c, me, gate.price);
  return why ? { state: 'short', why } : { state: 'ready', k };
}

// --- Matches -------------------------------------------------------------------------------------------------
/** Free matches left in the last 24 hours, and when the oldest of them frees up again. */
async function rightsOf(c, me) {
  const s = live();
  const r = await c.query("SELECT count(*)::int AS n, min(created_at) AS oldest FROM calls WHERE kind = 'match' AND free AND payer = $1 AND created_at > now() - interval '24 hours'", [me.id]);
  const used = r.rows[0].n;
  const streamer = (await c.query(`SELECT ${earnerSql('$1')} AS yes`, [me.id])).rows[0].yes;
  return {
    // Whether Hemen Tanış is open to me at all (POST /api/match/join refuses the others whatever they have).
    can: !!me.gender && (me.gender !== 'Kadın' || womanOk(me)),
    streamer,
    free: s.matchFree,
    freeLeft: Math.max(0, s.matchFree - used),
    nextFreeAt: used >= s.matchFree && r.rows[0].oldest ? new Date(Date.parse(r.rows[0].oldest) + 24 * 3600_000).toISOString() : null,
    seconds: s.matchSeconds,
    price: { voice: s.matchVoice, video: s.matchVideo },
  };
}

/** Who pays in a match of a and b ({ id, gender, streamer }): the non-streamer with a streamer, else the man. */
function matchRoles(a, b) {
  if (a.streamer !== b.streamer) return a.streamer ? { payer: b.id, earner: a.id } : { payer: a.id, earner: b.id };
  if (a.streamer) return { payer: null, earner: null };
  return { payer: a.gender === 'Erkek' ? a.id : b.gender === 'Erkek' ? b.id : null, earner: null };
}

/**
 * Where I am in Hemen Tanış. `ring` (a newer app): a man nobody joined in the ring's 40 seconds leaves the queue here and
 * hears `nobody`, once; an older app doesn't ask, and he waits on as before.
 */
async function matchState(c, me, ring = false) {
  const k = await openCallOf(c, me.id);
  const rights = await rightsOf(c, me);
  if (k?.kind === 'match') return { state: 'matched', call: view(k, me.id), rights };
  const q = await c.query('UPDATE match_queue SET seen_at = now() WHERE user_id = $1 RETURNING mode, joined_at < now() - make_interval(secs => $2) AS over', [me.id, MATCH_RING_S]);
  if (ring && me.gender === 'Erkek' && q.rows[0]?.over) {
    // Under the pairing lock: somebody who joins at this moment is either seen (matched) or finds him gone.
    const gone = await tx(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock(28028)');
      const r = await t.query('DELETE FROM match_queue WHERE user_id = $1 AND joined_at < now() - make_interval(secs => $2)', [me.id, MATCH_RING_S]);
      if (r.rowCount) await endRings(t, [me.id]);
      return r.rowCount > 0;
    });
    return gone ? { state: 'idle', mode: null, call: null, rights, nobody: true } : matchState(c, me);
  }
  // `quiet`: her ring to the men is over and nobody joined; she waits on (whoever starts a match still gets her).
  return { state: q.rowCount ? 'waiting' : 'idle', mode: q.rows[0]?.mode ?? null, call: null, rights, ...(me.gender === 'Kadın' && q.rows[0]?.over && { quiet: true }) };
}

/**
 * Puts `me` ({ id, gender, streamer }) in a match with `other`, who waits in the queue (the pairing lock held): the
 * price by the payer's free matches (`asked` false: the payer didn't ask for this match, so it is paid and none of them goes), both out of the queue, their rings over. { id } of the live call, or { payer,
 * short } when the payer can't pay its first minute; then nothing is written.
 */
async function makeMatch(c, me, other, mode, asked = true) {
  const s = live();
  const { payer, earner } = matchRoles(me, other);
  // Nobody pays (two streamers): free as well, so it ends at its time like every other free match.
  let free = true;
  let price = 0;
  if (payer && !asked) {
    free = false;
    price = matchPrice(mode);
  } else if (payer) {
    const used = (await c.query("SELECT count(*)::int AS n FROM calls WHERE kind = 'match' AND free AND payer = $1 AND created_at > now() - interval '24 hours'", [payer])).rows[0].n;
    free = used < s.matchFree;
    price = free ? 0 : matchPrice(mode);
  }
  await lockUsers(c, [me.id, other.id]);
  // A short balance, or a payer at their daily spending limit (spend-limit.mjs).
  const short = price > 0 ? ((await paidCoins(c, payer)) < price ? insufficient() : await limitRefusal(c, payer, price)) : null;
  if (short) return { payer, short };
  const k = await c.query(
    `INSERT INTO calls (kind, mode, caller, callee, payer, earner, price, free, max_seconds, status, started_at, ref)
     VALUES ('match', $1, $2, $3, $4, $5, $6, $7, $8, 'live', now(), $9) RETURNING id`,
    [mode, other.id, me.id, payer, earner, price, free, free ? s.matchSeconds : null, `match-${crypto.randomBytes(8).toString('hex')}`],
  );
  // Its first minute is paid later (firstMinute); `short` above made sure the payer has it.
  await c.query('DELETE FROM match_queue WHERE user_id = ANY($1::uuid[])', [[me.id, other.id]]);
  await endRings(c, [me.id, other.id], k.rows[0].id);
  return { id: k.rows[0].id };
}

/** Out of the queue, their ring over. */
async function leaveQueue(c, id) {
  await c.query('DELETE FROM match_queue WHERE user_id = $1', [id]);
  await endRings(c, [id]);
}

/** Pairs me with the person waiting longest who fits (opposite gender, same mode, no block, not just matched; a test account only with another one, crew-rule.mjs). */
async function pairUp(me, mode) {
  return tx(async (c) => {
    // One pairing at a time, so two people can't both take the same waiting person.
    await c.query('SELECT pg_advisory_xact_lock(28028)');
    const mine = (await c.query(`SELECT ${earnerSql('$1')} AS streamer`, [me.id])).rows[0];
    const self = { id: me.id, gender: me.gender, streamer: mine.streamer };
    const cands = await c.query(
      `SELECT q.user_id AS id, u.gender, ${earnerSql('q.user_id')} AS streamer
         FROM match_queue q JOIN users u ON u.id = q.user_id AND u.deleted_at IS NULL
        WHERE q.mode = $2 AND q.user_id <> $1 AND q.gender IS NOT NULL AND q.gender <> $3 AND q.seen_at > now() - make_interval(secs => $4)
          AND ${mayPairSql('q.user_id', '$1')} AND NOT ${inCallSql('q.user_id')}
        ORDER BY q.joined_at LIMIT 5`,
      [me.id, mode, me.gender, QUEUE_S],
    );
    for (const other of cands.rows) {
      const made = await makeMatch(c, self, other, mode);
      if (made.id) return { state: 'matched', call: view(await callById(c, made.id), me.id) };
      // The one waiting can't pay any more: out of the queue (their phone shows it). I can't: refused.
      if (made.payer !== other.id) throw made.short;
      await leaveQueue(c, other.id);
    }
    // Nobody fits yet: I wait. A new mode, a wait my phone went quiet in or one that rang to its end starts it again.
    const same = (
      await c.query('SELECT 1 FROM match_queue WHERE user_id = $1 AND mode = $2 AND seen_at > now() - make_interval(secs => $3) AND ($4 OR joined_at > now() - make_interval(secs => $5))', [
        me.id,
        mode,
        QUEUE_S,
        me.gender !== 'Erkek',
        MATCH_RING_S,
      ])
    ).rowCount > 0;
    await c.query(
      `INSERT INTO match_queue (user_id, mode, gender) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET seen_at = now(), gender = EXCLUDED.gender, mode = EXCLUDED.mode,
         joined_at = CASE WHEN $4 THEN match_queue.joined_at ELSE now() END`,
      [me.id, mode, me.gender, same],
    );
    if (!same) {
      await endRings(c, [me.id]);
      // A waiting man rings the women streamers, a waiting woman streamer the men (match-rings.mjs).
      if (me.gender === 'Erkek' || mine.streamer) await startRing(c, me.id, mode, me.gender !== 'Erkek');
    }
    return { state: 'waiting', mode, call: null };
  });
}

const ringOverError = () => Object.assign(new HttpError(409, 'Karşıdaki kişi artık beklemiyor.'), { extra: { code: 'ring_over' } });

/**
 * I join the one who waits behind card `ringId` (a man; a streamer when I'm a man): the first to press gets them, under
 * the pairing lock, so one ring makes one match whoever else presses, joins the queue or whether they leave at that
 * moment. The same press again gives the same call (`replay`). A man
 * pays from the first minute, at the price his card showed (`shown`; none or another one: refused, nothing moves); one who can't
 * hears so (insufficient) and her ring rings on.
 */
async function joinRing(me, ringId, shown) {
  const man = me.gender === 'Erkek';
  const out = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(28028)');
    const ring = await ringById(c, ringId, me);
    if (ring?.call_id) {
      const k = await callById(c, ring.call_id);
      if (k.caller !== me.id && k.callee !== me.id) throw Object.assign(new HttpError(409, 'Başka biri senden önce katıldı.'), { extra: { code: 'ring_taken' } });
      return k.status === 'live' ? { call: k, replay: true } : { over: true };
    }
    if (!ring?.fits) {
      if (await openCallOf(c, me.id)) throw new HttpError(409, 'Zaten bir görüşmedesin');
      return { over: true };
    }
    await lockUsers(c, [me.id, ring.user_id]);
    // A call either of them started while the lock was awaited.
    if (await openCallOf(c, me.id)) throw new HttpError(409, 'Zaten bir görüşmedesin');
    if (await openCallOf(c, ring.user_id)) return { over: true };
    const price = matchPrice(ring.mode);
    if (man && shown !== price)
      throw Object.assign(new HttpError(409, `Görüşmenin ücreti değişti: artık dakikası ${price.toLocaleString('tr-TR')} jeton. İstersen yeniden katıl.`), { extra: { code: 'price_changed', price } });
    const made = await makeMatch(c, { id: me.id, gender: me.gender, streamer: !man }, { id: ring.user_id, gender: ring.gender, streamer: man }, ring.mode, !man);
    if (made.id) {
      if (man) await cardJoined(c, ringId, me.id);
      return { call: await callById(c, made.id), waited: ring.user_id };
    }
    if (made.payer === me.id) throw made.short;
    // He spent his coins while he waited: out of the queue, everyone's card closes.
    await leaveQueue(c, ring.user_id);
    return { over: true };
  });
  if (out.over) throw ringOverError();
  // The one who was waiting hears of the match at once.
  if (out.waited) line([out.waited], 'call', { call: Number(out.call.id) });
  return { call: view(out.call, me.id), ...(out.replay && { replay: true }) };
}

// --- Sweep ---------------------------------------------------------------------------------------------------
/** The chat's line for a call nobody answered (timed out, or the caller gave up first); the callee unread. */
const missedLine = (q, k) =>
  q.query("INSERT INTO messages (sender, recipient, body, ref, source) VALUES ($1, $2, $3, $4, 'call') ON CONFLICT (sender, ref) DO NOTHING", [
    k.caller,
    k.callee,
    `📞 Cevapsız ${MODE_TEXT[k.mode].toLowerCase()} arama`,
    `call:${k.id}`,
  ]);
/** Both phones read the chat again. */
const tellMissed = (k) => {
  line([k.callee], 'message', { from: k.caller });
  line([k.caller], 'message', { from: k.callee });
};
/** Unanswered calls stop ringing, live calls are charged or ended, quiet phones leave the queue. */
export async function sweepCalls() {
  const missed = await db.query(
    `UPDATE calls k SET status = 'missed', end_reason = 'timeout', ended_at = now() FROM users a
      WHERE a.id = k.caller AND k.status = 'ringing' AND (k.created_at < now() - make_interval(secs => $1) OR k.caller_seen < now() - make_interval(secs => $2))
      RETURNING k.id, k.caller, k.callee, k.mode, k.kind, a.name`,
    [RING_S, LOST_S],
  );
  for (const m of missed.rows) {
    notify([m.callee], { title: m.name, body: `Cevapsız ${MODE_TEXT[m.mode].toLowerCase()} arama`, data: { type: 'call', call: Number(m.id), missed: true } });
    line([m.caller], 'call', { call: Number(m.id) });
    if (m.kind !== 'call') continue;
    await missedLine(db, m).then(() => tellMissed(m)).catch((e) => console.error('missed call line', e.message));
  }
  const open = await db.query("SELECT id FROM calls WHERE status = 'live'");
  for (const { id } of open.rows) await settle(id).catch((e) => console.error('call settle', id, e.message));
  await db.query('DELETE FROM match_queue WHERE seen_at < now() - make_interval(secs => $1)', [QUEUE_S]);
  await sweepRings();
}

let timer = null;
export function startCallSweep() {
  if (timer) return;
  const run = () => sweepCalls().catch((e) => console.error('call sweep', e.message));
  const every = Number(env.CALL_SWEEP_MS);
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 5_000);
  timer.unref();
}
export function stopCallSweep() {
  clearInterval(timer);
  timer = null;
}

// --- Routes --------------------------------------------------------------------------------------------------
const modeOf = (v) => {
  if (!MODES.includes(v)) throw new HttpError(400, 'Arama türü sesli ya da görüntülü olmalı');
  return v;
};
const idOf = (b) => Number(b?.id);

export const oneOnOneRoutes = {
  async 'GET /api/one-on-one'(req, url) {
    const me = await auth(req);
    const other = userId(url.searchParams.get('with'));
    if (other === me.id) throw new HttpError(400, 'Kendinle birebir yok');
    const u = await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [other]);
    if (!u.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const { payer: _p, earner: _e, ...pair } = await pairOf(db, me.id, other);
    return { pair };
  },

  async 'POST /api/calls'(req) {
    const me = await auth(req);
    await assertMay(me, 'call');
    limit(`call:${me.id}`, 10, 'Çok sık arıyorsun, biraz bekle');
    const b = await readJson(req);
    const to = userId(b.to, 'aranan');
    const mode = modeOf(b.mode);
    if (to === me.id) throw new HttpError(400, 'Kendini arayamazsın');
    if (!REF.test(b.ref ?? '')) throw new HttpError(400, 'Geçersiz istek kimliği');
    // What a minute costs me as the screen showed it (a newer app; 0: free for me). Another price when I'd pay is a
    // 409 price_changed and nothing rings. An older app sends none and the call keeps the price now, as before.
    const shown = b.price ?? null;
    if (shown !== null && !(Number.isSafeInteger(shown) && shown >= 0)) throw new HttpError(400, 'Geçersiz fiyat');
    const prev = await db.query('SELECT id FROM calls WHERE caller = $1 AND ref = $2', [me.id, b.ref]);
    if (prev.rowCount) return { call: view(await callById(db, prev.rows[0].id), me.id), replay: true };
    const peer = await db.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [to]);
    if (!peer.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (await blockedBetween(me.id, to)) throw new HttpError(403, 'Bu kişiyi arayamazsın');
    const id = await tx(async (c) => {
      await lockUsers(c, [me.id, to]);
      const pair = await pairOf(c, me.id, to);
      const gate = pair.calls[mode];
      if (!gate.open) throw Object.assign(new HttpError(403, gate.why), { extra: { code: 'locked' } });
      // A retry of a call that rang was answered above (prev), whatever the price is now.
      const mine = gate.iPay && gate.price > 0 ? gate.price : 0;
      if (shown !== null && mine > 0 && shown !== mine)
        throw Object.assign(new HttpError(409, `${MODE_TEXT[mode]} aramanın ücreti değişti: artık dakikası ${mine.toLocaleString('tr-TR')} jeton. Yeni ücreti görüp yeniden ara.`), {
          extra: { code: 'price_changed', price: mine },
        });
      if (await openCallOf(c, me.id)) throw new HttpError(409, 'Zaten bir görüşmedesin');
      if (await openCallOf(c, to)) throw Object.assign(new HttpError(409, 'Şu an başka bir görüşmede'), { extra: { code: 'busy' } });
      if (gate.iPay && gate.price > 0 && (await paidCoins(c, me.id)) < gate.price) throw insufficient();
      // The first minute must fit my daily spending limit too, before the call rings.
      if (gate.iPay && gate.price > 0) await assertUnderLimit(c, me.id, gate.price);
      // A call nobody earns from: one of my free calls (cut at its time), else I pay its minutes. With a streamer:
      // the one who isn't pays, the streamer earns.
      const free = !!gate.free && gate.price === 0;
      const payer = gate.free ? me.id : gate.price > 0 ? pair.payer : null;
      const r = await c.query('INSERT INTO calls (kind, mode, caller, callee, payer, earner, price, free, max_seconds, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [
        'call',
        mode,
        me.id,
        to,
        payer,
        gate.price > 0 && !gate.free ? pair.earner : null,
        gate.price,
        free,
        free ? gate.free.seconds : null,
        b.ref,
      ]);
      return r.rows[0].id;
    }).catch(async (e) => {
      // Two copies of the same request at once: the second hits (caller, ref).
      if (e.code !== '23505') throw e;
      return (await db.query('SELECT id FROM calls WHERE caller = $1 AND ref = $2', [me.id, b.ref])).rows[0]?.id ?? Promise.reject(e);
    });
    const k = await callById(db, id);
    notify([to], { title: me.name, body: `${MODE_TEXT[mode]} arıyor`, data: { type: 'call', from: me.id, call: Number(id), mode } });
    return { call: view(k, me.id), replay: false };
  },

  async 'GET /api/calls/current'(req, url) {
    const me = await auth(req);
    const k = await openCallOf(db, me.id);
    // Hemen Tanış's cards (match-rings.mjs) with it, for an app that shows them; none while I'm in a call.
    const rings = url.searchParams.get('rings') === '1' ? { rings: k ? [] : await ringsFor(db, me, url.searchParams.get('meet') === '1') } : {};
    return { call: k ? view(await withGifts(db, k), me.id) : null, ...rings };
  },

  async 'POST /api/calls/beat'(req) {
    const me = await auth(req);
    const k = await ownCall(db, idOf(await readJson(req)), me.id);
    if (k.status === 'ringing' || k.status === 'live') await db.query(`UPDATE calls SET ${k.caller === me.id ? 'caller_seen' : 'callee_seen'} = now() WHERE id = $1`, [k.id]);
    return { call: view(await withGifts(db, await settle(k.id)), me.id) };
  },

  async 'POST /api/calls/answer'(req) {
    const me = await auth(req);
    await assertMay(me, 'call');
    const id = idOf(await readJson(req));
    const peek = await ownCall(db, id, me.id);
    if (peek.callee !== me.id || peek.kind !== 'call') throw new HttpError(403, 'Bu aramayı sen açamazsın');
    let cut = false;
    await tx(async (c) => {
      await lockUsers(c, [peek.caller, peek.callee]);
      const k = await callById(c, id, true);
      if (k.status === 'live') return;
      if (k.status !== 'ringing') throw new HttpError(409, 'Arama sona erdi');
      await c.query("UPDATE calls SET status = 'live', started_at = now(), caller_seen = now(), callee_seen = now() WHERE id = $1", [id]);
      if (!k.payer || k.price <= 0) return;
      // The first minute is paid later (firstMinute); the payer must still have it now.
      const why = (await paidCoins(c, k.payer)) < k.price ? 'coins' : (await limitRefusal(c, k.payer, k.price)) ? 'limit' : null;
      if (why) {
        await endCall(c, { ...k, status: 'live', started_at: null }, why);
        cut = true;
      }
    });
    const k = await callById(db, id);
    line([k.caller, k.callee], 'call', { call: Number(id) });
    if (cut) return { call: view(k, me.id), token: null };
    return { call: view(k, me.id), token: tokenFor(k, me) };
  },

  async 'POST /api/calls/join'(req) {
    const me = await auth(req);
    const k = await ownCall(db, idOf(await readJson(req)), me.id);
    if (k.status !== 'live') throw new HttpError(409, 'Arama sona erdi');
    return { token: tokenFor(k, me) };
  },

  async 'POST /api/calls/end'(req) {
    const me = await auth(req);
    const id = idOf(await readJson(req));
    const peek = await ownCall(db, id, me.id);
    let ended = false;
    let gaveUp = null;
    if (peek.status === 'ringing' || peek.status === 'live') {
      await tx(async (c) => {
        await lockUsers(c, [peek.caller, peek.callee]);
        const k = await callById(c, id, true);
        if (k.status !== 'ringing' && k.status !== 'live') return;
        await endCall(c, k, 'hangup', me.id);
        ended = k.status === 'live';
        if (k.kind === 'call' && k.status === 'ringing' && k.caller === me.id) {
          await missedLine(c, k);
          gaveUp = k;
        }
      });
    }
    if (ended) closeRoom(id);
    if (gaveUp) tellMissed(gaveUp);
    line([peek.caller, peek.callee], 'call', { call: Number(id) });
    return { call: view(await callById(db, id), me.id) };
  },

  /** Asked by a phone whose incoming call was cut for its owner's coins, when his coins change (lib/live/call-ready). */
  async 'GET /api/calls/ready'(req, url) {
    const me = await auth(req);
    limit(`call-ready-look:${me.id}`, 60);
    return { state: (await readyOf(db, me.id, Number(url.searchParams.get('call')))).state };
  },

  /**
   * "Haber ver": a line in their chat and a push, from him to her. No coins move and nobody earns; its own source keeps
   * it out of reply rewards, heart points and automatic messages (migration 348).
   */
  async 'POST /api/calls/ready'(req) {
    const me = await auth(req);
    await assertMay(me, 'call');
    await assertMay(me, 'dm');
    limit(`call-ready:${me.id}`, 10);
    const id = idOf(await readJson(req));
    const to = (await ownCall(db, id, me.id)).caller;
    const { replay, body } = await tx(async (c) => {
      await lockUsers(c, [me.id, to]);
      const r = await readyOf(c, me.id, id);
      if (r.state === 'sent') return { replay: true };
      if (r.state === 'short') throw r.why;
      if (r.state !== 'ready') throw Object.assign(new HttpError(409, 'Bu arama için artık haber verilemiyor.'), { extra: { code: 'ready_over' } });
      const body = READY_TEXT[r.k.mode];
      await c.query("INSERT INTO messages (sender, recipient, body, ref, source) VALUES ($1, $2, $3, $4, 'ready')", [me.id, to, body, readyRef(id)]);
      return { replay: false, body };
    });
    if (!replay) {
      line([me.id], 'message', { from: to });
      // It answers a call of hers, so "yalnız yakınlarım" doesn't hold its push back; her other choices do.
      privacyOf(db, to)
        .then((p) => (p.messagePush ? notify([to], { title: me.name, body, data: { type: 'message', from: me.id } }) : lineMessage([to], { from: me.id })))
        .catch((e) => console.error('ready push', e.message));
    }
    return { sent: true, replay };
  },

  async 'POST /api/match/join'(req) {
    const me = await auth(req);
    await assertMay(me, 'call');
    limit(`match:${me.id}`, 30, 'Çok sık deniyorsun, biraz bekle');
    const mode = modeOf((await readJson(req)).mode);
    if (!me.gender) throw Object.assign(new HttpError(400, 'Eşleşme için profilinde cinsiyetini seç'), { extra: { code: 'gender' } });
    assertWoman(me);
    const open = await openCallOf(db, me.id);
    if (open?.kind === 'match') return matchState(db, me);
    if (open) throw new HttpError(409, 'Zaten bir görüşmedesin');
    // A man who isn't a streamer pays once his free matches are used: refused before he waits if he can't.
    const rights = await rightsOf(db, me);
    if (!rights.streamer && me.gender === 'Erkek' && rights.freeLeft === 0 && (await paidCoins(db, me.id)) < rights.price[mode]) throw insufficient();
    if (!rights.streamer && me.gender === 'Erkek' && rights.freeLeft === 0) await assertUnderLimit(db, me.id, rights.price[mode]);
    const out = await pairUp(me, mode);
    // The one who was waiting hears of the match at once.
    if (out.state === 'matched' && out.call?.other?.id) line([out.call.other.id], 'call', { call: out.call.id });
    return { ...out, rights: await rightsOf(db, me) };
  },

  async 'POST /api/match/state'(req) {
    const me = await auth(req);
    return matchState(db, me, (await readJson(req))?.ring === true);
  },

  async 'POST /api/match/accept'(req) {
    const me = await auth(req);
    await assertMay(me, 'call');
    limit(`match-accept:${me.id}`, 30, 'Çok sık deniyorsun, biraz bekle');
    const { ring, price } = await readJson(req);
    if (!Number.isSafeInteger(ring) || ring <= 0) throw new HttpError(400, 'Geçersiz istek');
    assertWoman(me);
    const joined = await joinRing(me, ring, price);
    return { ...joined, rights: await rightsOf(db, me) };
  },

  async 'POST /api/match/leave'(req) {
    const me = await auth(req);
    // Under the pairing lock (pairUp): a pairing that took me a moment ago is seen here, and none after this takes me.
    // Phones (older ones too) leave only while they think they wait, so a match this young is one my phone never
    // heard of: it ends here as a hang-up would, or the leave's answer would hand it to a phone that has no screen for
    // it, which then beats it unseen while its payer pays the minutes. An older one is a call I know of: untouched.
    const ended = await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(28028)');
      await leaveQueue(c, me.id);
      const peek = await openCallOf(c, me.id);
      if (peek?.kind !== 'match' || peek.status !== 'live' || !(Number(peek.elapsed) < QUEUE_S)) return null;
      await lockUsers(c, [peek.caller, peek.callee]);
      const k = await callById(c, peek.id, true);
      if (k.status !== 'live') return null;
      // Its first minute counts, as for a phone gone quiet, to the first phone's last beat on it: a phone that never
      // heard of it never beat it, so it costs nothing even when the leave comes after the 10 s a conversation is free.
      await endCall(c, k, 'hangup', me.id, true);
      return k;
    });
    if (ended) {
      closeRoom(ended.id);
      line([ended.caller, ended.callee], 'call', { call: Number(ended.id) });
    }
    return matchState(db, me);
  },
};
