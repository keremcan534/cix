// Yayıncı haftalık bonusu (owners, 24 Nov 2026). Every Monday 00:00 Türkiye time the week that ended is closed once:
// each streamer of an agency gets, in diamonds, the bonus of the highest tier their week's earnings reached
// (host-bonus-rules.mjs, Canlı ayarlar › host_weekly_bonus), and a notice from SimilarClub Sistem.
//
// - Earnings: every diamond someone else gave them in the week (gifts, paid messages and calls, albums; all go through
//   wallet.mjs giftDiamonds with a counterparty), less what a store refund took back ("İade: …"), as Yankı counts them.
//   A refund counts in the week of the gift it took back, whenever it came. The bonus itself goes in with no
//   counterparty, so it never counts as next week's earnings.
// - Refunds: the part of the bonus that the week's gifts still under their refund lock paid for (wallet.mjs
//   LOCK_HOURS) is locked with them, until the last of them opens; a store refund of one of them takes back what the
//   week no longer reaches, out of that lock (refundHostBonuses), as it takes the gift's own diamonds back.
// - Who: when the week ended, a streamer with an approved contract with an approved agency, or a yönetim yayıncısı
//   (streamer-rule.mjs: a woman in no agency, past her days to pick one after signing up, or dropped from one: inactive
//   too long, the agency closed; a streamer can't leave an agency of her own accord, only transfer), "diğer ajanslı
//   yayıncılardan farkı yok" (owners). A streamer still in her first days with no agency gets none, and an agency's
//   owner none (owners: no weekly bonus for agency owners or for family owners as such; a family owner who is an
//   agency's streamer or a yönetim yayıncısı gets hers as that).
// - The week's least earning for any bonus is fixed (HOST_BONUS_MIN, 10.000 diamonds).
// - No agency commission: the bonus is not an income event (agency-lib.mjs counts those), only a ledger row.
// - Off (the setting's `on`): the week is written skipped; staff may pay it later from the panel.
// - Staff may take a bonus back: what of it is still under its own lock or may leave the account returns, the rest
//   stays.
import { HOST_BONUS_DEFAULT, HOST_BONUS_MIN, addDays, nextTierOf, payingTiers, tierOf, weekBounds, weekStartOf } from './host-bonus-rules.mjs';
import { HttpError, PLAN_PER_CALL, auth, canSignIn, clientIp, db, env, limit, readJson, tx, move } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { blockedSql } from './earning-rule.mjs';
import { live } from './live-settings.mjs';
import { panelDetail } from './panel.mjs';
import { bonusNotice, systemNotice } from './system-notices.mjs';
import { agencyOwnerSql, heldWomanAtSql } from './streamer-rule.mjs';
import { diamondState } from './wallet.mjs';

const fmt = (n) => Number(n).toLocaleString('tr-TR');
const REASON = 'Haftalık yayıncı bonusu';
const BACK_REASON = 'Haftalık yayıncı bonusu geri alındı';
// Not "İade: …": the purchase's refund is already its own row (finance-sync.mjs), and earnedOf must not count it.
const REFUND_REASON = 'Haftalık yayıncı bonusu geri alındı: hediye iade edildi';
const CHANNEL = 'yayinci_bonus';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "17–23 Kasım 2026" (or "29 Aralık 2025 – 4 Ocak 2026"): the week starting on Monday `week`. */
export function weekText(week) {
  const end = addDays(week, 6);
  const d = (s, o) => new Date(`${s}T12:00:00Z`).toLocaleDateString('tr-TR', { timeZone: 'UTC', ...o });
  if (week.slice(0, 4) !== end.slice(0, 4)) return `${d(week, { day: 'numeric', month: 'long', year: 'numeric' })} – ${d(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  if (week.slice(5, 7) !== end.slice(5, 7)) return `${d(week, { day: 'numeric', month: 'long' })} – ${d(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return `${Number(week.slice(8))}–${d(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

/** The setting in effect, or the default when it is missing or malformed. */
export const bonusSetting = () => {
  const s = live().hostBonus;
  if (!s || !Array.isArray(s.tiers) || !s.tiers.length) return HOST_BONUS_DEFAULT;
  const tiers = payingTiers(s.tiers);
  return tiers.length ? { on: s.on, tiers } : { on: s.on, tiers: HOST_BONUS_DEFAULT.tiers };
};

/**
 * The diamonds earned in [from, to), by account: id → diamonds. `ids`: only these (null: everyone who earned at least
 * `least`). `asOf`: as it stood then, without the refunds that came later (payday.mjs; null: now).
 */
export async function earnedOf(c, ids, from, to, least = 1, asOf = null) {
  if (ids && !ids.length) return new Map();
  // A refund's row (jeton.mjs refundPurchase: detail.lock, the gift lock it reversed) counts at the gift's time, so a
  // refund after the week closed lowers that week (its bonus: refundHostBonuses), not the week it came in.
  const r = await c.query(
    `${PLAN_PER_CALL} SELECT l.user_id, sum(l.amount) AS n FROM ledger l
       LEFT JOIN diamond_locks k ON l.amount < 0 AND k.id = CASE WHEN l.detail->>'lock' ~ '^[0-9]{1,18}$' THEN (l.detail->>'lock')::bigint END
      WHERE ($1::uuid[] IS NULL OR l.user_id = ANY($1::uuid[])) AND l.currency = 'diamond' AND l.counterparty IS NOT NULL AND l.counterparty <> l.user_id
        AND (l.amount > 0 OR l.reason ~ '^İade:') AND l.created_at >= $2
        AND coalesce(k.created_at, l.created_at) >= $2 AND coalesce(k.created_at, l.created_at) < $3
        AND ($5::timestamptz IS NULL OR l.created_at <= $5)
      GROUP BY l.user_id HAVING sum(l.amount) >= $4`,
    [ids, from, to, least, asOf],
  );
  return new Map(r.rows.map((x) => [x.user_id, Math.max(0, Number(x.n))]));
}

/**
 * Who of `ids` counts at instant `at`: id → { kind: 'agency', agencyId } (an approved contract with an approved
 * agency) or { kind: 'management', agencyId: null } (the yönetim yayıncısı). The others are absent, and so is the
 * owner of an approved agency (now), a test account (crew-rule.mjs) and an unverified streamer whose earnings were not
 * written at the last moment before `at` (earning-rule.mjs): the week that ends as the rule begins is still paid. An
 * account waiting to be erased counts (account-wait.mjs): the week it worked is there if it comes back.
 */
export async function eligibleAt(c, ids, at) {
  if (!ids.length) return new Map();
  const last = +new Date(at) - 1;
  const r = await c.query(
    `SELECT u.id,
            (SELECT s.agency_id FROM agency_streamers s JOIN agencies a ON a.id = s.agency_id
              WHERE s.streamer_id = u.id AND s.contract = 'approved' AND a.status = 'approved'
                AND s.joined_at < $2 AND (s.ended_at IS NULL OR s.ended_at >= $2)
              ORDER BY s.joined_at DESC LIMIT 1) AS agency_id,
            ${heldWomanAtSql('u.id', '$2::timestamptz', last)} AS held
       FROM users u WHERE u.id = ANY($1::uuid[]) AND ${canSignIn('u')} AND NOT ${agencyOwnerSql('u.id')} AND ${notCrew('u.id')} AND NOT ${blockedSql('u', last)}`,
    [ids, at],
  );
  const out = new Map();
  for (const x of r.rows) {
    if (x.agency_id) out.set(x.id, { kind: 'agency', agencyId: x.agency_id });
    else if (x.held) out.set(x.id, { kind: 'management', agencyId: null });
  }
  return out;
}

/** Who reaches a tier in `week` and what they get: [{ userId, kind, agencyId, earned, tier }]. */
export async function earnersOf(c, week, tiers) {
  const { from, to } = weekBounds(week);
  const earned = await earnedOf(c, null, from, to, Math.max(HOST_BONUS_MIN, tiers[0].from));
  // A week still running: who counts now.
  const who = await eligibleAt(c, [...earned.keys()], new Date(Math.min(+to, Date.now())));
  const out = [];
  for (const [userId, n] of earned) {
    const e = who.get(userId);
    const tier = tierOf(n, tiers);
    if (e && tier) out.push({ userId, ...e, earned: n, tier });
  }
  return out.sort((a, b) => b.earned - a.earned);
}

/**
 * Pays the bonuses of `week` (a run row that is on). Each streamer in their own transaction: the row (one per person
 * and week) and the ledger row (its ref) go in together, so a second run, or a run after a crash, pays nobody twice.
 * The notices go after the commit. Returns the people paid now.
 */
async function payWeek(week, tiers, actor = null) {
  const list = await earnersOf(db, week, tiers);
  const { from, to } = weekBounds(week);
  const paid = [];
  for (const e of list) {
    const ref = `hbonus:${week}:${e.userId}`;
    const row = await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [e.userId]);
      const r = await c.query(
        `INSERT INTO host_bonuses (user_id, week_start, kind, agency_id, earned, tier_from, bonus, ref) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id, week_start) DO NOTHING RETURNING id`,
        [e.userId, week, e.kind, e.agencyId, e.earned, e.tier.from, e.tier.bonus, ref],
      );
      if (!r.rowCount) return null;
      // The week's gifts a store refund may still take back (their lock still on): the bonus they add over what the
      // rest reaches alone stays locked until the last of them opens, as their own diamonds do.
      const g = (
        await c.query(
          `SELECT coalesce(sum(amount), 0) AS n, max(unlock_at) AS until FROM diamond_locks
            WHERE user_id = $1 AND status = 'active' AND unlock_at > now() AND sender IS NOT NULL AND sender <> user_id AND created_at >= $2 AND created_at < $3`,
          [e.userId, from, to],
        )
      ).rows[0];
      const locked = e.tier.bonus - (tierOf(Math.max(0, e.earned - Number(g.n)), tiers)?.bonus ?? 0);
      await move(c, e.userId, 'diamond', e.tier.bonus, REASON, ref, null, { channel: CHANNEL, actor, detail: { week, earned: e.earned, tier: e.tier.from, hostBonus: Number(r.rows[0].id), ...(locked > 0 && { locked, unlockAt: g.until }) } });
      if (locked > 0) await c.query('INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, ref) VALUES ($1, $2, $3, $4, $5)', [e.userId, locked, CHANNEL, g.until, ref]);
      return Number(r.rows[0].id);
    });
    if (row) paid.push({ ...e, id: row });
  }
  // Each paid streamer hears of it in the SimilarClub Sistem chat (Mesajlar), with a push to the phone (owners, 21 Dec 2026).
  for (const e of paid) {
    await bonusNotice({
      target: e.userId,
      ref: `hbonus:${week}`,
      title: '🎁 Haftalık Bonusun Yüklendi',
      push: true,
      origin: 'Yayıncı haftalık bonusu',
      what: `${fmt(e.tier.bonus)} elmas`,
      detail: [`Hafta: ${weekText(week)}`, `Bu hafta kazandığın elmas: ${fmt(e.earned)}`, `Ulaştığın barem: ${fmt(e.tier.from)} elmas`],
      data: { week, earned: e.earned, tier: e.tier.from, bonus: e.tier.bonus },
      link: '/yayinci',
    });
  }
  await db.query(
    `UPDATE host_bonus_runs r SET done_at = now(), people = s.n, diamonds = s.d
       FROM (SELECT count(*)::int AS n, coalesce(sum(bonus), 0) AS d FROM host_bonuses WHERE week_start = $1) s
      WHERE r.week_start = $1`,
    [week],
  );
  return paid;
}

/**
 * Up to `want` diamonds of bonus `row` that may come back: what its own lock still holds first (the lock goes; what of
 * it is not taken stays locked until the same time), then, when `free`, diamonds that may leave the account. Diamonds
 * locked by someone's gift stay: they answer that gift's refund. The account row must be locked; the caller writes the
 * ledger row.
 */
async function takeBack(c, row, want, free) {
  const own = (await c.query("SELECT id, amount, unlock_at FROM diamond_locks WHERE user_id = $1 AND ref = $2 AND channel = $3 AND status = 'active' AND unlock_at > now() ORDER BY id", [row.user_id, row.ref, CHANNEL])).rows;
  const s = await diamondState(c, row.user_id);
  const ownLocked = Math.min(s.locked, own.reduce((n, k) => n + Number(k.amount), 0));
  const take = Math.max(0, Math.min(want, ownLocked + (free ? s.withdrawable : 0)));
  let release = Math.min(take, ownLocked);
  for (const k of own) {
    if (release <= 0) break;
    const amount = Number(k.amount);
    await c.query("UPDATE diamond_locks SET status = 'reversed' WHERE id = $1", [k.id]);
    if (amount > release) await c.query('INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, ref) VALUES ($1, $2, $3, $4, $5)', [row.user_id, amount - release, CHANNEL, k.unlock_at, row.ref]);
    release -= Math.min(amount, release);
  }
  return take;
}

/**
 * A store refund took gift diamonds back (jeton.mjs refundPurchase, in its transaction, every account on it locked):
 * each week those gifts counted in whose bonus is paid is worked out again on the week's earnings now (earnedOf
 * counts the refund in the gift's week), and what the week no longer reaches comes back out of the bonus's own lock,
 * as the gift's diamonds come out of theirs. A bonus already free to leave stays, as unlocked gift diamonds do.
 * `locks`: the gift locks the refund reversed ({ user_id, created_at }). Once per purchase (the ledger ref). Returns the
 * diamonds taken.
 */
export async function refundHostBonuses(c, locks, purchase, actor = null) {
  const weeks = new Map();
  for (const k of locks) {
    const week = weekStartOf(new Date(k.created_at).getTime());
    weeks.set(`${k.user_id}|${week}`, { userId: k.user_id, week });
  }
  let total = 0;
  for (const { userId, week } of weeks.values()) {
    const row = (
      await c.query(
        `SELECT b.*, r.tiers FROM host_bonuses b JOIN host_bonus_runs r ON r.week_start = b.week_start
          WHERE b.user_id = $1 AND b.week_start = $2 AND b.reversed_at IS NULL FOR UPDATE OF b`,
        [userId, week],
      )
    ).rows[0];
    if (!row) continue;
    const { from, to } = weekBounds(week);
    const earned = (await earnedOf(c, [userId], from, to)).get(userId) ?? 0;
    const owed = Number(row.bonus) - Number(row.refund_taken) - (tierOf(earned, row.tiers)?.bonus ?? 0);
    if (owed <= 0) continue;
    const take = await takeBack(c, row, owed, false);
    if (take <= 0) continue;
    await move(c, userId, 'diamond', -take, REFUND_REASON, `hbonus:${row.id}:refund:${purchase}`, null, { channel: CHANNEL, actor, detail: { week, hostBonus: Number(row.id), purchase: Number(purchase), earned } });
    await c.query('UPDATE host_bonuses SET refund_taken = refund_taken + $2 WHERE id = $1', [row.id, take]);
    total += take;
  }
  return total;
}

let running = null;

/**
 * Closes the week that ended before `now` (once): writes its run, then pays it if the bonus is on. A run that did
 * not finish (a crash, a deploy) is finished. Safe to call often; one at a time in this process.
 */
export function runHostBonus(now = Date.now()) {
  running ??= (async () => {
    try {
      const week = addDays(weekStartOf(now), -7);
      const s = bonusSetting();
      await db.query('INSERT INTO host_bonus_runs (week_start, is_on, tiers, done_at) VALUES ($1, $2, $3, CASE WHEN $2 THEN NULL ELSE now() END) ON CONFLICT (week_start) DO NOTHING', [
        week,
        !!s.on,
        JSON.stringify(s.tiers),
      ]);
      const open = (await db.query('SELECT week_start::text AS week, tiers, paid_by FROM host_bonus_runs WHERE done_at IS NULL AND is_on ORDER BY week_start')).rows;
      for (const r of open) await payWeek(r.week, r.tiers, r.paid_by);
    } finally {
      running = null;
    }
  })();
  return running;
}

let timer = null;
const EVERY_MS = 10 * 60_000;
export function startHostBonus() {
  if (timer || env.HOST_BONUS_JOBS === '0') return;
  const run = () => void runHostBonus().catch((e) => console.error('host bonus failed', String(e?.message ?? e).slice(0, 200)));
  timer = setInterval(run, EVERY_MS);
  timer.unref();
  setTimeout(run, 60_000).unref();
}
export function stopHostBonus() {
  clearInterval(timer);
  timer = null;
}

// --- The app: my week ------------------------------------------------------------------------------------------
/**
 * Yayıncı Merkezi's bonus card: this week's earnings so far, the tier reached and the next one, and whether I count
 * (an agency's streamer or a yönetim yayıncısı). `last`: what last week paid me, if anything.
 */
export async function myBonus(c, userId) {
  const s = bonusSetting();
  const week = weekStartOf();
  const { from, to } = weekBounds(week);
  const who = (await eligibleAt(c, [userId], new Date())).get(userId) ?? null;
  const earned = (await earnedOf(c, [userId], from, to)).get(userId) ?? 0;
  const tier = tierOf(earned, s.tiers);
  const next = nextTierOf(earned, s.tiers);
  const last = (await c.query("SELECT week_start::text AS week, bonus, earned, reversed_at FROM host_bonuses WHERE user_id = $1 AND week_start = $2", [userId, addDays(week, -7)])).rows[0];
  return {
    on: !!s.on,
    week,
    // The week's least earning for any bonus, and the diamonds in a dollar (the card's table).
    min: HOST_BONUS_MIN,
    perUsd: live().diamondsPerUsd,
    // An agency's streamer or a yönetim yayıncısı now: the week's bonus is theirs if it stays so till Sunday's end.
    eligible: !!who,
    kind: who?.kind ?? null,
    earned,
    tier: tier && { from: tier.from, bonus: tier.bonus },
    next: next && { from: next.from, bonus: next.bonus, left: next.from - earned },
    tiers: s.tiers.map((t) => ({ from: t.from, bonus: t.bonus })),
    last: last ? { week: last.week, bonus: Number(last.bonus), earned: Number(last.earned), reversed: !!last.reversed_at } : null,
  };
}

// --- Staff ---------------------------------------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audit = (c, actor, action, target, detail, ip) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, JSON.stringify(detail), ip]);

const reasonOf = (v) => {
  const r = typeof v === 'string' ? v.trim() : '';
  if (r.length < 3 || r.length > 300) throw new HttpError(400, 'Gerekçe yaz (3–300 karakter)');
  return r;
};
const weekOf = (v) => {
  if (typeof v !== 'string' || !DAY.test(v) || weekStartOf(Date.parse(`${v}T12:00:00+03:00`)) !== v) throw new HttpError(400, 'Hafta bir Pazartesi tarihi olmalı (YYYY-AA-GG)');
  return v;
};

const rowView = (x) => ({
  id: Number(x.id),
  userId: x.user_id,
  // The person's ID in the app (8 digits): what staff read; userId stays for the calls.
  publicNo: x.public_no === null || x.public_no === undefined ? null : String(x.public_no),
  name: x.name,
  kind: x.kind,
  agencyId: x.agency_id,
  agency: x.agency,
  earned: Number(x.earned),
  tierFrom: Number(x.tier_from),
  bonus: Number(x.bonus),
  createdAt: x.created_at,
  reversed: x.reversed_at ? { at: x.reversed_at, by: x.reversed_by_name ?? null, amount: Number(x.reversed_amount), reason: x.reverse_reason } : null,
  // What store refunds of the week's gifts took back of it (refundHostBonuses).
  refundTaken: Number(x.refund_taken ?? 0),
});

export const hostBonusRoutes = {
  /** My week's bonus (Yayıncı Merkezi). */
  async 'GET /api/wallet/host-bonus'(req) {
    const u = await auth(req);
    return myBonus(db, u.id);
  },

  /**
   * The weeks and one week's bonuses. `week`: a Monday; default the last closed one. The week still running shows
   * who would get what if it ended now (`preview`), nothing paid.
   */
  async 'GET /api/admin/host-bonus'(req, url) {
    await admin(req);
    const current = weekStartOf();
    const week = url.searchParams.get('week') ? weekOf(url.searchParams.get('week')) : addDays(current, -7);
    const s = bonusSetting();
    const weeks = (
      await db.query(
        `SELECT r.week_start::text AS week, r.ran_at, r.done_at, r.is_on, r.people, r.diamonds,
                (SELECT count(*)::int FROM host_bonuses b WHERE b.week_start = r.week_start AND b.reversed_at IS NOT NULL) AS reversed,
                (SELECT coalesce(sum(b.reversed_amount), 0) FROM host_bonuses b WHERE b.week_start = r.week_start) AS reversed_diamonds
           FROM host_bonus_runs r ORDER BY r.week_start DESC LIMIT 26`,
      )
    ).rows.map((r) => ({
      week: r.week,
      label: weekText(r.week),
      ranAt: r.ran_at,
      doneAt: r.done_at,
      on: r.is_on,
      people: r.people,
      diamonds: Number(r.diamonds),
      reversed: r.reversed,
      reversedDiamonds: Number(r.reversed_diamonds),
    }));
    const base = { on: !!s.on, min: HOST_BONUS_MIN, perUsd: live().diamondsPerUsd, tiers: s.tiers, current, currentLabel: weekText(current), week, label: weekText(week), weeks };
    if (week >= current) {
      const list = await earnersOf(db, current, s.tiers);
      const people = new Map((await db.query('SELECT id, name, public_no FROM users WHERE id = ANY($1::uuid[])', [list.map((e) => e.userId)])).rows.map((x) => [x.id, x]));
      const names = new Map([...people].map(([id, x]) => [id, x.name]));
      const nos = new Map([...people].map(([id, x]) => [id, x.public_no === null ? null : String(x.public_no)]));
      const agencies = new Map((await db.query('SELECT id, name FROM agencies WHERE id = ANY($1::uuid[])', [list.map((e) => e.agencyId).filter(Boolean)])).rows.map((x) => [x.id, x.name]));
      return {
        ...base,
        preview: true,
        rows: list.map((e) => ({ userId: e.userId, publicNo: nos.get(e.userId) ?? null, name: names.get(e.userId) ?? '', kind: e.kind, agencyId: e.agencyId, agency: agencies.get(e.agencyId) ?? '', earned: e.earned, tierFrom: e.tier.from, bonus: e.tier.bonus })),
        total: list.reduce((n, e) => n + e.tier.bonus, 0),
      };
    }
    const rows = (
      await db.query(
        `SELECT b.*, u.name, u.public_no, a.name AS agency, r.name AS reversed_by_name FROM host_bonuses b
           JOIN users u ON u.id = b.user_id LEFT JOIN agencies a ON a.id = b.agency_id LEFT JOIN users r ON r.id = b.reversed_by
          WHERE b.week_start = $1 ORDER BY b.bonus DESC, b.earned DESC, b.id LIMIT 5000`,
        [week],
      )
    ).rows.map(rowView);
    const run = weeks.find((w) => w.week === week) ?? (await db.query('SELECT week_start::text AS week, is_on, done_at FROM host_bonus_runs WHERE week_start = $1', [week])).rows[0] ?? null;
    return { ...base, preview: false, run: run && { on: run.on ?? run.is_on, doneAt: run.doneAt ?? run.done_at }, rows, total: rows.reduce((n, r) => n + r.bonus - (r.reversed?.amount ?? 0) - r.refundTaken, 0) };
  },

  /**
   * Closes the last week now if it isn't (the timer does it every 10 minutes). `at`: the clock to close by, only on a
   * test server with HOST_BONUS_TEST_CLOCK=1 (tests close the week they just made).
   */
  async 'POST /api/admin/host-bonus/run'(req) {
    const a = await admin(req);
    limit(`host-bonus-admin:${a.id}`, 20, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const at = env.HOST_BONUS_TEST_CLOCK === '1' && typeof b.at === 'string' && !Number.isNaN(Date.parse(b.at)) ? Date.parse(b.at) : Date.now();
    await runHostBonus(at);
    return { ok: true, week: addDays(weekStartOf(at), -7) };
  },

  /**
   * Pays a week that was skipped (the bonus was off when it closed), at the tiers in effect now. Only a week that
   * ended; the bonuses already paid for it (none, normally) stay as they are.
   */
  async 'POST /api/admin/host-bonus/pay'(req) {
    const a = await admin(req);
    limit(`host-bonus-admin:${a.id}`, 20, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const week = weekOf(b.week);
    const reason = reasonOf(b.reason);
    const s = bonusSetting();
    await tx(async (c) => {
      const run = (await c.query('SELECT * FROM host_bonus_runs WHERE week_start = $1 FOR UPDATE', [week])).rows[0];
      if (!run) throw new HttpError(404, 'Bu hafta henüz kapanmadı; bonus Pazartesi 00:00’da kendiliğinden ödenir');
      if (run.is_on) throw new HttpError(409, 'Bu haftanın bonusu zaten ödendi');
      await c.query('UPDATE host_bonus_runs SET is_on = true, done_at = NULL, paid_by = $2, tiers = $3 WHERE week_start = $1', [week, a.id, JSON.stringify(s.tiers)]);
      await audit(c, a.id, 'host_bonus.pay', null, { week, reason, tiers: s.tiers, ...panelDetail(a) }, clientIp(req));
    });
    const paid = await payWeek(week, s.tiers, a.id);
    return { ok: true, week, people: paid.length, diamonds: paid.reduce((n, e) => n + e.tier.bonus, 0) };
  },

  /**
   * Takes one bonus back: what of it is still under its own lock or may leave the account (diamonds not locked); the
   * rest stays with them. The streamer gets a notice.
   */
  async 'POST /api/admin/host-bonus/reverse'(req) {
    const a = await admin(req);
    limit(`host-bonus-admin:${a.id}`, 20, 'Çok fazla deneme, biraz bekle');
    const b = await readJson(req);
    const id = Number.isSafeInteger(b.id) && b.id > 0 ? b.id : null;
    if (!id) throw new HttpError(400, 'Geçersiz bonus');
    const reason = reasonOf(b.reason);
    const out = await tx(async (c) => {
      const pre = (await c.query('SELECT user_id FROM host_bonuses WHERE id = $1', [id])).rows[0];
      if (!pre) throw new HttpError(404, 'Bonus bulunamadı');
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [pre.user_id]);
      const row = (await c.query('SELECT * FROM host_bonuses WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (row.reversed_at) throw new HttpError(409, 'Bu bonus zaten geri alındı');
      const take = await takeBack(c, row, Number(row.bonus) - Number(row.refund_taken), true);
      if (take > 0) await move(c, row.user_id, 'diamond', -take, BACK_REASON, `hbonus:${id}:back`, null, { channel: CHANNEL, actor: a.id, detail: { week: row.week_start, hostBonus: id, reason } });
      await c.query('UPDATE host_bonuses SET reversed_at = now(), reversed_by = $2, reversed_amount = $3, reverse_reason = $4 WHERE id = $1', [id, a.id, take, reason]);
      const week = (await c.query('SELECT $1::date::text AS w', [row.week_start])).rows[0].w;
      await audit(c, a.id, 'host_bonus.reverse', row.user_id, { id, week, bonus: Number(row.bonus), refundTaken: Number(row.refund_taken), taken: take, left: Number(row.bonus) - Number(row.refund_taken) - take, reason, ...panelDetail(a) }, clientIp(req));
      return { userId: row.user_id, week, bonus: Number(row.bonus), taken: take };
    });
    await systemNotice({
      target: out.userId,
      category: 'bonus',
      ref: `hbonus:${id}:back`,
      title: 'Haftalık bonus geri alındı',
      body: [`${weekText(out.week)} haftasının yayıncı bonusu (${fmt(out.bonus)} elmas) geri alındı.`, out.taken ? `Hesabından düşülen: ${fmt(out.taken)} elmas.` : 'Hesabından elmas düşülmedi.', 'Sorun olduğunu düşünüyorsan destekle iletişime geç.'].join('\n'),
      data: { week: out.week, bonus: out.bonus, taken: out.taken, status: 'reversed' },
      link: '/yayinci',
    });
    return { ok: true, id, ...out };
  },
};
