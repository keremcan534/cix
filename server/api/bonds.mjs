// Bağlar: two people tied as Çift, Kardeş, Ağabey, Kanka… (docs/BAGLAR.md).
//
//   GET  /api/bonds/info                         → { kinds, levels, rewards }           (public)
//   GET  /api/bonds?user=&offset=                → { hidden, bonds, mine?, total, next } (someone's active bonds, 50 a page; mine without
//                                                                                        user; hidden: only the viewer's own bonds with them;
//                                                                                        mine: those alone, on the first page of someone else's;
//                                                                                        next: the offset of the next page, null at the end)
//   GET  /api/bonds/requests                     → { incoming, outgoing }               (my pending requests)
//   POST /api/bonds/request  { to, kind, ref, room?, price? } → { bond, user, replay }   (room: sent from a room's gift panel, the room sees the gift
//                                                                                   and, once accepted, counts it as one sent there;
//                                                                                   price: the bond gift's price the phone showed)
//   POST /api/bonds/respond  { id, accept }      → { bond }
//   POST /api/bonds/withdraw { id }              → { bond }                             (the requester takes it back)
//   POST /api/bonds/end      { id }              → { bond }                             (either side, any time)
//   POST /api/bonds/privacy  { hidden }          → { hidden }
//   POST /api/bonds/among    { ids }             → { bonds: [{ a, b, kind, level, relationship?, heartLevel? }] }   (room effects: the bonds between two of them, and
//                                                                                        each one's best Lv10+ bond for the bubble; hidden
//                                                                                        ones left out)
//   POST /api/gifts/send     { giftId: 'bag-<kind>', … } (gifts.mjs)                    (a bond gift to someone I have that bond with:
//                                                                                        an ordinary gift that adds bond points)
//
// `?lv=20` on every route above that answers bonds (the app since Lv20 sends it): `score` and `nextLevelAt` are the
// bond's points and the next level's. Without it (the f9671d9 APK) they are moved so that APK's bar, drawn from its
// own ten compiled steps (0 past Lv10), shows the real progress within the level; its text still says how many points
// the next level needs (oldAppPoints).
//
// Price: the bond gift's (bag-<kind>) as Yönetim › Hediyeler set it (custom-gifts.mjs builtinGift; bond-rules.mjs KINDS
// is the app's own). A newer app sends the price it showed: another one now is a 409 price_changed and nothing moves.
// An older app sends none and shows the compiled price: while the panel's price differs it gets 409 update_required.
// Money: a request takes the bond gift's price from the requester at once (spendCoins, the lots it used kept on
// the bond). Accepted: those coins become the other person's diamonds like any gift (giftDiamonds, gift_events,
// agency income), so the finance panel sees a gift. Refused, withdrawn or unanswered for 3 days: the coins go
// back to the same lots, untouched by the panel. Ending a bond refunds nothing.
// Points: every coin the two spend on each other while bonded (the bond gift included) is 1/100 point, and each
// message that answers the other's adds 1 (at most 10 a day). A night after a day with no gift either way takes some
// back, and a bond nobody gifts for long ends by itself (bond-life.mjs); ending resets the level.
// İlişki (151, relationships.mjs, docs/ILISKI_SISTEMI_PLAN.md): a Çift bond is a relationship proposal. Its gift is
// chosen (`gift`: 'free' for İlk Bağ, or a proposal gift of the panel; none: bag-cift as before), it may carry a `note`,
// it waits Canlı ayarlar' hours (24), and nobody has two relationships (relationship_members). Accepting closes a
// Kardeş/Kanka bond the two still have and, after the commit, every other proposal to or from either of them (coins
// back). A Çift bond's points never drop and it never ends by itself (bond-life.mjs).
// Again (Güncelleme 7): the same bond gift to someone I already have that bond with is an ordinary paid gift through
// POST /api/gifts/send (coins → their diamonds at once, agency income, PK, rocket, room level, Koruma like any gift),
// any count, and adds bond points; without that bond it is a 409 bond_needed (the app then sends a request), and a
// family bond's gift between two partners (İlişki) a 409 bond_kind. Every change of a bond is told in SimilarClub Sistem
// (bond-life.mjs).
// Sınırsız bağ (owners, 23 Dec 2026): two people may have every family kind with each other at the same time, one of
// each, every one its own bond (coins, points, level, drop, end). A bond's own gift raises that bond only; any other
// gift between the two, and an answered message, raises their highest bond, and once that is full the next one
// (addBondCoins). A relationship stands alone between the two.
import { recordIncome } from './agency-lib.mjs';
import { HttpError, auth, blockedBetween, claimRef, db, env, int, limit, move, once, readJson, tx, userId } from './core.mjs';
import { roomPacket } from './live.mjs';
import { live } from './live-settings.mjs';
import { assertOn } from './features.mjs';
import { notify } from './push.mjs';
import { giftDiamonds, spendCoins } from './wallet.mjs';
import { builtinGift, checkShownPrice, giftNameOf, giftSoon } from './custom-gifts.mjs';
import { checkAccept, checkProposal, proposalNote, proposalPick, relRules, startRelationship } from './relationship-core.mjs';
import { giftXp } from './relationship-xp.mjs';
import { KINDS, LEVELS, REWARDS, levelOf, oldAppPoints, rewardLevel, scoreOf } from './bond-rules.mjs';
import { countRoomGift, roomGiftDone, roomOfRequest } from './room-gift.mjs';
import { bondNumbers, levelSql, levelsSoon, runBondDecay, scoreSql, tellLevels, tellRelIntros, tellStatus, warnQuietBonds } from './bond-life.mjs';

export { KINDS, LEVELS, REWARDS, levelOf, scoreOf };

// Limits and days (Canlı ayarlar › Bağlar, live-registry.mjs; defaults 1 Çift, 1000 of each family kind and of Kanka
// and of the pending requests (practically unlimited; each request holds its coins), 3 days to answer, 7 days before
// the same kind again after an end someone chose, 10 talk points a day).
const FAMILY_KINDS = new Set(['kardes', 'baci', 'agabey', 'abla', 'yenge', 'enishte']);
/** How many bonds of `kind` one person may have now. */
// Çift is a relationship now (151): one per person whatever Canlı ayarlar' old bond_max_cift says.
export const maxOf = (kind, s = live()) => (kind === 'cift' ? 1 : kind === 'kanka' ? s.bondMaxKanka : FAMILY_KINDS.has(kind) ? s.bondMaxKin : KINDS[kind].max);
/** People asked about at once by /api/bonds/among (a room's mics and Balkon). */
const AMONG_MAX = 80;
/** The level of the chat bubble (REWARDS 'balon'): among's partner-anywhere bonds; the index 099 bonds_top_* has it. */
const BUBBLE = rewardLevel('balon');
/** A profile's bonds a page. */
const PAGE = 50;
/** A room's announcement of a bond gift has an id of its own, far from any gift_events row's (the phones drop repeats by it). */
const ROOM_EVENT_BASE = 9_000_000_000_000;
const voiceRoom = (room) => /^(?:oda-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(typeof room === 'string' ? room : '')?.[1] ?? null;

/** The bond gift of `kind` as it is now: { id, name, price } (the panel's name and price, else the app's). */
export function bondGift(kind) {
  const g = builtinGift(`bag-${kind}`);
  return { id: `bag-${kind}`, name: g?.name ?? KINDS[kind].gift, price: g?.price ?? KINDS[kind].price };
}
const kindOfGift = (id) => {
  const m = typeof id === 'string' ? /^bag-([a-z]+)$/.exec(id) : null;
  return m && Object.hasOwn(KINDS, m[1]) ? m[1] : null;
};

/**
 * POST /api/gifts/send's bond gift (custom-gifts.mjs giftOf leaves them out): the gift as giftOf would give it, with
 * `bond` its kind; undefined for any other id. Whether the two have that bond is checkBondGift's, in the transaction.
 * Bağ Yüzüğü (Çift) is on no shelf (catalog.mjs has no bag-cift): it goes at the app's name and price, as its request
 * and its accept's gift_events row always did.
 */
export function bondGiftOf(id) {
  const kind = kindOfGift(id);
  if (!kind) return undefined;
  const g = builtinGift(id);
  const { name, price } = bondGift(kind);
  return { id, name, emoji: g?.emoji ?? '💍', price, cat: g?.cat ?? 'family', minSvip: 0, builtin: true, bond: kind };
}

/**
 * In the gift's transaction, after its accounts are locked and its ref claimed (a retry of a send that went through
 * gets its replay): the two must have an active bond of this kind. Their active bonds are held FOR SHARE, so an end
 * waits for the gift and the gift's points go to bonds that were there. Partners (Çift) have no family bond beside
 * their relationship: a family bond's gift between them hears it (`bond_kind`).
 */
export async function checkBondGift(c, sender, recipient, kind) {
  const r = await c.query(`SELECT kind FROM bonds WHERE ${PAIR} AND status = 'active' ORDER BY id FOR SHARE`, [sender, recipient]);
  if (r.rows.some((x) => x.kind === kind)) return;
  if (r.rows.some((x) => x.kind === 'cift')) throw Object.assign(new HttpError(409, `Aranızda ${KINDS.cift.label} bağı var`), { extra: { code: 'bond_kind', kind: 'cift' } });
  throw Object.assign(new HttpError(409, `Aranızda ${KINDS[kind].label} bağı yok: bu hediye önce bağ isteği olarak gider`), { extra: { code: 'bond_needed', kind } });
}

/** GET /api/catalog `bonds`: Bağlar's numbers as Canlı ayarlar has them (an older app reads the first four). */
export function bondCatalog(s = live()) {
  const n = bondNumbers(s);
  return {
    answerDays: s.bondAnswerDays,
    cooldownDays: s.bondCooldownDays,
    talkDaily: s.bondTalkDaily,
    max: Object.fromEntries(Object.keys(KINDS).map((k) => [k, maxOf(k, s)])),
    // Yakında (custom-gifts.mjs giftSoon): the kinds whose bond can't be asked for now (a newer app greys them).
    soon: Object.keys(KINDS).filter((k) => giftSoon(`bag-${k}`)),
    levels: n.levels,
    dropPct: n.dropPct,
    dropFlat: n.dropFlat,
    idleEndDays: n.idleEndDays,
    idleWarnDays: n.idleWarnDays,
  };
}

const SELECT = `SELECT x.*, ua.name AS a_name, ua.avatar_url AS a_avatar, ub.name AS b_name, ub.avatar_url AS b_avatar,
                       EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id) AS rel,
                       coalesce((SELECT bool_and(p.show_level) FROM relationship_prefs p WHERE p.user_id IN (x.a, x.b)), true) AS rel_show_level
                  FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b`;
/**
 * Someone else's view of a bond (GET /api/bonds?user=, POST /api/bonds/among): left out when either side hid their
 * bonds or, for a relationship, either partner turned off "Profilde ilişkimi göster" (spec §11: one partner hiding it
 * hides it on both profiles). `viewer`: the parameter holding who asks (a bond they are in always shows).
 */
const SHOWN_TO = (viewer) => `(${viewer} IN (x.a, x.b) OR (NOT ua.bonds_hidden AND NOT ub.bonds_hidden
  AND NOT (x.kind = 'cift' AND EXISTS (SELECT 1 FROM relationship_prefs p WHERE p.user_id IN (x.a, x.b) AND NOT p.show_profile))))`;

const TODAY = "(now() AT TIME ZONE 'Europe/Istanbul')::date";
const QUIET = `${TODAY} - x.gift_day AS quiet`;
/** SQL: the bonds between the two people in $1 and $2, whoever asked. */
const PAIR = 'pair_lo = LEAST($1::uuid, $2::uuid) AND pair_hi = GREATEST($1::uuid, $2::uuid)';
/**
 * SQL: the pair's active bonds, held in id order. Two people may have several (one of each kind), and a gift, a
 * message and a block hold them all at once: one order for all of them, so none waits for the other in a circle.
 */
const PAIR_ACTIVE = `SELECT id FROM bonds WHERE ${PAIR} AND status = 'active' ORDER BY id FOR NO KEY UPDATE`;
/**
 * SQL: which bond of two people comes first (the owners' rule, 23 Dec 2026: "en çok seviyesi olan"): the highest; of two
 * equal ones the one with more points, then the older. The room's mark, a gift's points and the lists all go by it.
 */
const HIGHEST = (x = '') => `(${x}kind = 'cift') DESC, ${scoreSql(x)} DESC, ${x}accepted_at, ${x}id`;
/** Pending requests listed each way (newest first). */
const REQUESTS_MAX = 200;

/** Whether the app asked for the real points (?lv=20). */
const realPoints = (url) => url?.searchParams.get('lv') === '20';

/**
 * A bond as `me` sees it: the other person is the partner. `n`: Bağlar's numbers now (bondNumbers). `viewer`: who
 * asked (another person's list: GET /api/bonds?user=); the quiet days, which tell when the two last sent each other a
 * gift (a chat's or a profile's too), only go to one of the two. `real`: the app sent ?lv=20 (else oldAppPoints).
 */
function out(b, me, { n = bondNumbers(), viewer = me, real = false } = {}) {
  const mine = b.a === me;
  const score = scoreOf(b);
  const level = levelOf(score, n.levels);
  const points = real ? { score, nextLevelAt: n.levels[level] ?? null } : oldAppPoints(score, level, n.levels);
  // A Çift bond never drops nor ends by itself (151): no quiet days, so no app warns of an end.
  const quiet = b.kind !== 'cift' && b.status === 'active' && b.quiet !== null && b.quiet !== undefined && (viewer === b.a || viewer === b.b) ? Number(b.quiet) : null;
  return {
    id: Number(b.id),
    kind: b.kind,
    label: KINDS[b.kind].label,
    status: b.status,
    requester: mine,
    partner: mine ? { id: b.b, name: b.b_name, avatarUrl: b.b_avatar ?? null } : { id: b.a, name: b.a_name, avatarUrl: b.a_avatar ?? null },
    price: Number(b.held_coins),
    score: points.score,
    level,
    nextLevelAt: points.nextLevelAt,
    createdAt: b.created_at,
    expiresAt: b.expires_at,
    since: b.accepted_at,
    // Days since either sent the other a gift, and the days left before such a quiet bond ends (null: it never does).
    quietDays: quiet,
    endsInDays: quiet !== null && n.idleEndDays > 0 ? Math.max(0, n.idleEndDays + 1 - quiet) : null,
    // İlişki (a newer app reads these; an older one ignores them): whether this Çift bond is the two's relationship,
    // and the proposal's gift and note (its two people only).
    ...(b.kind === 'cift'
      ? {
          relationship: b.rel === true,
          // The relationship's Kalp Seviyesi (relationship-xp.mjs): a newer app shows only it for a relationship, never
          // the bond's own level. Its two people get the İDP too; others the level alone, null when either partner
          // turned off "Seviyeyi göster" (spec §11).
          ...(b.rel === true
            ? viewer === b.a || viewer === b.b
              ? { heartLevel: b.heart_level ?? 1, xp: Number(b.xp ?? 0) }
              : { heartLevel: b.rel_show_level === false ? null : (b.heart_level ?? 1) }
            : {}),
          proposalGift: b.proposal_gift === 'free' ? { id: 'free', name: 'İlk Bağ' } : { id: b.proposal_gift ?? 'bag-cift', name: giftNameOf(b.proposal_gift ?? 'bag-cift') ?? 'Bağ hediyesi' },
          ...(viewer === b.a || viewer === b.b ? { note: b.proposal_note ?? null } : {}),
        }
      : {}),
  };
}

async function bondRow(c, id, lock = false) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'Geçersiz bağ');
  const r = await c.query(`SELECT * FROM bonds WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!r.rowCount) throw new HttpError(404, 'Bağ bulunamadı');
  return r.rows[0];
}
const view = async (id, me, real = false) => out((await db.query(`${SELECT.replace('SELECT x.*', `SELECT x.*, ${QUIET}`)} WHERE x.id = $1`, [id])).rows[0], me, { real });

/** Active bonds of `kind` someone has, plus (for the requester) their own pending requests of it. */
async function countKind(c, user, kind, withPending) {
  const r = await c.query(
    `SELECT count(*) AS n FROM bonds WHERE kind = $2 AND ((status = 'active' AND (a = $1 OR b = $1)) OR ($3 AND status = 'pending' AND a = $1))`,
    [user, kind, withPending],
  );
  return Number(r.rows[0].n);
}

/**
 * Puts a pending bond's coins back on the requester's lots (`lots`: all it holds, or the part a store refund left)
 * and ends it. The requester's row and the bond must be locked.
 */
async function refund(c, bond, status, reason, lots = Array.isArray(bond.held_lots) ? bond.held_lots : [], why = null) {
  for (const p of lots) if (p.lot) await c.query('UPDATE coin_lots SET remaining = LEAST(amount, remaining + $2) WHERE id = $1', [p.lot, p.amount]);
  const coins = lots.reduce((n, p) => n + Number(p.amount), 0);
  // No channel: the coins come back, none are created, so the finance panel has nothing to record. The bond's own
  // refs have a ':', which no request's ref may (core.mjs REF): nobody can take them first and block the bond
  // (they were `bond-{id}`, `bond-{id}-in` and `bond-{id}-iade`).
  if (coins > 0) await move(c, bond.a, 'coin', coins, reason, `bond:${bond.id}:iade`, bond.b, { detail: { bond: Number(bond.id), lots } });
  await c.query('UPDATE bonds SET status = $2, ended_at = now(), end_reason = $3 WHERE id = $1', [bond.id, status, why]);
}

/**
 * A store refund (jeton.mjs refundPurchase) of coins that pending bonds hold: each such bond ends as withdrawn,
 * its coins from the refunded lots (`lotIds`) go with the purchase, and the rest goes back to the requester. So
 * the refunded coins neither come back later nor become the other person's diamonds. The requesters' rows are
 * locked (they own the lots). Returns the coins that went with the purchase.
 */
export async function voidRefundedBonds(c, lotIds) {
  if (!lotIds.length) return 0;
  const refunded = new Set(lotIds.map(Number));
  const r = await c.query(
    `SELECT * FROM bonds WHERE status = 'pending'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(held_lots) p WHERE (p->>'lot')::bigint = ANY($1::bigint[]))
      ORDER BY id FOR UPDATE`,
    [[...refunded]],
  );
  let gone = 0;
  for (const bond of r.rows) {
    const parts = Array.isArray(bond.held_lots) ? bond.held_lots : [];
    const keep = parts.filter((p) => !(p.lot && refunded.has(Number(p.lot))));
    gone += Number(bond.held_coins) - keep.reduce((n, p) => n + Number(p.amount), 0);
    // Told by the bond sweep (bond-life.mjs tellStatus) once this refund's transaction is committed.
    await refund(c, bond, 'withdrawn', `Bağ isteği iadesi: ${KINDS[bond.kind]?.label ?? 'Bağ'} (satın alma iade edildi)`, keep, 'refund');
  }
  return gone;
}

/**
 * A management load taken back (jeton.mjs POST /api/admin/jeton/reverse) while `requester`'s pending bonds hold coins of
 * its lots (`lotIds`): each such bond ends as withdrawn by staff (end_reason 'staff') and all its coins go back on the
 * requester's lots, where the take-back then finds the load's part; the rest stays theirs. So the load's coins can
 * neither come back after the take-back (it runs once) nor become the other person's diamonds. Both people's rows must
 * be locked (the refund row names the other one). Returns each bond ended: { id, coins: what it held of `lotIds` }.
 */
export async function withdrawLoadBonds(c, requester, lotIds) {
  if (!lotIds.length) return [];
  const load = new Set(lotIds.map(Number));
  const r = await c.query(
    `SELECT * FROM bonds WHERE a = $1 AND status = 'pending'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(held_lots) p WHERE (p->>'lot')::bigint = ANY($2::bigint[]))
      ORDER BY id FOR UPDATE`,
    [requester, [...load]],
  );
  const out = [];
  for (const bond of r.rows) {
    const parts = Array.isArray(bond.held_lots) ? bond.held_lots : [];
    out.push({ id: Number(bond.id), coins: parts.filter((p) => p.lot && load.has(Number(p.lot))).reduce((n, p) => n + Number(p.amount), 0) });
    await refund(c, bond, 'withdrawn', `Bağ isteği iadesi: ${KINDS[bond.kind]?.label ?? 'Bağ'} (yanlış yükleme geri alındı)`, undefined, 'staff');
  }
  return out;
}

/**
 * Inside POST /api/block's transaction (social.mjs), after its blocks row: the two's active bonds end (end_reason
 * 'block', ended_by the blocker), told to nobody (a block is never told, and the blocker's own notice would name the
 * other) and with no wait before a new bond once they unblock each other. A pending request stays: it can't be
 * accepted while they block, and goes back to its sender when its days run out. ended_by's key check needs the
 * blocker's row, which the blocks row's own check holds already: nothing more is waited for. → how many ended.
 */
export async function endBondOnBlock(c, blocker, blocked) {
  const r = await c.query(
    `WITH held AS (${PAIR_ACTIVE})
     UPDATE bonds x SET status = 'ended', ended_at = now(), ended_by = $1, end_reason = 'block', told_status = 'ended' FROM held WHERE x.id = held.id`,
    [blocker, blocked],
  );
  return r.rowCount;
}

/** Locks the two accounts in id order (no deadlock when both act at once), then the bond. */
async function lockPair(c, bondId) {
  const peek = await bondRow(c, bondId);
  await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[peek.a, peek.b]]);
  return bondRow(c, bondId, true);
}

/**
 * SQL (a WITH's first parts): the pair's active bonds held (in id order), then `line`: each with its points (`score`),
 * its place (`n`, HIGHEST) and `room`, the coins it still takes to the last level (`top`: that level's points).
 * `only`: a parameter with one kind (null: every kind).
 */
const lineSql = (top, only) => `held AS (SELECT * FROM bonds WHERE ${PAIR} AND status = 'active' ORDER BY id FOR NO KEY UPDATE),
     line AS (
       SELECT id, ${scoreSql()} AS score, talk_day, talk_today,
              greatest(0, (${top}::bigint - talk_points + points_lost) * 100 - gift_coins) AS room,
              row_number() OVER (ORDER BY ${HIGHEST()}) AS n
         FROM held WHERE ${only}::text IS NULL OR kind = ${only})`;

/**
 * Inside a gift's transaction: coins spent on a bonded partner raise one bond of the two, the highest (lineSql). Coins
 * it has no more room for at the last level go on to the next one, and what all of them together can't take stays on the
 * highest: none is lost, none counts twice. A bond's own gift (`kind`: Kanka Kilidi) raises that bond only. Today is a
 * gift day (no drop tonight) for the bonds that got coins and for a full one the gift passed; the others drop. A level
 * a bond reaches is told a moment later, after the commit (bond-life.mjs). Between two partners (İlişki) the gift also
 * queues its İDP (relationship-xp.mjs; `giftEvent`: the gift_events row).
 */
export async function addBondCoins(c, sender, recipient, total, giftEvent = null, kind = null) {
  const { levels } = bondNumbers();
  const r = await c.query(
    `WITH ${lineSql('$5', '$6')},
     pour AS (
       SELECT id, room,
              greatest(0, least(room, $3::bigint - coalesce(sum(room) OVER (ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)))
                + CASE WHEN n = 1 THEN greatest(0, $3::bigint - sum(room) OVER ()) ELSE 0 END AS coins
         FROM line)
     UPDATE bonds x SET gift_coins = x.gift_coins + p.coins::bigint, gift_day = ${TODAY},
            level = ${levelSql('greatest(0, (x.gift_coins + p.coins::bigint) / 100 + x.talk_points - x.points_lost)', '$4')}
       FROM pour p WHERE x.id = p.id AND (p.coins > 0 OR p.room = 0)
     RETURNING x.id, x.level <> x.level_said AS news, x.kind`,
    [sender, recipient, total, levels, levels.at(-1), kind],
  );
  for (const x of r.rows) if (x.news) levelsSoon(Number(x.id));
  if (r.rows.some((x) => x.kind === 'cift')) await giftXp(c, sender, recipient, total, giftEvent);
}

/**
 * After a direct message: an answer to the other's last message is 1 point for one bond of the two, as a gift's: the
 * highest that isn't full (all full: the highest). 10 a day for the two of them together (Turkey's calendar).
 */
export async function bondTalk(sender, recipient, messageId) {
  const bond = await db.query(`SELECT 1 FROM bonds WHERE ${PAIR} AND status = 'active' LIMIT 1`, [sender, recipient]);
  if (!bond.rowCount) return;
  const prev = await db.query(
    `SELECT sender FROM messages WHERE LEAST(sender, recipient) = LEAST($1::uuid, $2::uuid) AND GREATEST(sender, recipient) = GREATEST($1::uuid, $2::uuid) AND id < $3 AND source NOT IN ('call', 'ready') ORDER BY id DESC LIMIT 1`,
    [sender, recipient, messageId],
  );
  if (prev.rows[0]?.sender !== recipient) return;
  const daily = live().bondTalkDaily;
  if (!(daily > 0)) return;
  const { levels } = bondNumbers();
  // Talk points never stop the nightly drop (gift_day stays).
  const r = await db.query(
    `WITH ${lineSql('$5', '$6')},
     pick AS (
       SELECT id FROM line
        WHERE (SELECT coalesce(sum(talk_today) FILTER (WHERE talk_day = ${TODAY}), 0) FROM line) < $3::int
        ORDER BY (score >= $5::bigint), n LIMIT 1)
     UPDATE bonds x SET talk_points = x.talk_points + 1,
            talk_today = CASE WHEN x.talk_day = ${TODAY} THEN x.talk_today + 1 ELSE 1 END,
            talk_day = ${TODAY},
            level = ${levelSql('greatest(0, x.gift_coins / 100 + x.talk_points + 1 - x.points_lost)', '$4')}
       FROM pick WHERE x.id = pick.id
     RETURNING x.id, x.level <> x.level_said AS news`,
    [sender, recipient, daily, levels, levels.at(-1), null],
  );
  for (const x of r.rows) if (x.news) levelsSoon(Number(x.id));
}

/**
 * Requests nobody answered in time (Canlı ayarlar bond_answer_days, fixed on each when sent) (or whose recipient
 * deleted the account) go back to the requester; bonds with a deleted account end; then the nightly drop and the quiet
 * end (once a Türkiye day), the warnings before it, and the notices nobody got yet (bond-life.mjs). Returns how many
 * requests and bonds ended here.
 */
let sweeping = false;
export async function sweepBonds() {
  if (sweeping) return 0;
  sweeping = true;
  try {
    const n = await expireBonds();
    await runBondDecay();
    // Each in pages until none is left: a night's drops and ends can leave tens of thousands to tell, and a page
    // per sweep (5 minutes) would tell the last of them hours later.
    while ((await warnQuietBonds()) >= 500);
    while ((await tellStatus()) >= 200);
    while ((await tellLevels()) >= 200);
    while ((await tellRelIntros()) >= 200);
    return n;
  } finally {
    sweeping = false;
  }
}
async function expireBonds() {
  const due = await db.query(
    `SELECT x.id FROM bonds x JOIN users ub ON ub.id = x.b
      WHERE x.status = 'pending' AND (x.expires_at <= now() OR (ub.deleted_at IS NOT NULL AND ub.erase_at IS NULL)) ORDER BY x.id LIMIT 200`,
  );
  let n = 0;
  for (const { id } of due.rows) {
    await tx(async (c) => {
      const b = await lockPair(c, Number(id));
      if (b.status !== 'pending') return;
      await refund(c, b, 'expired', `Bağ isteği iadesi: ${KINDS[b.kind].label} (cevap gelmedi)`);
      n++;
    });
  }
  // An erased account's bonds end; one that waits to be erased may still come back (account-wait.mjs).
  const gone = await db.query(
    `UPDATE bonds x SET status = 'ended', ended_at = now(), end_reason = 'gone' FROM users u
      WHERE x.status = 'active' AND u.id IN (x.a, x.b) AND u.deleted_at IS NOT NULL AND u.erase_at IS NULL RETURNING x.id`,
  );
  return n + gone.rowCount;
}

/**
 * After a relationship began (`keep`: its bond): every other proposal to or from either partner closes as withdrawn
 * ('taken'), its coins back to their sender, each in its own transaction (the two accounts, then the bond, as every
 * route locks them). Told by tellStatus; a crash leaves the rest to expire on their own (each still refunds).
 */
export async function closeTaken(users, keep) {
  const r = await db.query(`SELECT id FROM bonds WHERE kind = 'cift' AND status = 'pending' AND id <> $2 AND (a = ANY($1::uuid[]) OR b = ANY($1::uuid[])) ORDER BY id`, [users, keep]);
  for (const { id } of r.rows) {
    try {
      await tx(async (c) => {
        const b = await lockPair(c, Number(id));
        if (b.status !== 'pending') return;
        await refund(c, b, 'withdrawn', 'İlişki teklifi iadesi (teklif kapandı)', undefined, 'taken');
      });
      await tellStatus(Number(id));
    } catch (e) {
      console.error('relationship close', e.message);
    }
  }
}

let timer = null;
export function startBondSweep() {
  if (timer) return;
  const run = () => sweepBonds().catch((e) => console.error('bond sweep', e.message));
  const every = Number(env.BOND_SWEEP_MS);
  // Every 5 minutes by default: the nightly drop is worked out soon after Türkiye's midnight (a gift sent before it
  // counts as the day before's, as Koruma's), and a store refund's void is told within minutes.
  timer = setInterval(run, Number.isFinite(every) && every >= 100 ? every : 5 * 60_000);
  timer.unref();
  run();
}
export function stopBondSweep() {
  clearInterval(timer);
  timer = null;
}

export const bondRoutes = {
  async 'GET /api/bonds/info'() {
    return { kinds: Object.entries(KINDS).map(([id, k]) => ({ id, ...k, gift: bondGift(id).name, price: bondGift(id).price, max: maxOf(id) })), levels: bondNumbers().levels, rewards: REWARDS };
  },

  async 'GET /api/bonds'(req, url) {
    const me = await auth(req);
    const who = url.searchParams.get('user') ? userId(url.searchParams.get('user')) : me.id;
    let hidden = who === me.id ? !!me.bonds_hidden : false;
    if (who !== me.id) {
      const u = await db.query('SELECT bonds_hidden FROM users WHERE id = $1 AND deleted_at IS NULL', [who]);
      if (!u.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
      hidden = !!u.rows[0].bonds_hidden;
    }
    // Hidden from others: a viewer still sees their own bond with this person (and so no "Bağ kur"), nothing else.
    const onlyMine = who !== me.id && hidden;
    // 50 a page (bonds are practically unlimited now): Çift first, then the most points. An older app reads the first.
    const offset = int(Number(url.searchParams.get('offset') ?? 0), 0, 1_000_000) ?? 0;
    const r = await db.query(
      `${SELECT.replace('SELECT x.*', `SELECT x.*, ${QUIET}, count(*) OVER () AS total`)}
        WHERE x.status = 'active' AND (x.a = $1 OR x.b = $1) AND ua.deleted_at IS NULL AND ub.deleted_at IS NULL
          AND (NOT $2 OR $3 IN (x.a, x.b)) AND ${SHOWN_TO('$3')}
        ORDER BY ${HIGHEST('x.')} LIMIT ${PAGE} OFFSET $4`,
      [who, onlyMine, me.id, offset],
    );
    const n = bondNumbers();
    const total = Number(r.rows[0]?.total ?? 0);
    const real = realPoints(url);
    // On someone's profile, my own bonds with them apart (first page): they may be past its first 50.
    const mine =
      who === me.id || offset
        ? null
        : (
            await db.query(
              `${SELECT.replace('SELECT x.*', `SELECT x.*, ${QUIET}`)} WHERE ${PAIR.replace(/pair_/g, 'x.pair_')} AND x.status = 'active' ORDER BY ${HIGHEST('x.')}`,
              [me.id, who],
            )
          ).rows.map((b) => out(b, who, { n, viewer: me.id, real }));
    return { hidden, bonds: r.rows.map((b) => out(b, who, { n, viewer: me.id, real })), ...(mine ? { mine } : {}), total, next: offset + r.rowCount < total ? offset + r.rowCount : null };
  },

  async 'GET /api/bonds/requests'(req, url) {
    const me = await auth(req);
    // Each way on its own: however many I sent, those waiting for my answer are not cut off.
    const real = realPoints(url);
    const side = async (col) => (await db.query(`${SELECT} WHERE x.status = 'pending' AND x.${col} = $1 AND x.expires_at > now() ORDER BY x.id DESC LIMIT ${REQUESTS_MAX}`, [me.id])).rows.map((b) => out(b, me.id, { real }));
    const [incoming, outgoing] = await Promise.all([side('b'), side('a')]);
    return { incoming, outgoing };
  },

  async 'POST /api/bonds/request'(req, url) {
    const me = await auth(req);
    limit(`bondreq:${me.id}`, 30, 'Çok fazla istek, biraz bekle');
    const b = await readJson(req);
    const kind = typeof b.kind === 'string' && Object.hasOwn(KINDS, b.kind) ? b.kind : null;
    if (!kind) throw new HttpError(400, 'Geçersiz bağ türü');
    const k = KINDS[kind];
    const to = userId(b.to, 'kişi');
    if (to === me.id) throw new HttpError(400, 'Kendinle bağ kuramazsın');
    const shown = b.price ?? null;
    if (shown !== null && !(Number.isSafeInteger(shown) && shown >= 0)) throw new HttpError(400, 'Geçersiz fiyat');
    let gift = bondGift(kind);
    // İlişki: the proposal's note is checked before anything is held (a contact detail in it is refused and counted).
    const rel = kind === 'cift' ? relRules() : null;
    const note = rel ? await proposalNote(b.note, me, rel) : null;
    let pick = null;
    const res = await once(me.id, 'coin', b.ref, async (c) => {
      const locked = await c.query('SELECT id, name, birth_date, created_at FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [[me.id, to]]);
      if (locked.rowCount < 2) throw new HttpError(404, 'Kullanıcı bulunamadı');
      await claimRef(c, me.id, 'coin', b.ref);
      // A free proposal (İlk Bağ) writes no ledger row: its own row is the claim.
      if ((await c.query('SELECT 1 FROM bonds WHERE a = $1 AND ref = $2', [me.id, b.ref])).rowCount) throw Object.assign(new Error('replay'), { code: '23505' });
      // After the ref claim: a retry of a request that went through gets its replay even if the price moved, a block
      // came or İlişki was switched off since. The block is read on this connection, under both accounts' locks: a
      // block that commits after this read waits for them (social.mjs) and finds the request pending, as one before it.
      if (await blockedBetween(me.id, to, c)) throw new HttpError(403, 'Bu kişiyle bağ kuramazsın');
      // Acil durum › İlişki (Faz 6): no new relationship proposal while it is off (answering a waiting one stays open).
      if (rel) assertOn('iliski');
      if (rel) {
        // İlişki: the gift the proposal goes with (relationship-core.mjs proposalPick), its price as the phone showed.
        pick = proposalPick(b, shown, rel);
        gift = { id: pick.id, name: pick.name, price: pick.price };
      } else {
        gift = bondGift(kind);
        checkShownPrice(gift, shown);
        // Yakında (custom-gifts.mjs giftSoon): its gift waits on the shelf, and so does the bond.
        if (giftSoon(gift.id)) throw Object.assign(new HttpError(409, `${k.label} bağı yakında açılacak`), { extra: { code: 'soon' } });
      }
      const set = live();
      const open = await c.query(`SELECT status, kind FROM bonds WHERE ${PAIR} AND status IN ('pending', 'active')`, [me.id, to]);
      // Two people may have every family kind with each other, each once (owners, 23 Dec 2026). A relationship stands
      // alone between them: one waiting or running leaves no family bond to ask for, and no proposal goes while any
      // request waits. It may be proposed beside a Kardeş/Kanka… bond (those close on accept, decision 9).
      const waiting = open.rows.filter((x) => x.status === 'pending');
      if (rel ? waiting.length : waiting.some((x) => x.kind === 'cift')) throw new HttpError(409, 'Bu kişiyle bekleyen bir bağ isteği var');
      if (waiting.some((x) => x.kind === kind)) throw new HttpError(409, `Bu kişiyle bekleyen bir ${k.label} bağı isteği var`);
      const active = open.rows.filter((x) => x.status === 'active').map((x) => x.kind);
      const have = active.includes('cift') ? 'cift' : !rel && active.includes(kind) ? kind : null;
      if (have) {
        // The same kind again is a gift now (POST /api/gifts/send); an older app (it sends no price) can't send it so,
        // and is told to update.
        const again = have === kind && shown === null ? '. Bağ hediyesini yeniden göndermek için uygulamayı güncelle' : '';
        throw Object.assign(new HttpError(409, `Aranızda ${KINDS[have].label} bağı var${again}`), { extra: { code: 'bond_active', kind: have } });
      }
      // A bond that ended by itself (no gift for days), with a block (unblocked since) or by staff leaves no wait; one that a
      // person ended does: for its own kind (a proposal: after any bond of the two, as before).
      const recent = await c.query(
        `SELECT 1 FROM bonds WHERE ${PAIR} AND status = 'ended' AND ($4::text IS NULL OR kind = $4)
            AND coalesce(end_reason, '') NOT IN ('idle', 'block', 'staff') AND ended_at > now() - make_interval(days => $3::int)`,
        [me.id, to, set.bondCooldownDays, rel ? null : kind],
      );
      if (recent.rowCount) {
        const days = set.bondCooldownDays;
        throw new HttpError(409, rel ? `Bu kişiyle bağın yakın zamanda bitti; ${days} gün sonra yeniden kurabilirsin` : `Bu kişiyle ${k.label} bağın yakın zamanda bitti; ${days} gün sonra yeniden kurabilirsin`);
      }
      const pending = await c.query(`SELECT count(*) AS n FROM bonds WHERE a = $1 AND status = 'pending'`, [me.id]);
      if (Number(pending.rows[0].n) >= set.bondPendingMax) throw new HttpError(409, `Aynı anda en fazla ${set.bondPendingMax} bekleyen isteğin olabilir`);
      if (rel) {
        // İlişki: nobody in a relationship, one proposal out, adults, the last refusal old enough (relationship-core.mjs).
        await checkProposal(c, me, to, new Map(locked.rows.map((u) => [u.id, u])), rel);
      } else {
        const max = maxOf(kind, set);
        if ((await countKind(c, me.id, kind, true)) >= max) throw new HttpError(409, max === 1 ? `Zaten bir ${k.label} bağın var` : `En fazla ${max} ${k.label} bağın olabilir`);
        if ((await countKind(c, to, kind, false)) >= max) throw new HttpError(409, `Bu kişinin ${k.label} bağları dolu`);
      }
      // A free proposal (İlk Bağ) holds nothing.
      const parts = gift.price > 0 ? await spendCoins(c, me.id, gift.price, rel ? `İlişki teklifi (${gift.name})` : `Bağ isteği: ${k.label} (${gift.name})`, b.ref, to, { detail: { bondKind: kind, ...(rel ? { gift: gift.id } : {}) } }) : [];
      await c.query(
        `INSERT INTO bonds (a, b, pair_lo, pair_hi, kind, held_coins, held_lots, ref, expires_at, proposal_gift, proposal_note, room)
         VALUES ($1, $2, LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid), $3, $4, $5, $6,
                 now() + CASE WHEN $3 = 'cift' THEN make_interval(hours => $8::int) ELSE make_interval(days => $7::int) END, $9, $10, $11)`,
        [me.id, to, kind, gift.price, JSON.stringify(parts), b.ref, set.bondAnswerDays, rel?.relAnswerHours ?? 24, pick?.stored ?? null, note, voiceRoom(b.room)],
      );
    });
    const row = await db.query('SELECT id FROM bonds WHERE a = $1 AND ref = $2', [me.id, b.ref]);
    // A copy of the same request raced another request to the same person: nothing was taken.
    if (!row.rowCount) throw new HttpError(409, 'Bu kişiyle bekleyen bir bağ isteği var');
    const bond = await view(Number(row.rows[0].id), me.id, realPoints(url));
    if (!res.replay)
      notify([to], rel ? { title: 'İlişki teklifi', body: `${me.name} sana ilişki teklif etti 💗`, data: { type: 'bond', id: bond.id } } : { title: 'Bağ isteği', body: `${me.name} seninle ${k.label} bağı kurmak istiyor`, data: { type: 'bond', id: bond.id } });
    if (!res.replay) await tellStatus(bond.id);
    // From a room's Aile ve Dost shelf: the room sees the gift go, best effort.
    // A free proposal shows no gift in the room.
    const room = res.replay || !(bond.price > 0) ? null : voiceRoom(b.room);
    const roomGift = kind === 'cift' ? (bond.proposalGift?.id ?? 'bag-cift') : `bag-${kind}`;
    if (room) void roomPacket(`oda-${room}`, { type: 'gift', giftId: roomGift, count: 1, from: me.id, to, eventId: ROOM_EVENT_BASE + bond.id }).catch(() => {});
    return { ...res, bond };
  },

  async 'POST /api/bonds/respond'(req, url) {
    const me = await auth(req);
    const body = await readJson(req);
    const id = int(body.id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz bağ');
    const accept = body.accept === true;
    // What the room it was sent from took of its gift (room-gift.mjs).
    let inRoom = null;
    const result = await tx(async (c) => {
      const b = await lockPair(c, id);
      if (b.b !== me.id) throw new HttpError(403, 'Bu istek sana gelmedi');
      if (b.status !== 'pending') throw new HttpError(409, 'Bu istek artık geçerli değil');
      const k = KINDS[b.kind];
      if (b.expires_at <= new Date()) {
        await refund(c, b, 'expired', `Bağ isteği iadesi: ${k.label} (cevap gelmedi)`);
        return 'expired';
      }
      if (!accept) {
        await refund(c, b, 'refused', `Bağ isteği iadesi: ${k.label} (kabul edilmedi)`);
        return 'refused';
      }
      // On this transaction's own connection: it holds both accounts' locks (see blockedBetween).
      if (await blockedBetween(b.a, b.b, c)) throw new HttpError(403, 'Bu kişiyle bağ kuramazsın');
      const alive = await c.query('SELECT count(*) AS n FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL', [[b.a, b.b]]);
      if (Number(alive.rows[0].n) < 2) throw new HttpError(404, 'Kullanıcı bulunamadı');
      // Room may have filled since the request: mine, or theirs from another bond accepted meanwhile. A relationship:
      // neither may have started one meanwhile (the database holds it too, relationship_members).
      if (b.kind === 'cift') await checkAccept(c, b);
      else {
        const max = maxOf(b.kind);
        if ((await countKind(c, me.id, b.kind, false)) >= max) throw new HttpError(409, `${k.label} bağların dolu; önce birini bitir`);
        if ((await countKind(c, b.a, b.kind, false)) >= max) throw new HttpError(409, `İsteği gönderenin ${k.label} bağları dolu`);
      }
      const total = Number(b.held_coins);
      const ref = `bond:${b.id}`;
      // A free proposal (İlk Bağ) pays nothing; a paid one pays its own gift (a proposal gift of the panel, or bag-cift).
      const giftId = b.kind === 'cift' ? (b.proposal_gift ?? 'bag-cift') : `bag-${b.kind}`;
      if (total > 0) {
        const room = await roomOfRequest(c, b.room, b.a);
        const g = await c.query(
          `INSERT INTO gift_events (sender, recipient, gift_id, count, unit_price, total, room, ref) VALUES ($1, $2, $3, 1, $4, $4, $5, $6)
           RETURNING id, (extract(epoch FROM created_at) * 1000000)::bigint AS at_us`,
          [b.a, b.b, giftId, total, room, ref],
        );
        const giftEvent = Number(g.rows[0].id);
        const label = b.kind === 'cift' ? `${giftNameOf(giftId) ?? k.gift} (ilişki teklifi)` : `${bondGift(b.kind).name} (${k.label} bağı)`;
        await giftDiamonds(c, { sender: b.a, recipient: b.b, parts: b.held_lots, total, label, ref, giftEvent });
        inRoom = await countRoomGift(c, { roomId: room, eventId: giftEvent, at: Number(g.rows[0].at_us), sender: b.a, recipient: b.b, total });
        await recordIncome(c, b.b, 'gift', `gift:${giftEvent}`, total);
      }
      if (b.kind === 'cift') await startRelationship(c, b);
      // The accept day is a gift day (no drop tonight); the level it starts at is no news.
      const level = levelOf(Math.floor(total / 100), bondNumbers().levels);
      await c.query(`UPDATE bonds SET status = 'active', accepted_at = now(), gift_coins = held_coins, gift_day = ${TODAY}, level = $2, level_said = $2 WHERE id = $1`, [b.id, level]);
      return 'active';
    });
    await tellStatus(id);
    const bond = await view(id, me.id, realPoints(url));
    if (result === 'expired') throw new HttpError(410, 'İsteğin süresi doldu, jeton gönderene döndü');
    if (inRoom) await roomGiftDone(inRoom, { id: bond.partner.id, name: bond.partner.name, avatarUrl: bond.partner.avatarUrl ?? null });
    const rel = bond.kind === 'cift';
    notify([bond.partner.id], {
      title: result === 'active' ? (rel ? 'İlişkiniz başladı 💗' : 'Bağ kuruldu') : rel ? 'İlişki teklifi' : 'Bağ isteği',
      body:
        result === 'active'
          ? rel
            ? `${me.name} ilişki teklifini kabul etti`
            : `${me.name} ${bond.label} bağı isteğini kabul etti`
          : rel
            ? `${me.name} ilişki teklifini kabul etmedi${bond.price > 0 ? '; jetonun geri döndü' : ''}`
            : `${me.name} ${bond.label} bağı isteğini kabul etmedi; jetonun geri döndü`,
      data: { type: 'bond', id },
    });
    // A relationship began: every other proposal to or from either of them closes, its coins back (spec §3).
    if (result === 'active' && rel) await closeTaken([bond.partner.id, me.id], id);
    return { bond };
  },

  async 'POST /api/bonds/withdraw'(req, url) {
    const me = await auth(req);
    const id = int((await readJson(req)).id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz bağ');
    await tx(async (c) => {
      const b = await lockPair(c, id);
      if (b.a !== me.id) throw new HttpError(403, 'Bu isteği sen göndermedin');
      if (b.status !== 'pending') throw new HttpError(409, 'Bu istek artık geçerli değil');
      await refund(c, b, 'withdrawn', `Bağ isteği iadesi: ${KINDS[b.kind].label} (geri alındı)`);
    });
    await tellStatus(id);
    return { bond: await view(id, me.id, realPoints(url)) };
  },

  async 'POST /api/bonds/end'(req, url) {
    const me = await auth(req);
    const id = int((await readJson(req)).id, 1, Number.MAX_SAFE_INTEGER);
    if (id === null) throw new HttpError(400, 'Geçersiz bağ');
    // The two accounts first, then the bond, as a gift between them locks them (lockPair): ended_by is a key to
    // users, so writing it checks my row, which a gift between us holds while it waits for this bond's row.
    await tx(async (c) => {
      const b = await lockPair(c, id);
      if (b.a !== me.id && b.b !== me.id) throw new HttpError(403, 'Bu bağ senin değil');
      if (b.status !== 'active') throw new HttpError(409, 'Bu bağ zaten bitmiş');
      await c.query(`UPDATE bonds SET status = 'ended', ended_at = now(), ended_by = $2 WHERE id = $1`, [id, me.id]);
    });
    await tellStatus(id);
    const bond = await view(id, me.id, realPoints(url));
    notify([bond.partner.id], bond.kind === 'cift' ? { title: 'İlişki bitti', body: `${me.name} ilişkinizi bitirdi`, data: { type: 'bond', id } } : { title: 'Bağ bitti', body: `${me.name} ${bond.label} bağını bitirdi`, data: { type: 'bond', id } });
    return { bond };
  },

  // İlişki: a relationship's bond says so (`relationship`) with its Kalp Seviyesi (`heartLevel`, null when either partner
// hides the level): a newer app draws the heart and its level instead of the bond's; an older one reads `level` as before.
// Room effects: the mic mark and the joint entrance need both people in the room, so every active bond between two
  // of them, the strongest first (Çift, then the most points: an app draws the first one of a pair); the chat bubble (Lv10) has the partner anywhere, so each one's best such bond (Çift first, then the
  // highest), looked up per person (its Lv10+ bonds only, bonds_top_a / _b). Nothing is cut off, however many bonds
  // each has. A bond either side hid is left out, unless I am in it.
  async 'POST /api/bonds/among'(req) {
    const me = await auth(req);
    limit(`bondamong:${me.id}`, 60);
    const body = await readJson(req);
    if (!Array.isArray(body.ids)) throw new HttpError(400, 'Geçersiz liste');
    const ids = [...new Set(body.ids)].slice(0, AMONG_MAX).map((x) => userId(x, 'kişi'));
    if (!ids.length) return { bonds: [] };
    // A relationship either partner keeps off the mics ("Mikrofon bağlantı efektini göster", spec §21) draws nothing.
    const SEEN = `ua.deleted_at IS NULL AND ub.deleted_at IS NULL AND ${SHOWN_TO('$2')}
      AND NOT (x.kind = 'cift' AND EXISTS (SELECT 1 FROM relationship_prefs p WHERE p.user_id IN (x.a, x.b) AND NOT p.mic_effect))`;
    const pairs = await db.query(
      `SELECT x.id, x.a, x.b, x.kind, x.gift_coins, x.talk_points, x.points_lost, x.heart_level,
              EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id) AS rel, coalesce((SELECT bool_and(p.show_level) FROM relationship_prefs p WHERE p.user_id IN (x.a, x.b)), true) AS rel_show_level
         FROM bonds x JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
        WHERE x.status = 'active' AND x.a = ANY($1::uuid[]) AND x.b = ANY($1::uuid[]) AND ${SEEN}
        ORDER BY ${HIGHEST('x.')}`,
      [ids, me.id],
    );
    // The stored level (kept with every write, bond-life.mjs) finds the candidates; the points decide below.
    const ACTIVE_TOP = `status = 'active' AND level >= ${BUBBLE}`;
    const top = await db.query(
      `SELECT t.* FROM unnest($1::uuid[]) p(id)
        CROSS JOIN LATERAL (
          SELECT x.id, x.a, x.b, x.kind, x.gift_coins, x.talk_points, x.points_lost, x.heart_level,
                 EXISTS (SELECT 1 FROM relationship_members m WHERE m.bond_id = x.id) AS rel, coalesce((SELECT bool_and(p.show_level) FROM relationship_prefs p WHERE p.user_id IN (x.a, x.b)), true) AS rel_show_level
            FROM (SELECT * FROM bonds WHERE a = p.id AND ${ACTIVE_TOP} UNION ALL SELECT * FROM bonds WHERE b = p.id AND ${ACTIVE_TOP}) x
            JOIN users ua ON ua.id = x.a JOIN users ub ON ub.id = x.b
           WHERE ${SEEN}
           ORDER BY (x.kind = 'cift') DESC, x.level DESC, x.id LIMIT 1) t`,
      [ids, me.id],
    );
    const levels = bondNumbers().levels;
    const seen = new Set();
    const bonds = [];
    for (const b of [...pairs.rows, ...top.rows]) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      bonds.push({
        a: b.a,
        b: b.b,
        kind: b.kind,
        level: levelOf(scoreOf(b), levels),
        ...(b.rel === true ? { relationship: true, heartLevel: b.rel_show_level === false ? null : (b.heart_level ?? 1) } : {}),
      });
    }
    return { bonds };
  },

  async 'POST /api/bonds/privacy'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    if (typeof b.hidden !== 'boolean') throw new HttpError(400, 'Geçersiz ayar');
    await db.query('UPDATE users SET bonds_hidden = $2 WHERE id = $1', [me.id, b.hidden]);
    return { hidden: b.hidden };
  },
};
