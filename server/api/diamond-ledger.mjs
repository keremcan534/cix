// Kazanç Detayları (owners, 23 Dec 2026: "günlük, haftalık, aylık… tüm faaliyetlerden gelebilecek elmas kayıtları
// süzülebilir, incelenebilir olsun"): a person's own diamond rows of the ledger, by period and by kind. Read only: nothing here
// writes, and the rows' own words (`reason`, which money rules read) stay as they are.
//
//   GET /api/ledger/diamonds?period=day|week|month&date=YYYY-MM-DD&kind=…&gift=…&before=<id>&limit=…
//       the period's rows, newest first, a page at a time; the first page also carries the whole period's totals by kind
//       and by day. With no period: only the newest rows (Gelir's preview).
//   GET /api/ledger/diamonds?period=day|week|month|all&source=room|chat|moment|profile|family|other|message_fee|voice_call|video_call|assistant
//       the rows one line of Gelir kaynakları adds up (wallet.mjs GET /api/wallet/income), and who they came from.
//   GET /api/ledger/gifts?period=…&date=…&kind=…
//       the period's gifts, one line per gift, with who sent it most.
//
// GET /api/ledger (the newest 50 rows, coins among them) stays as it is for the apps in the stores.
//
// Türkiye's day, the week from Monday and the calendar month (diamond-ledger-rules.mjs); `date` is any day of the period, today's
// without it. What isn't recognised is "Diğer", never left out: test/diamond-ledger.test.mjs lists every place that writes
// diamonds, so a new one has to be given its kind.
// Yayıncı görevleri (host-tasks.mjs) are among Bonuslar. No other task, event, family or game reward is here: those pay
// coins, never diamonds.
import { HttpError, PLAN_PER_CALL, REF, auth, db, limit } from './core.mjs';
import { DIAMOND_KINDS, GIFT_EVENT, GIFT_STARTS, KIND_SQL, PERIODS, SOURCES, giftOf, isDay, periodOf, trDay, wordsOf } from './diamond-ledger-rules.mjs';
import { luckyOn } from './lucky.mjs';

const KEYS = new Set(DIAMOND_KINDS.map((k) => k.key));
const GROUP = {
  all: null,
  in: DIAMOND_KINDS.filter((k) => k.group !== 'out').map((k) => k.key),
  out: DIAMOND_KINDS.filter((k) => k.group === 'out').map((k) => k.key),
};
const GIFT_KINDS = ['gift', 'lucky'];
const listed = (k) => k.always === true || (k.always === 'lucky' && luckyOn());

/** The period asked for, or null for none; a day that hasn't come yet (a phone with a wrong clock) is today. `also`: 'all' too. */
function periodAsked(q, also = []) {
  const period = q.get('period');
  if (period === null) return null;
  if (!PERIODS.includes(period) && !also.includes(period)) throw new HttpError(400, 'Geçersiz dönem');
  const today = trDay();
  const date = q.get('date') ?? today;
  if (!isDay(date)) throw new HttpError(400, 'Geçersiz tarih');
  return { today, ...periodOf(period, date > today || period === 'all' ? today : date) };
}

/** The kinds asked for: null for all of them. */
function kindsAsked(q, among = null) {
  const kind = q.get('kind') ?? 'all';
  const list = Object.hasOwn(GROUP, kind) ? GROUP[kind] : KEYS.has(kind) ? [kind] : undefined;
  if (list === undefined || (among && list && !list.some((k) => among.includes(k)))) throw new HttpError(400, 'Geçersiz tür');
  return among ? among.filter((k) => !list || list.includes(k)) : list;
}

/** The people of some rows, as the income screen's locks name them (wallet.mjs GET /api/wallet/earnings). */
async function peopleOf(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return [];
  const r = await db.query('SELECT id, name, avatar_url FROM users WHERE id = ANY($1::uuid[])', [list]);
  return r.rows.map((x) => ({ id: x.id, name: x.name, avatarUrl: x.avatar_url ?? null }));
}

/** What giftOf calls a gift whose row names none. */
const NO_NAME = giftOf(GIFT_STARTS[0], 'gift').name;
const isGift = (x) => GIFT_KINDS.includes(x.kind);
function rowOut(x) {
  const gift = isGift(x) ? giftOf(x.reason, x.kind) : null;
  return {
    id: Number(x.id),
    kind: x.kind,
    ...(gift ? { title: gift.name } : wordsOf(x.kind, x.reason)),
    amount: Number(x.amount),
    balance: Number(x.balance),
    at: x.created_at,
    from: x.counterparty,
    // Support finds the row by its code; one the server made from an account's own id keeps that id to itself.
    code: REF.test(x.ref) ? x.ref : null,
    ...(gift && { gift: { id: x.gift_id ?? null, ...gift }, place: x.place ?? null }),
  };
}

const PAGE_MAX = 60;
/** Senders listed on one gift's page. */
const SENDERS_MAX = 50;
/** Senders named on a gift's line in the list of gifts. */
const SENDERS_SHOWN = 3;

/**
 * $1's diamond rows from $2 to $3. The times are compared together with whose they are, which only ledger_diamonds (migration 321)
 * answers: written apart, Postgres may take everyone's rows of the period (ledger_created_at) and pick mine out of them, slower
 * with every person who joins.
 */
const MINE_BETWEEN = "l.currency = 'diamond' AND l.user_id = $1 AND (l.user_id, l.created_at) >= ($1, $2::timestamptz) AND (l.user_id, l.created_at) < ($1, $3::timestamptz)";

/** The gift_events row of each ledger row, for a source told by where the gift was sent. */
const giftJoin = (source) => (source?.gift ? `LEFT JOIN gift_events g ON g.id = ${GIFT_EVENT} AND g.recipient = $1` : '');

/**
 * One page of `uid`'s diamond rows. `p`: periodOf, or null. `reasons`: only the rows with these words. `source`: only the rows of that
 * line of Gelir kaynakları (SOURCES). `after`: the last row of the page before ({ id, at }).
 */
async function rowsPage(uid, { p, kinds = null, reasons = null, source = null, after = null, size }) {
  const values = [uid, p?.from ?? '-infinity', p?.to ?? 'infinity'];
  const add = (v) => `$${values.push(v)}`;
  const where = [
    MINE_BETWEEN,
    reasons && `l.reason = ANY(${add(reasons)}::text[])`,
    source?.sql,
    kinds && `${KIND_SQL} = ANY(${add(kinds)}::text[])`,
    after && `(l.created_at, l.id) < (${add(after.at)}::timestamptz, ${add(after.id)}::bigint)`,
  ].filter(Boolean);
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT x.*, g.gift_id, CASE WHEN g.room IS NOT NULL THEN 'room' ELSE g.place END AS place
       FROM (SELECT l.id, l.amount, l.balance, l.reason, l.ref, l.counterparty, l.created_at, ${KIND_SQL} AS kind, ${GIFT_EVENT} AS gift_event
               FROM ledger l ${giftJoin(source)} WHERE ${where.join(' AND ')}
              ORDER BY l.created_at DESC, l.id DESC LIMIT ${add(size + 1)}::int) x
       LEFT JOIN gift_events g ON g.id = x.gift_event
      ORDER BY x.created_at DESC, x.id DESC`,
    values,
  );
  return { rows: r.rows.slice(0, size), more: r.rows.length > size };
}

/** The period's diamonds by day and kind: [{ day, kind, plus, minus, n }]. */
async function periodSums(uid, p, reasons = null) {
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT to_char(x.day, 'YYYY-MM-DD') AS day, x.kind, x.plus, x.minus, x.n
       FROM (SELECT (l.created_at AT TIME ZONE 'Europe/Istanbul')::date AS day, ${KIND_SQL} AS kind,
                    sum(greatest(l.amount, 0)) AS plus, sum(greatest(-l.amount, 0)) AS minus, count(*) AS n
               FROM ledger l WHERE ${MINE_BETWEEN} ${reasons ? 'AND l.reason = ANY($4::text[])' : ''}
              GROUP BY 1, 2) x`,
    [uid, p.from, p.to, ...(reasons ? [reasons] : [])],
  );
  return r.rows.map((x) => ({ day: x.day, kind: x.kind, plus: Number(x.plus), minus: Number(x.minus), n: Number(x.n) }));
}

/**
 * A source's diamonds of the period: its sums as periodSums gives them, and who they came from, the most first:
 * [{ id, count, total, n }] (count: a gift's pieces, else the rows).
 */
async function sourceSums(uid, p, source) {
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT to_char(x.day, 'YYYY-MM-DD') AS day, x.kind, x.sender, x.plus, x.minus, x.n, x.count
       FROM (SELECT (l.created_at AT TIME ZONE 'Europe/Istanbul')::date AS day, ${KIND_SQL} AS kind, l.counterparty AS sender,
                    sum(greatest(l.amount, 0)) AS plus, sum(greatest(-l.amount, 0)) AS minus, count(*) AS n, ${source.gift ? 'sum(coalesce(g.count, 1))' : 'count(*)'} AS count
               FROM ledger l ${giftJoin(source)} WHERE ${MINE_BETWEEN} AND ${source.sql}
              GROUP BY 1, 2, 3) x`,
    [uid, p.from, p.to],
  );
  const sums = r.rows.map((x) => ({ day: x.day, kind: x.kind, sender: x.sender, plus: Number(x.plus), minus: Number(x.minus), n: Number(x.n), count: Number(x.count) }));
  const by = new Map();
  for (const x of sums) {
    if (!x.sender) continue;
    const s = by.get(x.sender) ?? { id: x.sender, count: 0, total: 0, n: 0 };
    by.set(x.sender, { id: x.sender, count: s.count + x.count, total: s.total + x.plus - x.minus, n: s.n + x.n });
  }
  return { sums, senders: [...by.values()].sort(most) };
}

/** The most diamonds first, then the most pieces; the last word only so that the order is always the same. */
const most = (a, b) => b.total - a.total || b.count - a.count || (String(a.name ?? a.id) < String(b.name ?? b.id) ? -1 : 1);

/**
 * The period's gifts, the most diamonds first, each with everyone who sent it (the most first): [{ kind, name, count, total, n, event,
 * last, reasons, senders: [{ id, count, total, n }] }]. `name`: only the gift called that.
 */
async function giftsOf(uid, p, kinds, name = null) {
  const r = await db.query(
    `${PLAN_PER_CALL} SELECT ${KIND_SQL} AS kind, l.reason, l.counterparty, sum(l.amount) AS total, count(*) AS n, max(${GIFT_EVENT}) AS event, max(l.created_at) AS last_at
       FROM ledger l WHERE ${MINE_BETWEEN} AND ${KIND_SQL} = ANY($4::text[])
         ${name === null ? '' : 'AND EXISTS (SELECT 1 FROM unnest($5::text[]) AS s(words) WHERE starts_with(l.reason, s.words))'}
      GROUP BY 1, 2, 3`,
    [uid, p.from, p.to, kinds, ...(name === null ? [] : [GIFT_STARTS.flatMap((s) => (name === NO_NAME ? [s] : [`${s}: ${name}`]))])],
  );
  const by = new Map();
  for (const x of r.rows) {
    const g = giftOf(x.reason, x.kind);
    if (name !== null && g.name !== name) continue;
    const [n, total, count] = [Number(x.n), Number(x.total), g.count * Number(x.n)];
    const key = `${x.kind} ${g.name}`;
    const to = by.get(key) ?? by.set(key, { kind: x.kind, name: g.name, count: 0, total: 0, n: 0, event: null, last: x.last_at, reasons: new Set(), senders: new Map() }).get(key);
    to.count += count;
    to.total += total;
    to.n += n;
    to.reasons.add(x.reason);
    if (x.event !== null && Number(x.event) > (to.event ?? 0)) to.event = Number(x.event);
    if (x.last_at > to.last) to.last = x.last_at;
    if (!x.counterparty) continue;
    const from = to.senders.get(x.counterparty) ?? to.senders.set(x.counterparty, { id: x.counterparty, count: 0, total: 0, n: 0 }).get(x.counterparty);
    from.count += count;
    from.total += total;
    from.n += n;
  }
  return [...by.values()].map((g) => ({ ...g, reasons: [...g.reasons], senders: [...g.senders.values()].sort(most) })).sort(most);
}

const calm = (u) => limit(`diamond-ledger:${u.id}`, 240, 'Çok hızlı, biraz bekle');
const periodOut = (p) => ({ period: p.period, start: p.start, end: p.end, today: p.today });

export const diamondLedgerRoutes = {
  async 'GET /api/ledger/diamonds'(req, url) {
    const u = await auth(req);
    calm(u);
    const q = url.searchParams;
    const asked = q.get('source');
    const p = periodAsked(q, asked === null ? [] : ['all']);
    const kinds = kindsAsked(q);
    const gift = q.get('gift');
    const source = asked === null ? null : Object.hasOwn(SOURCES, asked) ? SOURCES[asked] : undefined;
    if (source === undefined || (source && (!p || kinds || gift !== null))) throw new HttpError(400, 'Geçersiz tür');
    if (gift !== null && (!p || !gift || gift.length > 120 || kinds?.length !== 1 || !GIFT_KINDS.includes(kinds[0]))) throw new HttpError(400, 'Hediye bulunamadı');
    const size = Math.min(PAGE_MAX, Math.max(1, Math.trunc(Number(q.get('limit') ?? 40)) || 40));
    // The page after a row of mine: a row of someone else's (or none) is no place in my history.
    const before = q.get('before');
    let after = null;
    if (before !== null) {
      const at = /^\d{1,18}$/.test(before) ? (await db.query('SELECT created_at::text AS at FROM ledger WHERE id = $1 AND user_id = $2', [before, u.id])).rows[0]?.at : null;
      if (!at) throw new HttpError(400, 'Geçersiz sayfa');
      after = { id: before, at };
    }
    // One gift's page: the words its rows have in the period, and who sent it.
    const one = gift === null ? null : ((await giftsOf(u.id, p, kinds, gift))[0] ?? { reasons: [], senders: [] });
    const reasons = one?.reasons;
    const page = await rowsPage(u.id, { p, kinds, reasons, source, after, size });
    const out = { rows: page.rows.map(rowOut), next: page.more ? Number(page.rows.at(-1).id) : null };
    if (!p || after) return { ...out, people: await peopleOf(page.rows.map((x) => x.counterparty)) };

    // The first page of a period: its totals, of every row in it.
    const [{ sums, senders: from = one?.senders }, first] = await Promise.all([
      source ? sourceSums(u.id, p, source) : periodSums(u.id, p, reasons).then((sums) => ({ sums })),
      db.query("SELECT created_at FROM ledger WHERE user_id = $1 AND currency = 'diamond' ORDER BY id LIMIT 1", [u.id]),
    ]);
    const senders = from?.slice(0, SENDERS_MAX);
    const by = new Map();
    const days = new Map();
    for (const s of sums) {
      const k = by.get(s.kind) ?? { in: 0, out: 0, n: 0 };
      by.set(s.kind, { in: k.in + s.plus, out: k.out + s.minus, n: k.n + s.n });
      if (kinds && !kinds.includes(s.kind)) continue;
      const d = days.get(s.day) ?? { in: 0, out: 0, n: 0 };
      days.set(s.day, { in: d.in + s.plus, out: d.out + s.minus, n: d.n + s.n });
    }
    return {
      ...periodOut(p),
      // The day of my first diamond: there is nothing to look back to before it.
      first: first.rowCount ? trDay(first.rows[0].created_at) : null,
      kinds: DIAMOND_KINDS.filter((k) => by.has(k.key) || listed(k)).map((k) => ({ key: k.key, group: k.group, label: k.label, ...(by.get(k.key) ?? { in: 0, out: 0, n: 0 }) })),
      days: [...days].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([day, d]) => ({ day, ...d })),
      ...out,
      ...(from && { senders, senderCount: from.length }),
      people: await peopleOf([...page.rows.map((x) => x.counterparty), ...(senders?.map((s) => s.id) ?? [])]),
    };
  },

  async 'GET /api/ledger/gifts'(req, url) {
    const u = await auth(req);
    calm(u);
    const q = url.searchParams;
    const p = periodAsked(q);
    if (!p) throw new HttpError(400, 'Geçersiz dönem');
    const kinds = kindsAsked(q, GIFT_KINDS);
    const list = await giftsOf(u.id, p, kinds);
    const ids = new Map((await db.query('SELECT id, gift_id FROM gift_events WHERE id = ANY($1::bigint[])', [list.map((g) => g.event).filter(Boolean)])).rows.map((x) => [Number(x.id), x.gift_id]));
    const gifts = list.map((g) => ({
      kind: g.kind,
      title: g.name,
      gift: { id: ids.get(g.event) ?? null, name: g.name, count: g.count },
      total: g.total,
      n: g.n,
      last: g.last,
      senderCount: g.senders.length,
      senders: g.senders.slice(0, SENDERS_SHOWN),
    }));
    return {
      ...periodOut(p),
      kinds: DIAMOND_KINDS.filter((k) => GIFT_KINDS.includes(k.key) && (gifts.some((g) => g.kind === k.key) || listed(k))).map((k) => ({ key: k.key, group: k.group, label: k.label })),
      gifts,
      people: await peopleOf(gifts.flatMap((g) => g.senders.map((s) => s.id))),
    };
  },
};
