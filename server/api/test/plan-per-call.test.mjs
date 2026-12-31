// Statements planned on every call (core.mjs PLAN_PER_CALL): never kept prepared, so Postgres plans them for the values
// at hand. Measured on a skewed copy (5 Dec 2026, docs/YUK_TESTI.md › Saklanan planlar): for these a plan kept for no
// value in particular was 4 to 4000 times slower for some values (a host's hundreds of thousands of gifts, a
// much-followed or much-blocked account, a busy agency or family, ORs across differently indexed columns). The marks
// are read here as source text, each next to the start of its SQL, so a rewrite that drops one fails. A statement whose
// plan no longer depends on its values may leave the list after it is measured again (server/infra/loadtest/plan-audit/).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { PLAN_PER_CALL } from '../core.mjs';
import { MONEY_CHECKS } from '../money-check.mjs';

const api = path.join(import.meta.dirname, '..');
const read = (f) => fs.readFileSync(path.join(api, f), 'utf8');
/** Whitespace runs as one space: a re-indented template still matches. */
const flat = (s) => s.replace(/\s+/g, ' ');

/** file → the marked templates as written (the mark, then the start of the SQL it marks). */
const MARKED = {
  'levels-admin.mjs': [
    'wealth: `${PLAN_PER_CALL} SELECT max(l.created_at) AS last FROM ledger l WHERE l.user_id = $1 AND ${COUNTED_SPEND}`',
    'charm: `${PLAN_PER_CALL} SELECT max(l.created_at) AS last FROM ledger l WHERE l.user_id = $1 AND ${CHARM_INCOME}`',
  ],
  'money-check.mjs': [
    'moved: `${PLAN_PER_CALL} created_at >= $2`',
    'gifts: `${PLAN_PER_CALL} $1::bigint >= 0 AND g.created_at >= $2`',
    'paid: `${PLAN_PER_CALL} $1::bigint >= 0 AND p.created_at >= $2`',
  ],
  'jeton.mjs': [
    '`${PLAN_PER_CALL} ${TRANSFER_SELECT} WHERE (t.from_user = $1 OR t.to_user = $1)',
    '`${PLAN_PER_CALL} ${TRANSFER_SELECT} WHERE t.from_user = $1 OR t.to_user = $1 OR t.actor = $1',
    '`${PLAN_PER_CALL} SELECT p.id, p.name, p.avatar_url, p.public_no, m.last_at FROM (SELECT sender, max(id) AS last',
    '`${PLAN_PER_CALL} SELECT id, channel, amount, remaining, lock_hours, purchase_id, transfer_id, source_lot, source_user, ref, created_at FROM coin_lots WHERE user_id = $1',
    '`${PLAN_PER_CALL} SELECT id, actor, action, target, detail, ip, created_at FROM audit_events WHERE target = $1 OR actor = $1',
  ],
  // Measured after the round's fixes (a big fan's gifts to one host: 0.3 ms planned per call, 7 ms kept).
  'profiles.mjs': ['`${PLAN_PER_CALL} SELECT max(created_at) AS last FROM gift_events WHERE sender = $1 AND created_at > $2 AND recipient = $3`'],
  'my-data.mjs': [
    '`${PLAN_PER_CALL} SELECT u.id, u.name, f.created_at FROM follows f JOIN users u ON u.id = f.followee WHERE f.follower = $1',
    '`${PLAN_PER_CALL} SELECT u.id, u.name, f.created_at FROM follows f JOIN users u ON u.id = f.follower WHERE f.followee = $1',
    '`${PLAN_PER_CALL} SELECT g.*, u.name AS other_name FROM gift_events g JOIN users u ON u.id = g.sender WHERE g.recipient = $1',
    '`${PLAN_PER_CALL} SELECT t.*, o.name AS other_name FROM coin_transfers t',
    '`${PLAN_PER_CALL} SELECT v.visitor_id, u.name, v.visits, v.last_at FROM profile_visits v',
    '`${PLAN_PER_CALL} SELECT u.id, u.name, f.created_at FROM room_follows f JOIN users u ON u.id = f.user_id WHERE f.owner_id = $1',
  ],
  'privacy.mjs': ['`${PLAN_PER_CALL} SELECT u.id, u.name, u.avatar_url, u.public_no, bool_or(f.follower = $1) AS i_follow'],
  'social.mjs': [
    '`${PLAN_PER_CALL} SELECT u.*, f.created_at AS followed_at FROM follows f JOIN users u ON u.id = f.${other}',
    '`${PLAN_PER_CALL} SELECT v.visitor_id AS id, u.name, u.avatar_url, u.public_no, v.visits, v.last_at, count(*) OVER () AS total',
    // Keşfet's 'new' list only (its 'home' list by ids and 'featured' were measured: their kept plans are fine).
    "`${list === 'new' ? `${PLAN_PER_CALL} ` : ''}${f ? 'WITH f AS",
  ],
  'room-social.mjs': [
    '`${PLAN_PER_CALL} SELECT count(*) AS n ${FOLLOWERS}`',
    '`${PLAN_PER_CALL} SELECT f.follower ${FOLLOWERS} ORDER BY f.created_at DESC',
    '`${PLAN_PER_CALL} SELECT e.id, e.title, e.when_text, e.kind, e.room_id, e.created_at, r.title AS room_title,',
  ],
  'room-follow.mjs': ['`${PLAN_PER_CALL} SELECT count(*)::int AS n ${OPEN_RECIPIENTS}`', '`${PLAN_PER_CALL} SELECT f.user_id ${OPEN_RECIPIENTS} ORDER BY f.created_at DESC'],
  'auto-chat.mjs': [
    "`${PLAN_PER_CALL} SELECT 1 FROM messages WHERE sender = $1 AND recipient = $2 AND source NOT IN ('follow', 'call', 'ready') AND created_at > now() - interval '7 days' LIMIT 1`",
    '`${PLAN_PER_CALL} SELECT sender AS a, recipient AS b FROM messages WHERE sender = ANY($1::uuid[])',
    "`${PLAN_PER_CALL} SELECT u.id, u.name, (SELECT count(*)::int FROM message_holds h WHERE h.earner = u.id AND h.status <> 'pending'",
    "`${PLAN_PER_CALL} SELECT u.id, u.name FROM users u WHERE u.gender = 'Erkek' AND u.deleted_at IS NULL AND EXISTS (SELECT 1 FROM privacy_settings p WHERE p.user_id = u.id AND p.auto_opener",
  ],
  'wallet.mjs': ["`${PLAN_PER_CALL} SELECT CASE WHEN g.room IS NOT NULL THEN 'room' ELSE coalesce(g.place, 'other') END AS source,"],
  // A person's own diamonds by day, week or month: how many rows that is depends on whose and which period.
  'diamond-ledger.mjs': [
    '`${PLAN_PER_CALL} SELECT x.*, g.gift_id,',
    "`${PLAN_PER_CALL} SELECT to_char(x.day, 'YYYY-MM-DD') AS day, x.kind, x.plus,",
    "`${PLAN_PER_CALL} SELECT to_char(x.day, 'YYYY-MM-DD') AS day, x.kind, x.sender,",
    '`${PLAN_PER_CALL} SELECT ${KIND_SQL} AS kind, l.reason, l.counterparty,',
  ],
  'agency.mjs': [
    '`${PLAN_PER_CALL} SELECT l.*, k.txn, k.streamer_id, k.agency_id AS source_agency,',
  ],
  'messages.mjs': [
    '`${PLAN_PER_CALL} SELECT body FROM messages WHERE sender = $1 AND recipient = $2 AND ref <> $3',
    '`${PLAN_PER_CALL} WITH w AS (SELECT peer, id FROM (',
    '`${PLAN_PER_CALL} SELECT body, ref FROM messages WHERE sender = $1 AND recipient = $2 ORDER BY id DESC LIMIT $3`',
  ],
  'host-bonus.mjs': ['`${PLAN_PER_CALL} SELECT l.user_id, sum(l.amount) AS n FROM ledger l LEFT JOIN diamond_locks k'],
  'agency-admin.mjs': [
    '`${PLAN_PER_CALL} SELECT 1 FROM agency_ledger l WHERE ${own} ORDER BY id FOR UPDATE`',
    '`${PLAN_PER_CALL} SELECT l.* FROM agency_ledger l WHERE (${own}) AND NOT EXISTS',
  ],
  // Only the search that also names someone by their 8-digit ID (the other searches were measured: their kept plans are fine).
  'refunds.mjs': ['`${PLAN_PER_CALL} p.id = $1 OR p.transaction_id = $2 OR p.user_id = $3`'],
  'family-admin.mjs': [
    // Only when searching (the plain list was measured: its kept plan is fine).
    "`${q ? `${PLAN_PER_CALL} ` : ''}SELECT f.*, u.name AS leader_name",
    '`${PLAN_PER_CALL} SELECT m.id, m.kind, m.body, m.media_url, m.media_ms, m.created_at, m.deleted_at, m.pinned_at',
  ],
  'rooms.mjs': ['`${PLAN_PER_CALL} SELECT m.user_id, m.status, m.created_at, u.name, u.avatar_url FROM room_members m'],
  'custom-gifts.mjs': ["`${PLAN_PER_CALL} SELECT gift_id, sum(count)::bigint AS n, sum(total)::bigint AS coins FROM gift_events WHERE gift_id LIKE 'a%'"],
  'one-on-one.mjs': [
    '`${PLAN_PER_CALL} WITH ev AS ( SELECT created_at AS at, total::numeric AS pts FROM gift_events',
    '`${PLAN_PER_CALL} SELECT coalesce(sum(total) FILTER (WHERE recipient = $1), 0)::bigint AS to_caller,',
  ],
  'call-log.mjs': [
    '`${PLAN_PER_CALL} SELECT k.*, o.id AS other_id, o.name AS other_name, o.avatar_url AS other_avatar',
    '`${PLAN_PER_CALL} INSERT INTO call_history_cleared (user_id, before_id)',
  ],
  'room-rank.mjs': ["`${PLAN_PER_CALL} SELECT regexp_replace(room, '^oda-', '') AS rid, sum(total)::bigint AS coins FROM gift_events"],
  'agency-levels.mjs': ["`${PLAN_PER_CALL} SELECT coalesce(sum(amount) FILTER (WHERE kind IN ('level', 'reversal')), 0) AS level"],
  // weekNumbersMany: the lists ask for a few agencies (a parent's sub-agencies) or all of them (tree, roster, levels).
  'agency-lib.mjs': ['`${PLAN_PER_CALL} SELECT agency_id, coalesce(sum(n), 0) AS base, count(*) FILTER (WHERE n >= $4)::int AS active'],
  // Ajans / Yayıncı performans analizi: one agency or all of them, a day or a year; one streamer's little or very much.
  'agency-analysis.mjs': [
    '`${PLAN_PER_CALL} WITH ${REVERSED} SELECT k.agency_id, k.streamer_id,',
    '`${PLAN_PER_CALL} SELECT m.agency_id, m.streamer_id, max(m.joined_at)',
    '`${PLAN_PER_CALL} WITH ${stays(`SELECT m.agency_id AS key,',
    "`${PLAN_PER_CALL} SELECT ${DAY_OF('e.occurred_at')} AS day, e.source_type,",
    "`${PLAN_PER_CALL} SELECT ${DAY_OF('g.created_at')} AS day, count(DISTINCT g.sender)",
    "`${PLAN_PER_CALL} SELECT ${DAY_OF('f.created_at')} AS day, count(*)::int AS n FROM follows f",
    '`${PLAN_PER_CALL} WITH ${stays("SELECT 1 AS key,',
    '`${PLAN_PER_CALL} WITH ${REVERSED} SELECT a.code, a.name,',
  ],
  // Haftalık ödeme kontrolü: a quiet week's incomes or a big one's; everyone's share of one period.
  'payday.mjs': [
    '`${PLAN_PER_CALL} WITH ${WEEK}, got AS (SELECT l.commission_id,',
    '`${PLAN_PER_CALL} WITH ${WEEK} SELECT m.agency_id, u.name,',
    '`${PLAN_PER_CALL} WITH ${WEEK}, p AS (SELECT com.agency_id,',
    '`${PLAN_PER_CALL} SELECT l.agency_id, count(*) FILTER (WHERE ${IN})::int AS n,',
    "`${PLAN_PER_CALL} SELECT l.id, l.user_id, l.amount, l.balance, l.ref, l.detail->>'week' AS week",
    '`${PLAN_PER_CALL} WITH mine AS MATERIALIZED ${SHARES},',
    '`${PLAN_PER_CALL} WITH at AS MATERIALIZED (SELECT DISTINCT user_id, created_at FROM ${SHARES} s)',
  ],
  // Jeton Ekonomisi: a day of the ledger, its loads, the same hours of the week, the buyers' balances (a kept plan would
  // be for an average span or list).
  'coin-economy.mjs': [
    '`${PLAN_PER_CALL} SELECT g.user_id AS user, ${KIND} AS kind,',
    '`${PLAN_PER_CALL} SELECT g.user_id AS user, g.created_at AS at, g.amount,',
    '`${PLAN_PER_CALL} SELECT d.i, g.user_id AS user,',
    '`${PLAN_PER_CALL} WITH cut AS MATERIALIZED (',
  ],
  'family-score.mjs': ['`${PLAN_PER_CALL} SELECT e.*, u.name, u.public_no, a.name AS actor_name, a.public_no AS actor_no FROM family_score_events e'],
  'team.mjs': ['`${PLAN_PER_CALL} SELECT n.* FROM team_notices n WHERE ${MINE} AND ($2::bigint IS NULL OR n.id < $2)'],
  'relationship-life.mjs': ['`${PLAN_PER_CALL} SELECT gift_id, sender, count, unit_price, created_at FROM gift_events'],
  // Only when filtered by status or kind (the list by person was measured: its kept plan is fine).
  'verify.mjs': ["`${status || kind ? `${PLAN_PER_CALL} ` : ''}${STAFF_SELECT} ${where.length"],
};

describe('Her çağrıda planlanan sorgular', () => {
  for (const [file, marks] of Object.entries(MARKED)) {
    test(`${file}: işaretler yerinde`, () => {
      const src = flat(read(file));
      for (const m of marks) {
        assert.ok(m.includes('${PLAN_PER_CALL}'), `no mark in the list entry: ${m}`);
        assert.ok(src.includes(flat(m)), `${file}: mark missing at ${m}`);
      }
    });
  }

  test('işareti kullanan her dosya onu core.mjs’ten alır (money-check.mjs aynısını yazar)', () => {
    for (const f of fs.readdirSync(api).filter((x) => x.endsWith('.mjs'))) {
      const src = read(f);
      if (!src.includes('${PLAN_PER_CALL}')) continue;
      if (f === 'money-check.mjs') {
        assert.equal(/^const PLAN_PER_CALL = '([^']*)';$/m.exec(src)?.[1], PLAN_PER_CALL, 'money-check.mjs: its copy differs from core.mjs');
        continue;
      }
      assert.match(src, /^import \{[^}]*\bPLAN_PER_CALL\b[^}]*\} from '\.\/core\.mjs';$/m, `${f}: uses PLAN_PER_CALL without importing it`);
    }
  });

  test('para denetimi: işaret yalnız saatlik okumada', () => {
    for (const code of ['moved', 'gifts', 'paid']) {
      assert.ok(MONEY_CHECKS[code].recent.includes(PLAN_PER_CALL), code);
      assert.ok(!MONEY_CHECKS[code].sql.includes(PLAN_PER_CALL), code);
    }
  });
});
