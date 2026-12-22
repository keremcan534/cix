// Ödeme güvenliği (finance hardening, Dec 2026; docs/PARA_DENETIMI.md › Ödeme güvenliği): no wrong setting, rate or
// bug may make money leave the platform. Money leaves in four places: a Para çek request paid by staff
// (withdraw.mjs), an agency payout paid by staff (agency-admin.mjs), diamonds sold to a Jeton Noktası (jeton.mjs
// sell-diamonds) and agency earnings sent to one (agency.mjs payouts/bank). Each of them asks this file first:
//
//   Acil durdurma (breaker)   while open nothing is paid or sold: the money checks open it when the books don't add up
//                             (alerts.mjs), a burst of reviews opens it (sweep), and staff may open it by hand. Only a
//                             super admin closes it, with a note, once the money checks are clean (or with force).
//                             Requests may still be made (their diamonds are only held) and rejected (given back).
//   Limitler                  per request and per week (withdraw.mjs, Canlı ayarlar), per day (withdraw_daily_diamonds:
//                             requests and sales together), per account (payout_limits: lower limits, a block, or a
//                             review of every cash-out), and per day for the whole platform (payout_daily_usd: what
//                             staff start or approve).
//   İnceleme (review)         a request that looks unusual (reviewOf: a new account, a sudden rise in earnings, nearly
//                             all of it from one person, an account flagged by the sweep) waits for staff: they start
//                             it only with a note (force), and with the two-person rule someone else pays it. A sale
//                             to a Jeton Noktası that looks so is refused (there is nobody to look first); Para çek
//                             stays open. Admins hear of every one (push; /api/health payout_review).
//   Bağımsız doğrulama        before money is sent for someone, their own books are checked again (money-check.mjs
//                             checkAccount, checkAgencyPayout); a failure blocks that account's cash-outs and tells
//                             the admins, and nothing is paid.
//   Finans kaydı              every decision here goes into finance_log (finance-log.mjs), chained and append-only.
//
// Routes (admin; Finance Control through PANEL_ROUTES):
//   GET  /api/admin/finance/guard                     → { breaker, history, limits, today, reviews, blocked, log }
//   POST /api/admin/finance/breaker  { open, reason, force? }  open: any admin; close: a super admin
//   GET  /api/admin/finance/limits?user=<id or 8-digit number>  → { user, limits, history }
//   POST /api/admin/finance/limits   { user, perRequest?, daily?, weekly?, blocked?, review?, days?, note }
//   POST /api/admin/withdrawals/release        { id, note }   a reviewed request may be started (by someone else)
//   POST /api/admin/agency/payouts/release     { id, note }
//   GET  /api/admin/finance/log?before=&limit=        → { rows, next, chain: { ok, problems } }
//   POST /api/admin/finance/audit                     → { audit }  every check over all of history, recorded; changes nothing
//   GET  /api/admin/finance/audits                    → { audits, running }
import { HttpError, UUID, auth, clientIp, db, int, longJob, readJson, text, tx } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { financeLog } from './finance-log.mjs';
import { live } from './live-settings.mjs';
import { MONEY_CHECKS, checkAccount, checkAgencyPayout, checkMoney } from './money-check.mjs';
import { usdCentsOf } from './money-math.mjs';
import { ownAccounts, panelDetail, superAdmin } from './panel.mjs';
import { notify } from './push.mjs';

const fmt = (n) => Number(n).toLocaleString('tr-TR');
const usdText = (cents) => `${(cents / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
/** Today in Turkey (00:00 there), as SQL. */
export const DAY_START = "(date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')";
/** Advisory locks: the breaker's writers, and the platform's daily payout total (start and approve, one at a time). */
const BREAKER_LOCK = 7243100918;
const CAP_LOCK = 7243100919;

const conflict = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });

/** The admins' accounts (not the panel's: they can't get a push). Never fails. */
export async function notifyAdmins(title, body, data = {}) {
  try {
    const r = await db.query("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL");
    notify(
      r.rows.map((x) => x.id),
      { title, body, data: { type: 'finance_guard', ...data } },
    );
  } catch (e) {
    console.error('finance guard push failed', String(e?.message ?? e).slice(0, 200));
  }
}

// --- Acil durdurma ---------------------------------------------------------------------------------------------
const breakerView = (x) =>
  x
    ? { open: x.open, id: Number(x.id), source: x.source, reason: x.reason, detail: x.detail ?? {}, by: x.actor ?? null, at: x.created_at }
    : { open: false, id: null, source: null, reason: null, detail: {}, by: null, at: null };

/** The breaker now (its newest row; none: closed). */
export async function breakerOf(q = db) {
  return breakerView((await q.query('SELECT * FROM payout_breaker ORDER BY id DESC LIMIT 1')).rows[0]);
}

/**
 * Refuses (409 payouts_paused) while the breaker is open. `who` 'staff' tells staff why and where to look; 'user'
 * tells the person their diamonds are safe.
 */
export async function assertPayoutsOpen(q, who = 'staff') {
  const b = await breakerOf(q);
  if (!b.open) return;
  if (who === 'user') throw conflict(409, 'Ödemeler güvenlik kontrolü için kısa bir süre durduruldu. Elmasların hesabında güvende; biraz sonra tekrar dene.', 'payouts_paused');
  throw conflict(409, `Ödemeler acil durdurmada: ${b.reason}. Durdurma kalkmadan para gönderilmez; Ödeme güvenliği sayfasından bak (yalnız Süper yönetici kaldırır).`, 'payouts_paused', { breaker: b });
}

/**
 * Opens the breaker unless it is open already: in `c`'s transaction when given (it then stands only if that commits),
 * else in its own. Tells the admins. Returns { opened, breaker }.
 */
export async function openBreaker({ source, reason, detail = {}, actor = null, ip = '' }, c = null) {
  const run = async (c) => {
    await c.query('SELECT pg_advisory_xact_lock($1)', [BREAKER_LOCK]);
    const cur = await breakerOf(c);
    if (cur.open) return { opened: false, breaker: cur };
    const row = (await c.query('INSERT INTO payout_breaker (open, source, reason, detail, actor) VALUES (true, $1, $2, $3, $4) RETURNING *', [source, String(reason).slice(0, 500), JSON.stringify(detail), actor])).rows[0];
    await financeLog(c, { actor, action: 'breaker.open', target: 'payouts', before: { open: false }, after: { open: true, source, reason: row.reason }, detail, ip });
    return { opened: true, breaker: breakerView(row) };
  };
  const out = c ? await run(c) : await tx(run);
  if (out.opened) {
    console.error(`payout breaker opened (${source}): ${reason}`);
    notifyAdmins('Ödemeler acil durduruldu', `${reason}. Para çekme ve ajans ödemeleri, Jeton Noktası bozdurması duruyor; Ödeme güvenliği sayfasından bakın.`, { breaker: out.breaker.id });
  }
  return out;
}

// --- Hesap limitleri --------------------------------------------------------------------------------------------
const limitView = (x) =>
  x
    ? {
        id: Number(x.id),
        perRequest: x.per_request === null ? null : Number(x.per_request),
        daily: x.daily === null ? null : Number(x.daily),
        weekly: x.weekly === null ? null : Number(x.weekly),
        blocked: x.blocked,
        review: x.review,
        until: x.until,
        source: x.source,
        note: x.note,
        by: x.set_by ?? null,
        at: x.created_at,
      }
    : null;

/** An account's own limits in force now (the newest row not run out), or null. */
export async function limitsOf(q, userId) {
  return limitView((await q.query('SELECT * FROM payout_limits WHERE user_id = $1 AND (until IS NULL OR until > now()) ORDER BY id DESC LIMIT 1', [userId])).rows[0]);
}

/**
 * A new row of an account's limits: what `change` says over what is in force (the rest carries on, so an automatic
 * review never drops a limit staff set). Logged.
 */
async function setLimits(c, userId, change, { source, note, actor = null, until = null, ip = '' }) {
  const cur = await limitsOf(c, userId);
  const next = { perRequest: cur?.perRequest ?? null, daily: cur?.daily ?? null, weekly: cur?.weekly ?? null, blocked: cur?.blocked ?? false, review: cur?.review ?? false, ...change };
  const row = (
    await c.query(
      'INSERT INTO payout_limits (user_id, per_request, daily, weekly, blocked, review, until, source, note, set_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
      [userId, next.perRequest, next.daily, next.weekly, next.blocked, next.review, until, source, String(note).slice(0, 300), actor],
    )
  ).rows[0];
  await financeLog(c, { actor, action: 'limits.set', target: userId, before: cur, after: limitView(row), detail: { source, note }, ip });
  return limitView(row);
}

/** Diamonds this person turned into money today (Turkey time): open and paid requests, and their own sales to a Jeton Noktası (not one given back: migration 290). */
export async function cashedOutToday(q, userId) {
  const r = await q.query(
    `SELECT coalesce((SELECT sum(diamonds) FROM withdrawals WHERE user_id = $1 AND status IN ('pending', 'paid') AND created_at >= ${DAY_START}), 0)
          + coalesce((SELECT sum(t.diamonds) FROM coin_transfers t WHERE t.from_user = $1 AND t.kind = 'diamond_sale' AND t.agency_id IS NULL AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id) AND t.created_at >= ${DAY_START}), 0) AS n`,
    [userId],
  );
  return Number(r.rows[0].n);
}
/** The same for the app's week (Monday 00:00, Turkey time), for an account's own weekly limit. */
async function cashedOutWeek(q, userId) {
  const week = "(date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')";
  const r = await q.query(
    `SELECT coalesce((SELECT sum(diamonds) FROM withdrawals WHERE user_id = $1 AND status IN ('pending', 'paid') AND created_at >= ${week}), 0)
          + coalesce((SELECT sum(t.diamonds) FROM coin_transfers t WHERE t.from_user = $1 AND t.kind = 'diamond_sale' AND t.agency_id IS NULL AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id) AND t.created_at >= ${week}), 0) AS n`,
    [userId],
  );
  return Number(r.rows[0].n);
}

/**
 * The cash-out limits of one person turning `diamonds` into money (a request, a sale), inside its transaction with
 * their account row locked: their block, their own per-request, daily and weekly limits, and the platform's daily one.
 * Returns their limits (or null).
 */
export async function assertCashOutLimits(c, userId, diamonds) {
  const lim = await limitsOf(c, userId);
  if (lim?.blocked)
    throw conflict(403, "Hesabının nakde çevirme işlemleri güvenlik incelemesi için durduruldu. Elmasların hesabında güvende; Destek'e yazabilirsin.", 'payout_blocked');
  if (lim?.perRequest !== null && lim?.perRequest !== undefined && diamonds > lim.perRequest)
    throw conflict(400, `Hesabın için tek seferde en çok ${fmt(lim.perRequest)} elmas nakde çevrilebilir`, 'limit_request', { max: lim.perRequest });
  const daily = Math.min(live().withdrawDaily, lim?.daily ?? Number.MAX_SAFE_INTEGER);
  const today = await cashedOutToday(c, userId);
  if (today + diamonds > daily)
    throw conflict(409, `Bugün en çok ${fmt(daily)} elmas nakde çevrilebilir (çekim ve bozdurma birlikte); kalan ${fmt(Math.max(0, daily - today))} elmas. Sınır 00:00'da yenilenir`, 'daily_limit', {
      daily,
      left: Math.max(0, daily - today),
    });
  if (lim?.weekly !== null && lim?.weekly !== undefined) {
    const week = await cashedOutWeek(c, userId);
    if (week + diamonds > lim.weekly)
      throw conflict(409, `Hesabın için haftada en çok ${fmt(lim.weekly)} elmas nakde çevrilebilir; kalan ${fmt(Math.max(0, lim.weekly - week))} elmas`, 'weekly_limit', { weekly: lim.weekly });
  }
  return lim;
}

/**
 * The platform's daily payout total (payout_daily_usd): what staff started (Para çek) or approved (agency payouts)
 * today plus `usd` must fit. One at a time (CAP_LOCK, until the transaction ends), so two staff members starting at
 * once can't both pass the last dollars.
 */
export async function assertDailyCap(c, usd) {
  await c.query('SELECT pg_advisory_xact_lock($1)', [CAP_LOCK]);
  const cap = live().payoutDailyUsd;
  const used = Number(
    (
      await c.query(
        `SELECT coalesce((SELECT sum(usd) FROM withdrawals WHERE processing_at >= ${DAY_START} AND status IN ('pending', 'paid')), 0)
              + coalesce((SELECT sum(usd) FROM agency_payouts WHERE approved_at >= ${DAY_START} AND status IN ('ready', 'paid') AND bank_id IS NULL AND self_transfer IS NOT TRUE), 0) AS used`,
      )
    ).rows[0].used,
  );
  // In cents: the two sums are numeric(…, 2).
  const usedC = Math.round(used * 100);
  const usdC = Math.round(Number(usd) * 100);
  if (usedC + usdC > cap * 100)
    throw conflict(
      409,
      `Bugünkü ödeme tavanı dolu: ${usdText(usedC)} ödemeye alındı, tavan ${fmt(cap)} USD; bu ödeme ${usdText(usdC)}. Yarın 00:00'da açılır. Gerekirse Canlı ayarlar › Ödeme güvenliği'nden tavanı artırın.`,
      'daily_cap',
      { cap, used: usedC / 100, usd: usdC / 100 },
    );
}

// --- İnceleme ---------------------------------------------------------------------------------------------------
/**
 * Why `diamonds` of this person turning into money looks unusual now: [{ code, text }], empty when it doesn't (or when
 * it is under Canlı ayarlar › payout_review_usd). Read in their request's transaction. Bounded reads: the ledger and
 * gifts of the last 31 days through their time indexes.
 */
export async function reviewOf(q, userId, diamonds, { perUsd = live().diamondsPerUsd, lim = undefined } = {}) {
  const s = live();
  const out = [];
  const l = lim === undefined ? await limitsOf(q, userId) : lim;
  if (l?.review) out.push({ code: 'flagged', text: `Hesap incelemede: ${l.note}` });
  const cents = usdCentsOf(diamonds, perUsd);
  if (s.reviewUsd > 0 && cents < s.reviewUsd * 100) return out;
  // Diamonds worth the review threshold: a sudden rise or a single source smaller than that isn't a signal.
  const floor = Math.max(1, s.reviewUsd * perUsd);
  const u = (await q.query('SELECT created_at FROM users WHERE id = $1', [userId])).rows[0];
  if (s.reviewNewDays > 0 && u && Date.now() - new Date(u.created_at).getTime() < s.reviewNewDays * 86_400_000) {
    const days = Math.floor((Date.now() - new Date(u.created_at).getTime()) / 86_400_000);
    out.push({ code: 'new_account', text: `Hesap ${days} günlük (yeni hesap, ${s.reviewNewDays} günden yeni)` });
  }
  if (s.reviewSpikeX > 0) {
    // Diamonds that came in (gifts, paid minutes, bonuses, agency earnings), not ones given back from a request.
    const r = (
      await q.query(
        `WITH cut AS (SELECT id FROM ledger WHERE created_at >= now() - interval '31 days' ORDER BY created_at LIMIT 1)
         SELECT coalesce(sum(amount) FILTER (WHERE created_at >= now() - interval '1 day'), 0) AS last,
                coalesce(sum(amount) FILTER (WHERE created_at < now() - interval '1 day'), 0) AS before
           FROM ledger WHERE user_id = $1 AND currency = 'diamond' AND id >= coalesce((SELECT id FROM cut), 9223372036854775807)
            AND amount > 0 AND ref NOT LIKE 'wd:%' AND created_at >= now() - interval '31 days'`,
        [userId],
      )
    ).rows[0];
    const last = Number(r.last);
    const before = Number(r.before);
    if (last >= floor && last * 30 > s.reviewSpikeX * before)
      out.push({
        code: 'spike',
        text: before
          ? `Son 24 saatte ${fmt(last)} elmas geldi: önceki 30 günün günlük ortalamasının (${fmt(Math.round(before / 30))}) ${fmt(Math.floor((last * 30) / before))} katı`
          : `Son 24 saatte ${fmt(last)} elmas geldi; önceki 30 günde hiç gelmemiş`,
      });
  }
  if (s.reviewRingPct > 0) {
    const r = (
      await q.query(
        `SELECT sender, sum(total) AS n, sum(sum(total)) OVER () AS whole FROM gift_events
          WHERE recipient = $1 AND created_at >= now() - interval '30 days' AND total > 0 GROUP BY sender ORDER BY n DESC LIMIT 1`,
        [userId],
      )
    ).rows[0];
    const whole = Number(r?.whole ?? 0);
    const top = Number(r?.n ?? 0);
    if (whole >= floor && top * 100 >= s.reviewRingPct * whole) {
      const no = (await q.query('SELECT public_no::text AS no FROM users WHERE id = $1', [r.sender])).rows[0]?.no ?? null;
      out.push({ code: 'one_source', text: `Son 30 günün hediye elmasının %${Math.floor((top * 100) / whole)}'i tek kişiden (${no ?? 'bilinmeyen hesap'})`, sender: r.sender });
    }
  }
  return out;
}

/** Why an agency payout of `usd` looks unusual: its first one, or many times its biggest paid one before. */
export async function agencyReviewOf(q, agencyId, usd) {
  const s = live();
  const cents = Math.round(Number(usd) * 100);
  if (s.reviewUsd > 0 && cents < s.reviewUsd * 100) return [];
  const r = (await q.query("SELECT count(*) AS n, coalesce(max(usd), 0) AS top FROM agency_payouts WHERE agency_id = $1 AND status = 'paid' AND self_transfer IS NOT TRUE", [agencyId])).rows[0];
  const out = [];
  if (Number(r.n) === 0) out.push({ code: 'first_payout', text: `Ajansın ilk ödemesi: ${usdText(cents)}` });
  else if (s.reviewSpikeX > 0 && cents > s.reviewSpikeX * Math.round(Number(r.top) * 100))
    out.push({ code: 'payout_jump', text: `Önceki en büyük ödemenin (${usdText(Math.round(Number(r.top) * 100))}) ${fmt(Math.floor(cents / Math.round(Number(r.top) * 100)))} katı` });
  return out;
}

/** The review text staff read: the reasons, one per line. */
export const reviewText = (reasons) => reasons.map((x) => x.text).join('; ');

// --- Bağımsız doğrulama -----------------------------------------------------------------------------------------
/**
 * Refuses (409 verify_failed) when this person's own books don't add up (checkAccount), and then, once the refused
 * transaction is undone, blocks their cash-outs and tells the admins (error.afterRollback, core.mjs tx). `what` names
 * the payout for the record.
 */
export async function assertAccountVerified(c, userId, what) {
  const problems = await checkAccount(c, userId);
  if (!problems.length) return;
  const summary = problems.map((p) => p.message).join('; ');
  throw Object.assign(
    conflict(409, `Ödeme durduruldu: bu hesabın kayıtları tutmuyor (${summary}). Hesabın nakde çevirmesi kapatıldı; ekip incelemeden para gönderilmez.`, 'verify_failed', { problems }),
    {
      afterRollback: async (c2) => {
        await c2.query('BEGIN');
        try {
          await c2.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
          const cur = await limitsOf(c2, userId);
          if (!cur?.blocked) await setLimits(c2, userId, { blocked: true }, { source: 'verify', note: `Doğrulama tutmadı (${what}): ${summary}`.slice(0, 300) });
          await financeLog(c2, { action: 'verify.failed', target: userId, detail: { what, problems } });
          await c2.query('COMMIT');
        } catch (e) {
          await c2.query('ROLLBACK').catch(() => {});
          throw e;
        }
        notifyAdmins('Ödeme doğrulaması tutmadı', `${what}: ${summary}. Hesabın nakde çevirmesi kapatıldı.`, { user: userId });
      },
    },
  );
}

/** The same for an agency payout (checkAgencyPayout): refused, and marked for review once the refusal is undone. */
export async function assertAgencyPayoutVerified(c, payout) {
  const problems = await checkAgencyPayout(c, payout.id);
  if (!problems.length) return;
  const summary = problems.map((p) => p.message).join('; ');
  throw Object.assign(conflict(409, `Ödeme durduruldu: bu ajans ödemesinin kazanç kayıtları tutmuyor (${summary}). Ekip incelemeden onaylanmaz ve ödenmez.`, 'verify_failed', { problems }), {
    afterRollback: async (c2) => {
      await c2.query('BEGIN');
      try {
        await c2.query("UPDATE agency_payouts SET review = $2, review_at = now(), released_at = NULL, released_by = NULL WHERE id = $1 AND status IN ('pending', 'ready')", [
          payout.id,
          JSON.stringify([{ code: 'verify_failed', text: `Kazanç kayıtları tutmuyor: ${summary}` }]),
        ]);
        await financeLog(c2, { action: 'verify.failed', target: `agency_payout:${payout.id}`, detail: { agency: payout.agency_id, problems } });
        await c2.query('COMMIT');
      } catch (e) {
        await c2.query('ROLLBACK').catch(() => {});
        throw e;
      }
      notifyAdmins('Ajans ödemesi doğrulaması tutmadı', `Ödeme ${payout.id}: ${summary}`, { payout: Number(payout.id) });
    },
  });
}

// --- Süpürme: saatlik olağan dışı elmas artışı, inceleme yığılması ------------------------------------------------
const SWEEP_MS = Number(process.env.FINANCE_SWEEP_MS ?? 5 * 60_000);
/** Reviews and blocks in an hour that open the breaker: many at once is an attack or a bug, not bad luck. */
export const REVIEW_BURST = Number(process.env.FINANCE_REVIEW_BURST ?? 15);
let sweepTimer = null;

/**
 * One round: an account that got more than Canlı ayarlar › diamond_spike_hour diamonds in the last hour has its
 * cash-outs put under review for 7 days (once; a staff decision since then stands) and the admins hear of it; more
 * than REVIEW_BURST reviews and blocks in the last hour open the breaker. Returns what it did.
 */
export async function financeSweep() {
  const s = live();
  const out = { flagged: [], burst: false };
  if (s.diamondSpikeHour > 0) {
    const r = await db.query(
      `SELECT l.user_id, sum(l.amount) AS n FROM ledger l
        WHERE l.currency = 'diamond' AND l.amount > 0 AND l.created_at > now() - interval '1 hour' AND l.ref NOT LIKE 'wd:%' AND ${notCrew('l.user_id')}
        GROUP BY l.user_id HAVING sum(l.amount) > $1 ORDER BY n DESC LIMIT 50`,
      [s.diamondSpikeHour],
    );
    for (const x of r.rows) {
      const done = await tx(async (c) => {
        await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [x.user_id]);
        // Once per rise: a flag of the last day (any source) or a staff decision since then stands.
        const recent = await c.query("SELECT 1 FROM payout_limits WHERE user_id = $1 AND created_at > now() - interval '1 day' LIMIT 1", [x.user_id]);
        if (recent.rowCount) return false;
        await setLimits(c, x.user_id, { review: true }, { source: 'anomaly', note: `Son 1 saatte ${fmt(Number(x.n))} elmas geldi (sınır ${fmt(s.diamondSpikeHour)})`, until: new Date(Date.now() + 7 * 86_400_000) });
        return true;
      });
      if (done) {
        out.flagged.push({ user: x.user_id, diamonds: Number(x.n) });
        notifyAdmins('Olağan dışı elmas artışı', `Bir hesaba son 1 saatte ${fmt(Number(x.n))} elmas geldi; nakde çevirmesi 7 gün incelemeye alındı.`, { user: x.user_id });
      }
    }
  }
  const burst = Number(
    (
      await db.query(
        `SELECT (SELECT count(*) FROM withdrawals WHERE review_at > now() - interval '1 hour')
              + (SELECT count(*) FROM agency_payouts WHERE review_at > now() - interval '1 hour')
              + (SELECT count(*) FROM payout_limits WHERE source <> 'staff' AND created_at > now() - interval '1 hour') AS n`,
      )
    ).rows[0].n,
  );
  if (REVIEW_BURST > 0 && burst >= REVIEW_BURST) {
    const o = await openBreaker({ source: 'anomaly', reason: `Son 1 saatte ${fmt(burst)} ödeme incelemeye alındı ya da hesap durduruldu (sınır ${fmt(REVIEW_BURST)})`, detail: { burst } });
    out.burst = o.opened;
  }
  return out;
}
export function startFinanceSweep() {
  if (sweepTimer || !(SWEEP_MS > 0)) return;
  sweepTimer = setInterval(() => financeSweep().catch((e) => console.error('finance sweep failed', String(e?.message ?? e).slice(0, 200))), SWEEP_MS);
  sweepTimer.unref();
}

// --- Geçmiş denetimi --------------------------------------------------------------------------------------------
let auditRun = null;
/** Every money check over every row ever written (since 0: the stricter ones too), recorded in finance_audits. */
async function runAudit(actor) {
  const started = new Date();
  let problems = [];
  let error = null;
  const c = await db.connect();
  try {
    await c.query('BEGIN READ ONLY');
    await longJob(c);
    problems = await checkMoney(c, { since: 0 });
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    error = String(e?.message ?? e).slice(0, 500);
  } finally {
    c.release();
  }
  const count = problems.reduce((n, p) => n + p.count, 0);
  const row = (
    await db.query('INSERT INTO finance_audits (actor, started_at, ms, count, problems, error) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [actor, started, Date.now() - started.getTime(), count, JSON.stringify(problems), error])
  ).rows[0];
  if (count) notifyAdmins('Geçmiş denetimi: tutarsızlık bulundu', `${fmt(count)} kayıt tutmuyor: ${problems.map((p) => p.message).join('; ')}`.slice(0, 300), { audit: Number(row.id) });
  return row;
}
const auditView = (a) => ({ id: Number(a.id), by: a.actor, startedAt: a.started_at, finishedAt: a.finished_at, ms: a.ms, count: a.count, problems: a.problems, error: a.error });

// --- Routes -----------------------------------------------------------------------------------------------------
async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
/** An account from input: its id, or the 8-digit number staff read in the app. */
async function accountOf(q, v) {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : typeof v === 'number' ? String(v) : '';
  const r = UUID.test(s)
    ? await q.query('SELECT id, name, public_no::text AS no FROM users WHERE id = $1', [s])
    : /^\d{1,12}$/.test(s)
      ? await q.query('SELECT id, name, public_no::text AS no FROM users WHERE public_no = $1::bigint', [s])
      : { rows: [] };
  if (!r.rows[0]) throw new HttpError(404, 'Hesap bulunamadı');
  return r.rows[0];
}
const limitValue = (v, what) => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const n = int(v, 0, 1_000_000_000_000);
  if (n === null) throw new HttpError(400, `${what} 0 ya da pozitif tam sayı olmalı (boş: sınır yok)`);
  return n;
};

export const financeGuardRoutes = {
  async 'GET /api/admin/finance/guard'(req) {
    await admin(req);
    const s = live();
    const [breaker, history, today, reviews, blocked, log] = await Promise.all([
      breakerOf(),
      db.query('SELECT * FROM payout_breaker ORDER BY id DESC LIMIT 20'),
      db.query(
        `SELECT coalesce((SELECT sum(usd) FROM withdrawals WHERE processing_at >= ${DAY_START} AND status IN ('pending', 'paid')), 0) AS withdrawals,
                coalesce((SELECT sum(usd) FROM agency_payouts WHERE approved_at >= ${DAY_START} AND status IN ('ready', 'paid') AND bank_id IS NULL AND self_transfer IS NOT TRUE), 0) AS agencies`,
      ),
      db.query(
        `SELECT (SELECT count(*) FROM withdrawals WHERE review IS NOT NULL AND released_at IS NULL AND status = 'pending') AS withdrawals,
                (SELECT count(*) FROM agency_payouts WHERE review IS NOT NULL AND released_at IS NULL AND status IN ('pending', 'ready')) AS agencies`,
      ),
      db.query(
        `SELECT l.*, u.name, u.public_no::text AS no FROM (SELECT DISTINCT ON (user_id) * FROM payout_limits WHERE until IS NULL OR until > now() ORDER BY user_id, id DESC) l
           JOIN users u ON u.id = l.user_id WHERE l.blocked OR l.review ORDER BY l.id DESC LIMIT 200`,
      ),
      db.query('SELECT count(*) AS n, max(id) AS last FROM finance_log'),
    ]);
    return {
      breaker,
      history: history.rows.map(breakerView),
      limits: { withdrawDaily: s.withdrawDaily, withdrawMax: s.withdrawMax, withdrawWeekly: s.withdrawWeekly, payoutDailyUsd: s.payoutDailyUsd, financeTwoPerson: s.financeTwoPerson !== 0 },
      review: { usd: s.reviewUsd, spikeX: s.reviewSpikeX, newDays: s.reviewNewDays, ringPct: s.reviewRingPct, diamondSpikeHour: s.diamondSpikeHour },
      today: { withdrawalsUsd: Number(today.rows[0].withdrawals), agenciesUsd: Number(today.rows[0].agencies), capUsd: s.payoutDailyUsd },
      reviews: { withdrawals: Number(reviews.rows[0].withdrawals), agencyPayouts: Number(reviews.rows[0].agencies) },
      accounts: blocked.rows.map((x) => ({ user: { id: x.user_id, name: x.name, publicNo: x.no }, ...limitView(x) })),
      log: { count: Number(log.rows[0].n), lastId: log.rows[0].last === null ? null : Number(log.rows[0].last) },
    };
  },

  /**
   * open true: any admin stops every payout now (a reason). open false: only a super admin, with a reason, and only
   * once the money checks are clean now (force true lifts it anyway, recorded as such).
   */
  async 'POST /api/admin/finance/breaker'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    if (typeof b.open !== 'boolean') throw new HttpError(400, 'open true veya false olmalı');
    const reason = text(b.reason, 3, 300, 'Neden');
    const ip = clientIp(req);
    if (b.open) {
      const o = await openBreaker({ source: 'manual', reason, actor: a.id, ip, detail: { ...panelDetail(a) } });
      return { breaker: o.breaker, changed: o.opened };
    }
    if (!superAdmin(a)) throw conflict(403, 'Acil durdurmayı yalnız Süper yönetici kaldırabilir.', 'super_only');
    const force = b.force === true;
    // The money checks now, waited for (alerts.mjs, imported here: it imports this file).
    const { moneyCheck } = await import('./alerts.mjs');
    const m = await moneyCheck({ force: true, wait: true });
    if (!force && (m.error || m.problems.length))
      throw conflict(409, `Para denetimi hâlâ tutarsızlık buluyor (${m.error ?? m.problems.map((p) => p.message).join('; ')}). Önce düzeltin; yine de kaldıracaksanız nedenini yazıp zorla kaldırın.`, 'still_mismatch', {
        problems: m.problems,
      });
    const out = await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock($1)', [BREAKER_LOCK]);
      const cur = await breakerOf(c);
      if (!cur.open) return { breaker: cur, changed: false };
      const row = (await c.query("INSERT INTO payout_breaker (open, source, reason, detail, actor) VALUES (false, 'manual', $1, $2, $3) RETURNING *", [reason, JSON.stringify({ forced: force, ...panelDetail(a) }), a.id])).rows[0];
      await financeLog(c, { actor: a.id, action: 'breaker.close', target: 'payouts', before: { open: true, source: cur.source, reason: cur.reason }, after: { open: false }, detail: { reason, forced: force, moneyCheck: { at: m.at, problems: m.problems.length }, ...panelDetail(a) }, ip });
      return { breaker: breakerView(row), changed: true };
    });
    if (out.changed) notifyAdmins('Ödemeler yeniden açıldı', `${a.name}: ${reason}${force ? ' (zorla)' : ''}`, { breaker: out.breaker.id });
    return out;
  },

  async 'GET /api/admin/finance/limits'(req, url) {
    await admin(req);
    const who = await accountOf(db, url.searchParams.get('user'));
    const h = await db.query('SELECT * FROM payout_limits WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [who.id]);
    return { user: { id: who.id, name: who.name, publicNo: who.no }, limits: await limitsOf(db, who.id), history: h.rows.map(limitView), today: await cashedOutToday(db, who.id) };
  },

  /**
   * An account's own limits (null: the platform's), a block or a review of its cash-outs, with a note; `days` makes it
   * run out. Nobody sets their own. Recorded in the finance log.
   */
  async 'POST /api/admin/finance/limits'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const note = text(b.note, 3, 300, 'Not');
    const change = {};
    for (const [k, what] of [
      ['perRequest', 'Tek seferde en çok'],
      ['daily', 'Günlük en çok'],
      ['weekly', 'Haftalık en çok'],
    ]) {
      const v = limitValue(b[k], what);
      if (v !== undefined) change[k] = v;
    }
    for (const k of ['blocked', 'review']) {
      if (b[k] === undefined) continue;
      if (typeof b[k] !== 'boolean') throw new HttpError(400, `${k} true veya false olmalı`);
      change[k] = b[k];
    }
    if (!Object.keys(change).length) throw new HttpError(400, 'Değişiklik yok');
    const days = b.days === undefined || b.days === null ? null : int(b.days, 1, 365);
    if (b.days !== undefined && b.days !== null && days === null) throw new HttpError(400, 'Süre 1–365 gün olmalı');
    const ip = clientIp(req);
    return tx(async (c) => {
      const who = await accountOf(c, b.user);
      if (ownAccounts(a).includes(who.id)) throw conflict(403, 'Kendi hesabının limitlerini değiştiremezsin; başka bir yetkili değiştirsin.', 'own_account');
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [who.id]);
      const limits = await setLimits(c, who.id, change, { source: 'staff', note, actor: a.id, until: days ? new Date(Date.now() + days * 86_400_000) : null, ip });
      await c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)', [a.id, 'finance.limits', who.id, JSON.stringify({ change, note, days, ...panelDetail(a) }), ip]);
      return { user: { id: who.id, name: who.name, publicNo: who.no }, limits };
    });
  },

  /** A reviewed Para çek request may be started; with the two-person rule, by someone other than the one who released it. */
  async 'POST /api/admin/withdrawals/release'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz talep');
    const note = text(b.note, 3, 300, 'Not');
    const ip = clientIp(req);
    return tx(async (c) => {
      const w = (await c.query('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!w) throw new HttpError(404, 'Talep bulunamadı');
      if (ownAccounts(a).includes(w.user_id)) throw conflict(403, 'Kendi çekim talebini inceleyemezsin', 'own_account');
      if (w.status !== 'pending') throw new HttpError(409, 'Bu talep zaten sonuçlandı');
      if (!w.review || w.released_at) return { withdrawal: { id, released: !!w.released_at } };
      await c.query('UPDATE withdrawals SET released_at = now(), released_by = $2, release_note = $3 WHERE id = $1', [id, a.id, note]);
      await financeLog(c, { actor: a.id, action: 'withdrawal.release', target: `withdrawal:${id}`, before: { review: w.review }, after: { released: true }, detail: { user: w.user_id, diamonds: Number(w.diamonds), usd: Number(w.usd), note, ...panelDetail(a) }, ip });
      await c.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'withdrawal.release', $2, $3, $4)", [a.id, w.user_id, JSON.stringify({ withdrawal: id, note, review: w.review, ...panelDetail(a) }), ip]);
      return { withdrawal: { id, released: true } };
    });
  },

  async 'POST /api/admin/agency/payouts/release'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz ödeme');
    const note = text(b.note, 3, 300, 'Not');
    const ip = clientIp(req);
    return tx(async (c) => {
      const p = (await c.query('SELECT p.*, g.owner_id FROM agency_payouts p JOIN agencies g ON g.id = p.agency_id WHERE p.id = $1 FOR UPDATE OF p', [id])).rows[0];
      if (!p) throw new HttpError(404, 'Ödeme talebi bulunamadı');
      if (ownAccounts(a).includes(p.owner_id) || ownAccounts(a).includes(p.requested_by)) throw conflict(403, 'Kendi ajansının ödemesini inceleyemezsin', 'own_account');
      if (!['pending', 'ready'].includes(p.status)) throw new HttpError(409, 'Bu ödeme zaten sonuçlandı');
      if (!p.review || p.released_at) return { payout: { id, released: !!p.released_at } };
      await c.query('UPDATE agency_payouts SET released_at = now(), released_by = $2, release_note = $3 WHERE id = $1', [id, a.id, note]);
      await financeLog(c, { actor: a.id, action: 'agency_payout.release', target: `agency_payout:${id}`, before: { review: p.review }, after: { released: true }, detail: { agency: p.agency_id, amount: Number(p.amount), usd: Number(p.usd), note, ...panelDetail(a) }, ip });
      return { payout: { id, released: true } };
    });
  },

  /** The finance log, newest first, and whether its chain holds (the whole of it: a small table). */
  async 'GET /api/admin/finance/log'(req, url) {
    await admin(req);
    const before = url.searchParams.get('before');
    const from = before === null || before === '' ? Number.MAX_SAFE_INTEGER : int(Number(before), 1, Number.MAX_SAFE_INTEGER);
    if (from === null) throw new HttpError(400, 'Geçersiz sayfa');
    const raw = url.searchParams.get('limit');
    const n = raw === null || raw === '' ? 50 : int(Number(raw), 1, 200);
    if (n === null) throw new HttpError(400, 'Sayfa boyutu 1–200 olmalı');
    const r = await db.query('SELECT f.*, u.name AS actor_name FROM finance_log f LEFT JOIN users u ON u.id = f.actor WHERE f.id < $1 ORDER BY f.id DESC LIMIT $2', [from, n]);
    const chain = await checkMoney(db, { only: ['financelog'] });
    return {
      rows: r.rows.map((x) => ({ id: Number(x.id), at: x.created_at, actor: x.actor ? { id: x.actor, name: x.actor_name ?? null } : null, action: x.action, target: x.target, before: x.before, after: x.after, detail: x.detail, hash: x.hash, prevHash: x.prev_hash })),
      next: r.rows.length === n ? Number(r.rows.at(-1).id) : null,
      chain: { ok: !chain.length, problems: chain },
    };
  },

  /** Every money check over all of history, in the background; the result is recorded (GET …/audits). Reads only. */
  async 'POST /api/admin/finance/audit'(req) {
    const a = await admin(req);
    const wait = (await readJson(req)).wait === true;
    if (!auditRun) {
      auditRun = runAudit(a.id)
        .catch((e) => console.error('finance audit failed', String(e?.message ?? e).slice(0, 200)))
        .finally(() => (auditRun = null));
      await db.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'finance.audit', NULL, $2, $3)", [a.id, JSON.stringify({ ...panelDetail(a) }), clientIp(req)]);
    }
    if (wait && auditRun) await auditRun;
    const last = (await db.query('SELECT * FROM finance_audits ORDER BY id DESC LIMIT 1')).rows[0];
    return { running: !!auditRun, audit: last ? auditView(last) : null };
  },

  async 'GET /api/admin/finance/audits'(req) {
    await admin(req);
    const r = await db.query('SELECT * FROM finance_audits ORDER BY id DESC LIMIT 30');
    return { running: !!auditRun, audits: r.rows.map(auditView), checks: Object.keys(MONEY_CHECKS) };
  },
};
