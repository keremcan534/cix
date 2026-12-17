// Cömertlik points: the coins a person spent, summed from the ledger (levels.mjs turns them into a level). Read by
// /api/me (wealthXp), profiles, the shop and the level drops (levels-admin.mjs) and the API games' level gate.
// Yankı's points (wallet.mjs charmPoints) come from the same read: levelPointsOf keeps both as running totals.
import { db } from './core.mjs';
import { topPoints, withOffsets } from './levels.mjs';
import { withTopFor } from './test-admin.mjs';

/**
 * Spending that counts for Cömertlik (ledger alias `l`): coins spent (an API game's too since 12 Dec 2026, owners), not
 * a row marked uncounted (spends of features retired on 30 Nov 2026, migration 183), not coins handed on,
 * not a Jeton Noktası selling coins on (management's loads from its own Jeton Noktası included), not coins taken back
 * for a refund, nor a wrong load or wholesale staff took back (jeton.mjs, refs jeton-geri:… and jeton-toptan-geri:…:
 * the coins go back where they came from, nobody spent them). levels-admin.mjs reads the same rows to see who has
 * been inactive.
 */
export const COUNTED_SPEND = `l.currency = 'coin' AND l.amount < 0 AND NOT coalesce(l.detail ? 'uncounted', false)
        AND l.ref NOT LIKE 'jeton-geri:%' AND l.ref NOT LIKE 'jeton-toptan-geri:%'
        AND l.reason !~* '(transfer|jeton gönder)' AND l.reason !~ '^(Jeton Noktası satışı|Yönetim jeton yüklemesi|İade:)'`;

/**
 * Coins that came back to whoever spent them (ledger alias `l`): a bond request withdrawn, refused, run out or closed
 * (bonds.mjs refund, bond:…:iade), a paid message not answered in time (message-holds.mjs giveBack, msg:…:iade), and the
 * unused part of an item, a seat color or a room background the panel deleted (economy.mjs refundSpend itemdel:… and
 * seatdel:…, room-bgs.mjs roombg:…:iade), and an API game's stake its provider gave back (game-providers.mjs coinsBack:
 * gp:…, detail.stake; a win, gp:… too, has none). Their spend counted when it was made; what came back is taken off again, so
 * the same coins proposed and withdrawn over and over never climb a level. Server refs (':'), which no request's ref
 * may have (core.mjs REF). Bonds before 15 Nov 2026 gave back under `bond-<id>-iade` (bonds.mjs refund, money-check.mjs
 * bonds), still in the ledger: matched exactly, digits only. A request's ref may take that shape (a purchase, a test
 * top-up), but such a row only takes off its own account's points.
 */
const COUNTED_RETURN = `l.currency = 'coin' AND l.amount > 0
        AND (l.ref LIKE 'bond:%:iade' OR l.ref LIKE 'msg:%:iade' OR l.ref LIKE 'itemdel:%' OR l.ref LIKE 'seatdel:%' OR l.ref LIKE 'roombg:%:iade'
             OR (l.ref LIKE 'gp:%' AND l.detail ? 'stake')
             OR l.ref ~ '^bond-[0-9]+-iade$')`;

/** Yankı's rows (ledger alias `l`): diamonds someone else gave in a gift, or a refund taking such diamonds back. */
const COUNTED_CHARM = `l.currency = 'diamond' AND l.counterparty IS NOT NULL AND l.counterparty <> l.user_id AND (l.amount > 0 OR l.reason ~ '^İade:')`;

/**
 * Coin lot channels (wallet.mjs CHANNELS) that are purchased coins: only spends paid with these count for Cömertlik
 * (owners, 4 Dec 2026: "sadece satın alınmış jetonla atılan hediyeler sayılsın"; room XP counts every coin). Store
 * purchases, test purchases and top-ups (a test server's stand-in for a purchase), Coins Bank and wholesale stock, and
 * coins from before lots existed (`legacy`, kept as they always counted). Never counted: the first-purchase and campaign
 * gifts, reward coins, Oda roketi prizes, room hand-outs, coins turned from diamonds (Çevir, bozdurma).
 */
export const PAID_CHANNELS = ['google', 'apple', 'web', 'test', 'jeton_noktasi', 'toptan', 'legacy'];
const PAID_SQL = PAID_CHANNELS.map((x) => `'${x}'`).join(', ');
/**
 * The part of ledger row `l` (its detail.lots) that never counts: coins of a channel nobody bought, or of a refunded
 * purchase's lot. A spend counts its amount less this part; a return (COUNTED_RETURN) takes off its amount less this
 * part, the coins it put back on the same lots, or on lots of the same channels, as the spend took.
 */
const UNCOUNTED_PART = `coalesce((SELECT sum((p->>'amount')::bigint)
                                     FROM jsonb_array_elements(coalesce(l.detail->'lots', '[]'::jsonb)) p
                                     LEFT JOIN coin_lots k ON k.id = (p->>'lot')::bigint
                                    WHERE coalesce(p->>'channel', '') NOT IN (${PAID_SQL}) OR k.refunded_by IS NOT NULL), 0)`;

/**
 * Spending that counts for Cömertlik (as the app's countsForWealth). The part of a spend paid with coins nobody bought
 * (PAID_CHANNELS) or coins of a refunded purchase (coin_lots.refunded_by, read now, so a refund drops the points the
 * moment it lands) never counts.
 */
export async function wealthPoints(c, userId) {
  return (await wealthPointsOf(c, [userId])).get(userId) ?? 0;
}

/** wealthPoints of many people in one query (other people's levels in lists, profiles.mjs): id → points, never below 0. */
export async function wealthPointsOf(c, ids) {
  const raw = await levelPointsOf(c, ids);
  return finish(c, ids, 'wealth', new Map([...raw].map(([id, p]) => [id, Math.max(0, p.wealth)])));
}

/** Yankı points of many people (wallet.mjs charmPointsOf): id → points, never below 0. */
export async function charmPointsOf(c, ids) {
  const raw = await levelPointsOf(c, ids);
  return finish(c, ids, 'charm', new Map([...raw].map(([id, p]) => [id, Math.max(0, p.charm)])));
}

/** Cömertlik and Yankı points of many people from one read of the ledger (win-news.mjs): id → { wealth, charm }. */
export async function levelPointsBoth(c, ids) {
  const raw = await levelPointsOf(c, ids);
  const pick = (k) => new Map([...raw].map(([id, p]) => [id, Math.max(0, p[k])]));
  const wealth = await finish(c, ids, 'wealth', pick('wealth'));
  const charm = await finish(c, ids, 'charm', pick('charm'));
  return new Map(ids.map((id) => [id, { wealth: wealth.get(id) ?? 0, charm: charm.get(id) ?? 0 }]));
}

/** GET /api/me: my Cömertlik and Yankı points (wealthXp, charmXp) from one read of the ledger. */
export async function myLevelPoints(c, id) {
  const p = (await levelPointsOf(c, [id])).get(id) ?? { wealth: 0, charm: 0 };
  const wealth = await finish(c, [id], 'wealth', new Map([[id, Math.max(0, p.wealth)]]));
  const charm = await finish(c, [id], 'charm', new Map([[id, Math.max(0, p.charm)]]));
  return { wealthXp: wealth.get(id) ?? 0, charmXp: charm.get(id) ?? 0 };
}

// Less what level drops took off (levels-admin.mjs); test server admins and Test hesapları at the top level (test-admin.mjs).
async function finish(c, ids, system, points) {
  const out = await withOffsets(c, system, points);
  return withTopFor(c, ids, out, topPoints(system));
}

/**
 * Bump when COUNTED_SPEND, COUNTED_RETURN, COUNTED_CHARM or the lot rule below changes, or when a migration rewrites
 * ledger rows they read (as 183 did): every kept total is then counted again from the start on its next read.
 * 2: purchased coins only (PAID_CHANNELS, 4 Dec 2026). 3: coins that came back count off (COUNTED_RETURN), and a load
 * or wholesale taken back and management's loads are no spending (5 Dec 2026). 4: card purchases (web) count (17 Dec 2026).
 */
export const TALLY_RULE = 4;
/** New ledger rows of an account a read adds without saving; from this many on, the read keeps its total. */
const FOLD_MIN = 50;

/**
 * Raw Cömertlik and Yankı sums of each account (before level drops): what points_tally kept up to one ledger id of
 * the account, plus the account's newer rows. A read costs the rows since the last kept total, not the whole history
 * (migration 192). A kept total counted under another TALLY_RULE, or before one of the account's coin lots was marked
 * refunded (which takes back points of spends counted long ago), is not used: the account is counted from the start.
 *
 * No newer row is ever missed: move() (core.mjs) locks the account's users row before it writes the ledger row, so
 * one account's rows take their ids and commit one after another; a row this read can't see yet has a higher id than
 * every row of that account it does see.
 *
 * On the pool (not inside a caller's transaction), a read that added FOLD_MIN or more rows, or counted from the start
 * over a stale total, saves what it counted. Best effort: a failed save only means the next read adds more rows.
 */
export async function levelPointsOf(c, ids) {
  const list = [...new Set(ids)].filter(Boolean).sort();
  if (!list.length) return new Map();
  // One account (most reads): ARRAY[$1] tells the planner it is one row, so the prepared statement keeps one plan
  // (core.mjs PreparingClient). With an array parameter it guesses ten rows and plans every call again (~0.8 ms).
  const one = list.length === 1;
  const r = await c.query(
    `WITH t AS (
       SELECT i.id, p.upto, p.wealth, p.charm, p.refunded AS seen, p.rule,
              (SELECT count(*) FROM coin_lots k WHERE k.user_id = i.id AND k.refunded_by IS NOT NULL)::int AS refunded
         FROM unnest(${one ? 'ARRAY[$1::uuid]' : '$1::uuid[]'}) i(id) LEFT JOIN points_tally p ON p.user_id = i.id),
     b AS (
       SELECT id, refunded, coalesce(seen = refunded AND rule = $2, false) AS kept, seen IS NOT NULL AS saved, upto, wealth, charm
         FROM t)
     SELECT b.id, b.refunded, b.saved AND NOT b.kept AS stale,
            coalesce(d.upto, CASE WHEN b.kept THEN b.upto ELSE 0 END) AS upto, d.fresh,
            CASE WHEN b.kept THEN b.wealth ELSE 0 END + coalesce(d.wealth, 0) AS wealth,
            CASE WHEN b.kept THEN b.charm ELSE 0 END + coalesce(d.charm, 0) AS charm
       FROM b
       CROSS JOIN LATERAL (
         -- The account's rows after the kept total (index ledger_user_time). The lots of a row are read for counted
         -- spends and returns only (an aggregate's FILTER comes before its argument). A spend adds its amount less the
         -- part that never counts, a return takes its amount less that part off: one sum with one lots subquery. A
         -- second subquery doubles the planner's cost estimate of this read and can take it past jit_above_cost, and
         -- Postgres then compiles the query on every call (about 100 ms instead of a few, measured Dec 2026).
         SELECT max(l.id) AS upto, count(*)::int AS fresh,
                sum(-l.amount - CASE WHEN l.amount < 0 THEN 1 ELSE -1 END * ${UNCOUNTED_PART})
                  FILTER (WHERE (${COUNTED_SPEND}) OR (${COUNTED_RETURN})) AS wealth,
                sum(l.amount) FILTER (WHERE ${COUNTED_CHARM}) AS charm
           FROM ledger l WHERE l.user_id = b.id AND l.id > CASE WHEN b.kept THEN b.upto ELSE 0 END) d`,
    [one ? list[0] : list, TALLY_RULE],
  );
  const out = new Map(r.rows.map((x) => [x.id, { wealth: Number(x.wealth), charm: Number(x.charm) }]));
  const keep = r.rows.filter((x) => x.fresh >= FOLD_MIN || x.stale);
  if (keep.length && c === db) {
    await db
      .query(
        `INSERT INTO points_tally (user_id, upto, wealth, charm, refunded, rule)
         SELECT * FROM unnest($1::uuid[], $2::bigint[], $3::bigint[], $4::bigint[], $5::int[], $6::int[]) ORDER BY 1
         ON CONFLICT (user_id) DO UPDATE SET upto = excluded.upto, wealth = excluded.wealth, charm = excluded.charm, refunded = excluded.refunded, rule = excluded.rule
          WHERE points_tally.upto < excluded.upto OR points_tally.refunded <> excluded.refunded OR points_tally.rule <> excluded.rule`,
        [keep.map((x) => x.id), keep.map((x) => x.upto), keep.map((x) => x.wealth), keep.map((x) => x.charm), keep.map((x) => x.refunded), keep.map(() => TALLY_RULE)],
      )
      .catch((e) => console.error('points tally save', e.code ?? '', e.message));
  }
  return out;
}
