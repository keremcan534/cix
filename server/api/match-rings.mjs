// Hemen Tanış çağrısı (docs/HEMEN_TANIS.md; owners, 27 Dec 2026): a man who starts to wait (one-on-one.mjs pairUp)
// rings every fitting woman streamer who has the app open, wherever she is in it, for RING_S seconds. The first to
// join talks to him (POST /api/match/accept); then, or when he leaves, everyone's card closes.
//
//   GET /api/calls/current?rings=1   → { call, rings }   the cards my app shows now (ringsFor), read on every event
//   the live line (?match=1)         → { type: 'match_ring', ring, on }   a card opens or closes
//
// The other way round (owners, 31 Dec 2026): a woman streamer who starts to wait rings the men who have the app open, are in
// no room and no call, can have the match (a free one left, or the coins and the daily limit for its first minute) and
// want such cards (Ana Sayfa's smiley, privacy.mjs matchCards). A man gets at most match_card_daily of them a day (Canlı
// ayarlar; 0: none at all), MEN_GAP_MIN apart; each card his app is given is a row in match_ring_cards. No push goes out.
//
//   GET /api/calls/current?rings=1&meet=1   → his one card, { …, cost: { free, seconds } }: what the match is to him
//   the live line (&meet=1)                 → the same event
//
// Both name no one: who it is shows once joined, as in any match. An app that doesn't know the cards (1.2.10 and
// before; a man's, 1.2.12 and before) asks for neither and goes on as before. Whom a ring reaches is one rule (fitsSql,
// fitsManSql), asked when it is sent, when the app reads its cards and again, under the locks, when somebody joins.
import { LIVE_SANCTION, PLAN_PER_CALL, afterCommit, db, tx } from './core.mjs';
import { sameSide } from './crew-rule.mjs';
import { lineMatch, matchListeners } from './live-line.mjs';
import { live } from './live-settings.mjs';
import { underLimitSql } from './spend-limit.mjs';
import { streamerSql } from './streamer-rule.mjs';
import { paidCoinsSql } from './wallet.mjs';
import { womanSql } from './woman-rule.mjs';

/** A ring nobody joins ends after this many seconds; a waiting phone that stops asking leaves the queue after QUEUE_S. */
export const RING_S = 40;
export const QUEUE_S = 12;
/**
 * At most this many rings nobody joined in RAIN_MIN minutes: someone who leaves and joins again and again waits on
 * (whoever starts a match still gets them) but rings nobody until the oldest is RAIN_MIN minutes old.
 */
const RAIN_MAX = 5;
const RAIN_MIN = 10;
const KEEP_DAYS = 30;
/** At least this many minutes between two cards to one man: a few streamers joining together don't use up his day at once. */
const MEN_GAP_MIN = 10;
/** At most this many cards wait behind each other in one app. */
const CARDS_MAX = 20;

/** Two people who may not be paired: a block either way, a match together in the last 10 minutes, the test wall (crew-rule.mjs). */
export const mayPairSql = (a, b) => `(${sameSide(a, b)}
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ${a} AND b.blocked = ${b}) OR (b.blocker = ${b} AND b.blocked = ${a}))
  AND NOT EXISTS (SELECT 1 FROM calls x WHERE x.kind = 'match' AND x.created_at > now() - interval '10 minutes'
                    AND ((x.caller = ${a} AND x.callee = ${b}) OR (x.caller = ${b} AND x.callee = ${a}))))`;
/** Whether `x` is in a call that rings or is live. */
export const inCallSql = (x) => `EXISTS (SELECT 1 FROM calls oc WHERE oc.status IN ('ringing', 'live') AND ${x} IN (oc.caller, oc.callee))`;

/** A ring that still rings (r: match_rings, q: the waiting one's match_queue row). */
const RINGING = `r.ended_at IS NULL AND r.created_at > now() - make_interval(secs => ${RING_S})
  AND q.mode = r.mode AND q.seen_at > now() - make_interval(secs => ${QUEUE_S}) AND NOT ${inCallSql('r.user_id')}`;

/** Whether u (users) is muted for calls. */
const mutedSql = `EXISTS (SELECT 1 FROM user_sanctions s LEFT JOIN user_mute_records m ON m.sanction_id = s.id
        WHERE s.user_id = u.id AND ${LIVE_SANCTION} AND (s.sanction_type = 'mute_all' OR (s.sanction_type = 'mute_global_voice' AND m.include_calls)))`;

/**
 * Whether ring r reaches u (users): a woman who earns in 1v1 (one-on-one.mjs earnerSql) and takes calls of this kind
 * (Mesajlar's smiley: voiceCalls, videoCalls; "Beni kimler arayabilir?"), not muted for calls, in no call, who may be
 * paired with him.
 */
const fitsSql = () => `(q.gender = 'Erkek' AND u.deleted_at IS NULL AND u.gender = 'Kadın' AND ${womanSql('u')} AND ${streamerSql('u.id')}
  AND NOT EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = u.id
        AND (NOT CASE r.mode WHEN 'voice' THEN p.voice_calls ELSE p.video_calls END OR p.calls_from = 'nobody'
             OR (p.calls_from = 'following' AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower = u.id AND f.followee = r.user_id))))
  AND NOT ${mutedSql} AND NOT ${inCallSql('u.id')} AND ${mayPairSql('u.id', 'r.user_id')})`;

/** Whether a match now is one of man u's free ones; and whether he has a paid one's first minute. */
const freeForSql = () => `(SELECT count(*) FROM calls k WHERE k.kind = 'match' AND k.free AND k.payer = u.id AND k.created_at > now() - interval '24 hours') < ${Number(live().matchFree)}`;
const canPaySql = (price) => `(${paidCoinsSql('u')} >= ${Number(price)} AND ${underLimitSql('u.id', price)})`;
/** Whether ring r of a waiting streamer may be joined by u (users): a man who takes calls of this kind, not under 18 by the birth date he gave (the app keeps him out of Hemen Tanış's own screen), not muted for calls, in no call, who may be paired with her. */
const joinsManSql = () => `(q.gender = 'Kadın' AND u.deleted_at IS NULL AND u.gender = 'Erkek'
  AND (u.birth_date IS NULL OR u.birth_date <= (now() AT TIME ZONE 'Europe/Istanbul')::date - interval '18 years')
  AND NOT EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = u.id AND NOT CASE r.mode WHEN 'voice' THEN p.voice_calls ELSE p.video_calls END)
  AND NOT ${mutedSql} AND NOT ${inCallSql('u.id')} AND ${mayPairSql('u.id', 'r.user_id')})`;
/** Whether it shows him its card too: he wants them, is in no room, and can have the match. */
const fitsManSql = () => `(${joinsManSql()}
  AND NOT EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = u.id AND NOT p.match_cards)
  AND NOT EXISTS (SELECT 1 FROM room_presence rp WHERE rp.identity = u.id::text AND rp.room LIKE 'oda-%')
  AND (${freeForSql()} OR CASE r.mode WHEN 'voice' THEN ${canPaySql(live().matchVoice)} ELSE ${canPaySql(live().matchVideo)} END))`;
/** Whether u may be given one more card now: under the day's number (Türkiye's day), none in the last MEN_GAP_MIN minutes. */
const roomForCardSql = () => `(NOT EXISTS (SELECT 1 FROM match_ring_cards g WHERE g.user_id = u.id AND g.created_at > now() - make_interval(mins => ${MEN_GAP_MIN}))
  AND (SELECT count(*) FROM match_ring_cards d WHERE d.user_id = u.id
         AND d.created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul') < ${Number(live().matchCardDaily)})`;
/** Whether men get cards at all. */
const menOn = () => live().matchCardDaily > 0;

/** Who was told of a ring, so the same phones hear that it is over (one API process, as the lines themselves). */
const asked = new Map();

/** These people's phones are told when ring `id` is over. */
function remember(id, to) {
  const was = asked.get(id);
  if (was) return void was.push(...to);
  asked.set(id, to);
  setTimeout(() => asked.delete(id), (RING_S + 20) * 1000).unref();
}

/**
 * Tells the open apps it reaches that ring `id` rings; `toMen`: a streamer's. A man's app then reads its card, and that is
 * when it counts as given (manRing): an app that went to the background just now costs him none of his day's.
 */
async function ringOut(id, toMen) {
  const ids = matchListeners(toMen);
  if (!ids.length) return;
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT u.id FROM match_rings r JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = ANY($2::uuid[])
      WHERE r.id = $1 AND ${RINGING} AND ${toMen ? `${fitsManSql()} AND ${roomForCardSql()}` : fitsSql()}`,
    [id, ids],
  );
  const to = r.rows.map((x) => x.id);
  if (!to.length) return;
  remember(Number(id), to);
  lineMatch(to, { ring: Number(id), on: true }, toMen);
}
function ringOver(ids) {
  for (const id of ids.map(Number)) {
    lineMatch(asked.get(id) ?? [], { ring: id, on: false });
    asked.delete(id);
  }
}

/**
 * `uid` (who just started to wait, in this transaction) rings, unless too many of their rings went unanswered: a man the
 * streamers, a streamer the men (`toMen`).
 */
export async function startRing(c, uid, mode, toMen = false) {
  if (toMen && !menOn()) return;
  const r = await c.query(
    `INSERT INTO match_rings (user_id, mode) SELECT $1, $2
      WHERE (SELECT count(*) FROM match_rings WHERE user_id = $1 AND call_id IS NULL AND created_at > now() - make_interval(mins => $3)) < $4
      RETURNING id`,
    [uid, mode, RAIN_MIN, RAIN_MAX],
  );
  if (r.rowCount) afterCommit(c, () => ringOut(r.rows[0].id, toMen));
}

/** These people's rings are over: they left, or `callId` is the match somebody made with them. */
export async function endRings(c, uids, callId = null) {
  const r = await c.query('UPDATE match_rings SET ended_at = now(), call_id = $2 WHERE user_id = ANY($1::uuid[]) AND ended_at IS NULL RETURNING id', [uids, callId]);
  if (r.rowCount) afterCommit(c, () => ringOver(r.rows.map((x) => x.id)));
}

/**
 * The cards `me`'s app shows now, the longest waiting first: the kind, the seconds left and `earn`, the diamonds a
 * minute brings her when he pays. For one of his free matches earn is 0 and nothing says it is free (owners, 27 Dec 2026:
 * "karşı tarafta ücretsiz yazmasın", "ücretli de bildirilsin").
 */
export async function ringsFor(c, me, meet = false) {
  if (me.gender === 'Erkek') return meet && menOn() ? manRing(c, me) : [];
  if (me.gender !== 'Kadın' || !(await c.query('SELECT 1 FROM match_rings WHERE ended_at IS NULL LIMIT 1')).rowCount) return [];
  const s = live();
  const r = await c.query(
    `${PLAN_PER_CALL} SELECT r.id, r.mode, extract(epoch FROM r.created_at + make_interval(secs => ${RING_S}) - now()) AS seconds,
            (SELECT count(*) FROM calls k WHERE k.kind = 'match' AND k.free AND k.payer = r.user_id AND k.created_at > now() - interval '24 hours') >= $2 AS paid
       FROM match_rings r JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = $1
      WHERE ${RINGING} AND ${fitsSql()} ORDER BY r.created_at, r.id LIMIT ${CARDS_MAX}`,
    [me.id, s.matchFree],
  );
  return r.rows.map((x) => ({ id: Number(x.id), mode: x.mode, seconds: Math.ceil(Number(x.seconds)), earn: !x.paid ? 0 : x.mode === 'voice' ? s.matchVoice : s.matchVideo }));
}

/**
 * A man's card, at most one: the streamer's ring that still rings and was given to him, else the longest waiting one he may
 * be given now, counted in the same moment. `cost`: whether the match is one of his free ones (and how long that lasts)
 * or paid; how many coins a minute costs isn't on a call's card (owners).
 */
async function manRing(c, me) {
  if (!(await c.query("SELECT 1 FROM match_rings r JOIN match_queue q ON q.user_id = r.user_id WHERE r.ended_at IS NULL AND q.gender = 'Kadın' LIMIT 1")).rowCount) return [];
  const given = () =>
    c.query(
      `${PLAN_PER_CALL} SELECT r.id, r.mode, extract(epoch FROM r.created_at + make_interval(secs => ${RING_S}) - now()) AS seconds, ${freeForSql()} AS free
         FROM match_ring_cards g JOIN match_rings r ON r.id = g.ring_id JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = g.user_id
        WHERE g.user_id = $1 AND g.created_at > now() - make_interval(mins => ${MEN_GAP_MIN}) AND ${RINGING} AND ${fitsManSql()} ORDER BY r.created_at, r.id LIMIT 1`,
      [me.id],
    );
  let r = await given();
  if (!r.rowCount) {
    const id = await tx(async (t) => {
      // One at a time for one man, so two phones or two rings at once can't pass his number of the day.
      await t.query('SELECT pg_advisory_xact_lock(28029, hashtext($1))', [me.id]);
      const x = await t.query(
        `${PLAN_PER_CALL} INSERT INTO match_ring_cards (ring_id, user_id)
         SELECT r.id, u.id FROM match_rings r JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = $1
          WHERE ${RINGING} AND ${fitsManSql()} AND ${roomForCardSql()} ORDER BY r.created_at, r.id LIMIT 1
         ON CONFLICT DO NOTHING RETURNING ring_id`,
        [me.id],
      );
      return x.rows[0]?.ring_id ?? null;
    });
    if (id !== null) remember(Number(id), [me.id]);
    // None given here: his other phone may have been given it while this one waited.
    r = await given();
  }
  return r.rows.map((x) => ({ id: Number(x.id), mode: x.mode, seconds: Math.ceil(Number(x.seconds)), earn: 0, cost: { free: x.free, seconds: x.free ? live().matchSeconds : 0 } }));
}
/** He joined from his card (one-on-one.mjs joinRing). */
export const cardJoined = (c, id, uid) => c.query('UPDATE match_ring_cards SET joined_at = now() WHERE ring_id = $1 AND user_id = $2', [id, uid]);

/**
 * Ring `id` with who waits, and whether `me` may join it now (`fits`); null when there is none. A man joins only a ring
 * whose card he was given, of someone who is still a streamer; whether he can pay is answered when the match is made.
 */
export async function ringById(c, id, me) {
  const fits = me.gender === 'Erkek' ? `${joinsManSql()} AND ${streamerSql('r.user_id')} AND EXISTS (SELECT 1 FROM match_ring_cards g WHERE g.ring_id = r.id AND g.user_id = u.id)` : fitsSql();
  const r = await c.query(
    `SELECT r.id, r.user_id, r.mode, r.call_id, m.gender, coalesce(${RINGING} AND ${fits}, false) AS fits
       FROM match_rings r JOIN users m ON m.id = r.user_id LEFT JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = $2 WHERE r.id = $1`,
    [id, me.id],
  );
  return r.rows[0] ?? null;
}

let pruned = 0;
/** Rings past their time, or whose waiting one went quiet, close (one-on-one.mjs sweepCalls); old rows go once an hour. */
export async function sweepRings() {
  const r = await db.query(
    `UPDATE match_rings r SET ended_at = now()
      WHERE r.ended_at IS NULL AND (r.created_at <= now() - make_interval(secs => ${RING_S})
         OR NOT EXISTS (SELECT 1 FROM match_queue q WHERE q.user_id = r.user_id AND q.seen_at > now() - make_interval(secs => ${QUEUE_S})))
      RETURNING r.id`,
  );
  ringOver(r.rows.map((x) => x.id));
  if (Date.now() - pruned < 3600_000) return;
  pruned = Date.now();
  await db.query(`DELETE FROM match_rings WHERE created_at < now() - make_interval(days => ${KEEP_DAYS})`);
}
