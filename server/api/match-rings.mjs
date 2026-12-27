// Hemen Tanış çağrısı (docs/HEMEN_TANIS.md; owners, 27 Dec 2026): a man who starts to wait (one-on-one.mjs pairUp)
// rings every fitting woman streamer who has the app open, wherever she is in it, for RING_S seconds. The first to
// join talks to him (POST /api/match/accept); then, or when he leaves, everyone's card closes.
//
//   GET /api/calls/current?rings=1   → { call, rings }   the cards my app shows now (ringsFor), read on every event
//   the live line (?match=1)         → { type: 'match_ring', ring, on }   a card opens or closes
//
// Both name no one: she sees who it is when she has joined, as in any match. An app that doesn't know the cards (1.2.10
// and before) asks for neither and goes on as before. Whom a ring reaches is one rule (fitsSql), asked when it is sent,
// when the app reads its cards and again, under the locks, when somebody joins.
import { LIVE_SANCTION, PLAN_PER_CALL, afterCommit, db } from './core.mjs';
import { sameSide } from './crew-rule.mjs';
import { lineMatch, matchListeners } from './live-line.mjs';
import { live } from './live-settings.mjs';
import { streamerSql } from './streamer-rule.mjs';
import { womanSql } from './woman-rule.mjs';

/** A ring nobody joins ends after this many seconds; a waiting phone that stops asking leaves the queue after QUEUE_S. */
export const RING_S = 40;
export const QUEUE_S = 12;
/**
 * At most this many rings nobody joined in RAIN_MIN minutes: a man who leaves and joins again and again waits on
 * (whoever starts a match herself still gets him) but rings nobody until the oldest is RAIN_MIN minutes old.
 */
const RAIN_MAX = 5;
const RAIN_MIN = 10;
const KEEP_DAYS = 30;
/** At most this many cards wait behind each other in one app. */
const CARDS_MAX = 20;

/** Two people who may not be paired: a block either way, a match together in the last 10 minutes, the test wall (crew-rule.mjs). */
export const mayPairSql = (a, b) => `(${sameSide(a, b)}
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ${a} AND b.blocked = ${b}) OR (b.blocker = ${b} AND b.blocked = ${a}))
  AND NOT EXISTS (SELECT 1 FROM calls x WHERE x.kind = 'match' AND x.created_at > now() - interval '10 minutes'
                    AND ((x.caller = ${a} AND x.callee = ${b}) OR (x.caller = ${b} AND x.callee = ${a}))))`;
/** Whether `x` is in a call that rings or is live. */
export const inCallSql = (x) => `EXISTS (SELECT 1 FROM calls oc WHERE oc.status IN ('ringing', 'live') AND ${x} IN (oc.caller, oc.callee))`;

/** A ring that still rings (r: match_rings, q: its man's match_queue row). */
const RINGING = `r.ended_at IS NULL AND r.created_at > now() - make_interval(secs => ${RING_S})
  AND q.mode = r.mode AND q.seen_at > now() - make_interval(secs => ${QUEUE_S}) AND NOT ${inCallSql('r.user_id')}`;

/**
 * Whether ring r reaches u (users): a woman who earns in 1v1 (one-on-one.mjs earnerSql) and takes calls of this kind
 * (Mesajlar's smiley: voiceCalls, videoCalls; "Beni kimler arayabilir?"), not muted for calls, in no call, who may be
 * paired with him.
 */
const fitsSql = () => `(u.deleted_at IS NULL AND u.gender = 'Kadın' AND ${womanSql('u')} AND ${streamerSql('u.id')}
  AND NOT EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = u.id
        AND (NOT CASE r.mode WHEN 'voice' THEN p.voice_calls ELSE p.video_calls END OR p.calls_from = 'nobody'
             OR (p.calls_from = 'following' AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower = u.id AND f.followee = r.user_id))))
  AND NOT EXISTS (SELECT 1 FROM user_sanctions s LEFT JOIN user_mute_records m ON m.sanction_id = s.id
        WHERE s.user_id = u.id AND ${LIVE_SANCTION} AND (s.sanction_type = 'mute_all' OR (s.sanction_type = 'mute_global_voice' AND m.include_calls)))
  AND NOT ${inCallSql('u.id')} AND ${mayPairSql('u.id', 'r.user_id')})`;

/** Who was told of a ring, so the same phones hear that it is over (one API process, as the lines themselves). */
const asked = new Map();

/** Tells the open apps it reaches that ring `id` rings. */
async function ringOut(id) {
  const ids = matchListeners();
  if (!ids.length) return;
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT u.id FROM match_rings r JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = ANY($2::uuid[])
      WHERE r.id = $1 AND ${RINGING} AND ${fitsSql()}`,
    [id, ids],
  );
  const to = r.rows.map((x) => x.id);
  if (!to.length) return;
  asked.set(Number(id), to);
  setTimeout(() => asked.delete(Number(id)), (RING_S + 20) * 1000).unref();
  lineMatch(to, { ring: Number(id), on: true });
}
function ringOver(ids) {
  for (const id of ids.map(Number)) {
    lineMatch(asked.get(id) ?? [], { ring: id, on: false });
    asked.delete(id);
  }
}

/** `uid` (a man who just started to wait, in this transaction) rings, unless too many of his rings went unanswered. */
export async function startRing(c, uid, mode) {
  const r = await c.query(
    `INSERT INTO match_rings (user_id, mode) SELECT $1, $2
      WHERE (SELECT count(*) FROM match_rings WHERE user_id = $1 AND call_id IS NULL AND created_at > now() - make_interval(mins => $3)) < $4
      RETURNING id`,
    [uid, mode, RAIN_MIN, RAIN_MAX],
  );
  if (r.rowCount) afterCommit(c, () => ringOut(r.rows[0].id));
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
export async function ringsFor(c, me) {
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

/** Ring `id` with its man, and whether `uid` may join it now (`fits`); null when there is none. */
export async function ringById(c, id, uid) {
  const r = await c.query(
    `SELECT r.id, r.user_id, r.mode, r.call_id, m.gender, coalesce(${RINGING} AND ${fitsSql()}, false) AS fits
       FROM match_rings r JOIN users m ON m.id = r.user_id LEFT JOIN match_queue q ON q.user_id = r.user_id JOIN users u ON u.id = $2 WHERE r.id = $1`,
    [id, uid],
  );
  return r.rows[0] ?? null;
}

let pruned = 0;
/** Rings past their time, or whose man went quiet, close (one-on-one.mjs sweepCalls); old rows go once an hour. */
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
