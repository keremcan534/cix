// Alarms behind /api/health (docs/SUNUCU.md, "Hata izleme ve acil durum"). The uptime check (uptime.yml) fails,
// and GitHub e-mails, when the health answer carries any warning code. The public answer has the codes only;
// GET /api/admin/alerts (admin) has the details: who, how much, since when.
//
//   disk_low            free space on / under ALERT_DISK_FREE_PCT % (15)
//   backup_failed       the last nightly backup (infra/backup.sh) did not finish: a database could not be backed up, or
//                       the copy did not leave the server; the message says which. The next good run ends it
//   backup_stale        no good backup for more than ALERT_BACKUP_STALE_H hours (26): it did not run at all
//   errors_5xx          more than ALERT_5XX_15M server errors (5xx) in the last 15 minutes (20)
//   finance_sync_stale  FINANCE_API_KEY is set but the last good round is older than 15 minutes (or never), or the
//                       rounds run but something has waited unsent longer than ALERT_FINANCE_LAG_MIN minutes (the
//                       stale minutes by default): the oldest ledger row not read or event queued (finance-sync.mjs)
//   finance_sync_failed events the finance panel refused are waiting (finance_sync_failed)
//   refunds_high        more than ALERT_REFUNDS_1H store refunds in the last hour (3)
//   refund_unrecovered  a store refund in the last ALERT_REFUND_LOSS_H hours (24) left diamonds with the people the
//                       coins were gifted to (their lock had opened): the details name the payer and those earners
//   refund_contact_open a store refund in the last 90 days that no staff member has marked as followed up with the
//                       buyer (refunds.mjs İade edenler, POST /api/admin/purchases/refund-contact)
//   refund_sync_stale   GOOGLE_SERVICE_ACCOUNT is set but the Google Play refund check (refunds.mjs) is off
//                       (GOOGLE_VOIDED_POLL_MIN=0) or hasn't finished a round in 3 intervals since the API started
//   refund_sync_failed  the last Google Play refund round failed, or a refund in it did (store_refund_sync.last_error)
//   diamonds_spike      one account received more than ALERT_DIAMONDS_1H diamonds in the last hour (500.000)
//   test_topups_high    more than ALERT_TEST_TOPUP_1H coins of test top-ups in the last hour (500.000; not the
//                       test server's own admin fill, index.mjs fillTestAdmin)
//   mail_quota_high     today's e-mail codes passed ALERT_MAIL_QUOTA_PCT % (80) of the free daily quota of the mail
//                       providers (mail.mjs); at 100 % e-mail sign-in stops until midnight UTC
//   mail_failing        the last 10 e-mail codes could not be sent by any provider
//   money_mismatch      the money checks (money-check.mjs) found balances, ledger rows, coin lots or diamond locks
//                       that don't add up; they run in the background every MONEY_CHECK_MIN minutes (60; 0 = off)
//                       on the accounts touched since migration 071, and this uses the last finished run
//   verify_minor        an ID check (verify.mjs) says the person is under 18 and staff haven't decided it yet: the
//                       account should be closed (an 18+ app; docs/YUZ_DOGRULAMA.md)
//   report_minor        someone reported an account as under 18 and staff haven't handled the report yet (the
//                       panel's report queue): an 18+ app, looked at before other reports
//   family_suspicious   unlooked-at suspicious family activity reached Canlı ayarlar family_guard_alert (20;
//                       family-guard.mjs; the panel's Aileler › Şüpheli)
//   support_ai_limit    Destek's AI is on and its total or today's limit is spent: general questions wait for staff too
//                       (support-ai.mjs; raise the limit or switch it off in Canlı ayarlar › Destek)
//   support_ai_failing  Destek's AI is on but paused: the API refused the key, the credit is used up, or calls keep failing
//   payout_two_person_off  the agency payouts' two-person rule (agency settings payout_policy.two_person) was switched
//                       off (from on) in the last 24 hours: whoever approves a payout may then mark it paid too; a
//                       later save of the policy while it stays off raises nothing again
//   payouts_paused      the payout breaker is open (finance-guard.mjs): no Para çek or agency payout is started or
//                       paid and no diamond is sold to a Jeton Noktası until a super admin closes it; the money checks
//                       open it when they find a problem
//   payout_review       Para çek requests or agency payouts the server held for a staff member's review
//   alerts_error        the checks themselves failed (see the API log)
//
// The checks read the last hour of the ledger, so the public answer is computed at most once a minute
// (ALERT_CACHE_S): the health endpoint has no rate limit.
import { live } from './live-settings.mjs';
import { familyRulesOf } from './live-registry.mjs';
import fs from 'node:fs';

import { HttpError, auth, db, env, longJob } from './core.mjs';
import { MAIL_DAILY, mailFailing, mailProviders } from './mail.mjs';
import { checkMoney, moneyCheckState, moneyMark } from './money-check.mjs';
import { breakerOf, openBreaker } from './finance-guard.mjs';
import { lastFailures, recent5xx } from './reporting.mjs';
import { VOIDED_ROUND_MS } from './refunds.mjs';
import { feedLag } from './finance-sync.mjs';
import { supportAiState } from './support-ai.mjs';
import { notCrew } from './crew-rule.mjs';

const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
const T = {
  diskFreePct: num(env.ALERT_DISK_FREE_PCT, 15),
  backupStaleH: num(env.ALERT_BACKUP_STALE_H, 26),
  errors15m: num(env.ALERT_5XX_15M, 20),
  financeStaleMin: num(env.ALERT_FINANCE_STALE_MIN, 15),
  financeLagMin: num(env.ALERT_FINANCE_LAG_MIN, num(env.ALERT_FINANCE_STALE_MIN, 15)),
  refunds1h: num(env.ALERT_REFUNDS_1H, 3),
  refundLossH: num(env.ALERT_REFUND_LOSS_H, 24),
  diamonds1h: num(env.ALERT_DIAMONDS_1H, 500_000),
  testTopup1h: num(env.ALERT_TEST_TOPUP_1H, 500_000),
  mailQuotaPct: num(env.ALERT_MAIL_QUOTA_PCT, 80),
  moneyMin: num(env.MONEY_CHECK_MIN, 60),
  // Web mağazası (web-store*.mjs): webhooks refused in an hour (bad signatures: someone forging, or a wrong key), a
  // paid order held longer than this many hours, chargebacks in a day.
  storeRejected1h: num(env.ALERT_STORE_REJECTED_1H, 20),
  storeHeldH: num(env.ALERT_STORE_HELD_H, 24),
  storeChargebacks24h: num(env.ALERT_STORE_CHARGEBACKS_24H, 1),
};
const CACHE_MS = num(env.ALERT_CACHE_S, 60) * 1000;
const FINANCE_ON = !!env.FINANCE_API_KEY;
const STARTED = Date.now();

// The money checks never run in the health answer's path. A run starts when the last one is MONEY_CHECK_MIN old; the
// alerts use the last finished run (none yet right after a start). An hourly run reads what was written since the
// last clean run (money-check.mjs `after`, money_check_from.window_from); once every MONEY_CHECK_FULL_H hours (and
// until a first clean run) it reads the whole watched part, as every run did before. A run that finds a problem
// doesn't move the window on, so the problem shows again on every run until it is fixed.
const FULL_H = num(env.MONEY_CHECK_FULL_H, 24);
let money = { at: null, ms: 0, since: 0, after: null, full: true, problems: [], error: null };
let moneyRun = null;
async function runMoney({ since, after = null, keep = false }) {
  const started = Date.now();
  let r;
  let mark = null;
  const c = await db.connect().catch((e) => ({ failed: e }));
  if (c.failed) r = { problems: [], error: c.failed.message };
  else {
    try {
      mark = await moneyMark(c);
      // A read-only transaction without the pool's statement limit (core.mjs PG_LIMITS): the full run may take long.
      await c.query('BEGIN READ ONLY');
      await longJob(c);
      r = { problems: await checkMoney(c, { since, after }), error: null };
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      r = { problems: [], error: e.message };
    } finally {
      c.release();
    }
  }
  if (r.error) console.error('money check failed', r.error);
  if (r.problems.length) console.error(`money check: ${r.problems.map((p) => `${p.code} ${p.count}`).join(', ')}`);
  if (keep && mark && !r.error && !r.problems.length) {
    await db
      .query('UPDATE money_check_from SET window_from = $1, full_at = CASE WHEN $2 THEN $1 ELSE full_at END WHERE id = 1', [mark, !after])
      .catch((e) => console.error('money check window', e.message));
  }
  return { at: new Date().toISOString(), ms: Date.now() - started, since, after: after && new Date(after).toISOString(), full: !after, ...r };
}
/** The next scheduled run: the hourly window, or the whole watched part when its day has come. */
async function nextRun() {
  const s = await moneyCheckState(db);
  const fullDue = !s.windowFrom || !s.fullAt || (FULL_H > 0 && Date.now() - new Date(s.fullAt).getTime() >= FULL_H * 3_600_000);
  return { since: s.since, after: fullDue ? null : s.windowFrom, keep: true };
}
/**
 * The last finished money check of the watched accounts; starts a new one in the background when due (or
 * `force`d), and `wait` waits for it. `all`: every account and ledger row now, migration 071's past included (on
 * request only; the alerts keep watching their part).
 */
export async function moneyCheck({ force = false, wait = false, all = false } = {}) {
  if (all) return runMoney({ since: 0 });
  const due = T.moneyMin > 0 && (!money.at || Date.now() - new Date(money.at).getTime() >= T.moneyMin * 60_000);
  if ((due || force) && !moneyRun) {
    moneyRun = nextRun()
      .then(runMoney)
      .then(async (run) => {
        money = run;
        // Acil durdurma (finance-guard.mjs): books that don't add up stop every payout until a super admin looks.
        if (run.problems.length)
          await openBreaker({
            source: 'money_check',
            reason: `Para denetimi ${run.problems.reduce((n, p) => n + p.count, 0)} tutarsızlık buldu (${run.problems.map((p) => p.code).join(', ')})`,
            detail: { checkedAt: run.at, problems: run.problems.map((p) => ({ code: p.code, count: p.count, message: p.message })) },
          }).catch((e) => console.error('payout breaker', e.message));
        return run;
      })
      .finally(() => (moneyRun = null));
  }
  if (wait && moneyRun) return moneyRun;
  return money;
}

/** The nightly backup (backup_state, written by infra/backup.sh): what checkAll says about it. */
async function backupWarnings() {
  const b = (await db.query('SELECT ok_at, failed_at, error, extract(epoch FROM now() - ok_at) / 3600 AS hours FROM backup_state WHERE id = 1')).rows[0];
  const details = { okAt: b?.ok_at ?? null, failedAt: b?.failed_at ?? null };
  if (b?.failed_at) return [{ code: 'backup_failed', message: `Gece yedeği tamamlanmadı: ${b.error}`, value: b.failed_at, threshold: null, details }];
  if (!b || Number(b.hours) > T.backupStaleH)
    return [{ code: 'backup_stale', message: b ? `Gece yedeği ${Math.floor(Number(b.hours))} saattir alınmadı` : 'Gece yedeğinin kaydı yok', value: b?.ok_at ?? null, threshold: T.backupStaleH, details }];
  return [];
}

/** Every check, with its details. Each warning: { code, message (Turkish), value, threshold, details? }. */
export async function checkAll() {
  const out = [];
  const add = (code, message, value, threshold, details) => out.push({ code, message, value, threshold, ...(details ? { details } : {}) });

  try {
    const s = fs.statfsSync('/');
    const pct = Math.round((Number(s.bavail) / Number(s.blocks)) * 1000) / 10;
    if (pct < T.diskFreePct) add('disk_low', `Diskte %${pct} boş yer kaldı`, pct, T.diskFreePct);
  } catch (e) {
    add('alerts_error', `Disk okunamadı: ${e.message}`, null, null);
  }

  out.push(...(await backupWarnings()));

  const errors = recent5xx(15 * 60_000);
  if (errors > T.errors15m) add('errors_5xx', `Son 15 dakikada ${errors} sunucu hatası`, errors, T.errors15m, lastFailures(10));

  if (FINANCE_ON) {
    const s = (await db.query('SELECT last_ok_at, last_error, now() - last_ok_at > make_interval(mins => $1) AS stale FROM finance_sync WHERE id = 1', [T.financeStaleMin])).rows[0];
    if (!s?.last_ok_at || s.stale)
      add('finance_sync_stale', 'Finans paneline aktarım durdu', s?.last_ok_at ?? null, T.financeStaleMin, { lastOkAt: s?.last_ok_at ?? null, lastError: s?.last_error ?? null });
    else {
      // The rounds run, but can they keep up? What waits unsent longest says (a backlog, a panel that keeps failing).
      const lag = await feedLag();
      const min = lag.behindSince ? (Date.now() - lag.behindSince.getTime()) / 60_000 : 0;
      if (lag.behindSince && min > T.financeLagMin)
        add('finance_sync_stale', `Finans paneli ${Math.floor(min)} dakikadır geride`, Math.floor(min), T.financeLagMin, {
          behindSince: lag.behindSince,
          behind: lag.behind,
          queued: lag.queued,
          lastOkAt: s.last_ok_at,
          lastError: s.last_error ?? null,
        });
    }
  }
  const failed = Number((await db.query('SELECT count(*) AS n FROM finance_sync_failed')).rows[0].n);
  if (failed > 0) add('finance_sync_failed', `Finans panelinin reddettiği ${failed} olay bekliyor`, failed, 0);

  const refunds = (await db.query("SELECT target, detail, created_at FROM audit_events WHERE action = 'purchase.refund' AND created_at > now() - interval '1 hour' ORDER BY id DESC")).rows;
  if (refunds.length > T.refunds1h)
    add(
      'refunds_high',
      `Son 1 saatte ${refunds.length} mağaza iadesi`,
      refunds.length,
      T.refunds1h,
      refunds.slice(0, 20).map((r) => ({ user: r.target, purchase: r.detail?.purchase ?? null, coins: r.detail?.coins ?? null, at: r.created_at })),
    );

  // Store refunds nobody has followed up yet (refunds.mjs İade edenler): staff reach every buyer who refunds (owners, 11 Dec 2026).
  const uncalled = (
    await db.query(
      `SELECT (SELECT count(*) FROM purchases WHERE status = 'refunded' AND refund_contacted_at IS NULL AND refunded_at > now() - interval '90 days')
            + (SELECT count(*) FROM vip_subscriptions WHERE NOT test AND refund_contacted_at IS NULL AND refunded_at > now() - interval '90 days') AS n`,
    )
  ).rows[0];
  if (Number(uncalled.n) > 0) add('refund_contact_open', `${Number(uncalled.n)} mağaza iadesinde kişiyle henüz iletişime geçilmedi (İadeler › İade edenler)`, Number(uncalled.n), 0);

  // Chargebacks and refunds that come after the store lock: the platform pays for the diamonds that stayed.
  const losses = (
    await db.query(
      `SELECT target, detail, created_at FROM audit_events
        WHERE action = 'purchase.refund' AND created_at > now() - $1 * interval '1 hour' AND (detail->>'unrecoveredDiamonds')::bigint > 0
        ORDER BY id DESC`,
      [T.refundLossH],
    )
  ).rows;
  if (losses.length) {
    const lost = losses.reduce((a, r) => a + Number(r.detail.unrecoveredDiamonds), 0);
    add(
      'refund_unrecovered',
      `Son ${T.refundLossH} saatte ${losses.length} mağaza iadesinde ${lost.toLocaleString('tr-TR')} elmas geri alınamadı (hediye edilip kullanılabilir olmuştu)`,
      lost,
      0,
      losses.slice(0, 20).map((r) => ({ payer: r.target, purchase: r.detail.purchase ?? null, diamonds: Number(r.detail.unrecoveredDiamonds), earners: r.detail.unrecoveredBy ?? [], source: r.detail.source ?? null, at: r.created_at })),
    );
  }

  // Google Play refunds and chargebacks are taken back only while the voided-purchases rounds run and succeed.
  if (env.GOOGLE_SERVICE_ACCOUNT) {
    const s = (await db.query("SELECT last_ok_at, last_error FROM store_refund_sync WHERE store = 'google'")).rows[0];
    const details = { everyMin: VOIDED_ROUND_MS / 60_000, lastOkAt: s?.last_ok_at ?? null, lastError: s?.last_error ?? null };
    // The first round runs at most a minute after the API starts: the start counts as a good round, so a restart
    // isn't a warning, and three rounds missed after it are.
    const since = Math.max(STARTED, s?.last_ok_at ? new Date(s.last_ok_at).getTime() : 0);
    const late = 3 * VOIDED_ROUND_MS + Math.min(VOIDED_ROUND_MS, 60_000);
    if (!VOIDED_ROUND_MS) add('refund_sync_stale', 'Google Play iade kontrolü kapalı (GOOGLE_VOIDED_POLL_MIN=0)', null, 0, details);
    else if (Date.now() - since > late) add('refund_sync_stale', 'Google Play iade kontrolü durdu', details.lastOkAt, late / 60_000, details);
    if (s?.last_error) add('refund_sync_failed', `Google Play iade kontrolü hata verdi: ${s.last_error.slice(0, 200)}`, null, null, details);
  }

  const top = (
    await db.query(
      `SELECT l.user_id, u.name, sum(l.amount) AS n FROM ledger l JOIN users u ON u.id = l.user_id
        WHERE l.currency = 'diamond' AND l.amount > 0 AND l.created_at > now() - interval '1 hour' AND ${notCrew('l.user_id')}
        GROUP BY l.user_id, u.name HAVING sum(l.amount) > $1 ORDER BY n DESC LIMIT 10`,
      [T.diamonds1h],
    )
  ).rows;
  if (top.length)
    add(
      'diamonds_spike',
      `Bir hesap son 1 saatte ${Number(top[0].n).toLocaleString('tr-TR')} elmas aldı`,
      Number(top[0].n),
      T.diamonds1h,
      top.map((r) => ({ user: r.user_id, name: r.name, diamonds: Number(r.n) })),
    );

  const tests = (
    await db.query(
      `SELECT l.user_id, sum(l.amount) AS n FROM ledger l
        WHERE l.currency = 'coin' AND l.amount > 0 AND l.channel = 'test' AND l.created_at > now() - interval '1 hour'
          AND l.ref !~ '^test-admin-'
        GROUP BY l.user_id ORDER BY n DESC`,
    )
  ).rows;
  const testTotal = tests.reduce((a, r) => a + Number(r.n), 0);
  if (testTotal > T.testTopup1h)
    add(
      'test_topups_high',
      `Son 1 saatte ${testTotal.toLocaleString('tr-TR')} test jetonu yüklendi`,
      testTotal,
      T.testTopup1h,
      tests.slice(0, 10).map((r) => ({ user: r.user_id, coins: Number(r.n) })),
    );

  // The providers with a daily cap ('log' has none); together they are the day's e-mail codes.
  const capped = mailProviders.filter((p) => MAIL_DAILY[p]);
  if (capped.length) {
    const rows = (await db.query("SELECT provider, sent FROM mail_quota WHERE day = (now() AT TIME ZONE 'UTC')::date AND provider = ANY($1::text[])", [capped])).rows;
    const sent = rows.reduce((a, r) => a + r.sent, 0);
    const cap = capped.reduce((a, p) => a + MAIL_DAILY[p], 0);
    const pct = Math.round((sent / cap) * 1000) / 10;
    if (pct > T.mailQuotaPct)
      add('mail_quota_high', `Bugünkü ücretsiz e-posta kotasının %${pct} kullanıldı (${sent}/${cap})`, pct, T.mailQuotaPct, Object.fromEntries(capped.map((p) => [p, { sent: rows.find((r) => r.provider === p)?.sent ?? 0, cap: MAIL_DAILY[p] }])));
  }
  if (mailFailing()) add('mail_failing', 'Son 10 e-posta kodu hiçbir sağlayıcıyla gönderilemedi', 10, 10);

  // Kimlik doğrulaması: a document under 18 waiting for staff (an 18+ app: the account must be closed).
  const minors = (await db.query("SELECT user_id, created_at FROM identity_checks WHERE status = 'review' AND decided_by IS NULL AND 'under_18' = ANY(reasons) ORDER BY id DESC LIMIT 20")).rows;
  if (minors.length)
    add('verify_minor', `Kimliğine göre 18 yaşından küçük ${minors.length} hesap incelemede bekliyor`, minors.length, 0, minors.map((r) => ({ user: r.user_id, at: r.created_at })));
  // Reported as under 18 (the app's reasons 'Reşit değil', '18 yaşından küçük olabilir') and not handled yet.
  const reported = (
    await db.query(
      `SELECT target_id AS user_id, count(DISTINCT reporter)::int AS n, max(created_at) AS at FROM reports
        WHERE target_type = 'user' AND status = 'open' AND (reason ILIKE '%reşit%' OR reason ILIKE '%18 yaş%')
        GROUP BY target_id ORDER BY max(created_at) DESC LIMIT 20`,
    )
  ).rows;
  if (reported.length)
    add('report_minor', `18 yaşından küçük diye şikâyet edilen ${reported.length} hesap bakılmayı bekliyor`, reported.length, 0, reported.map((r) => ({ user: r.user_id, reporters: r.n, at: r.at })));

  const m = await moneyCheck();
  if (m.problems.length) {
    const n = m.problems.reduce((a, p) => a + p.count, 0);
    add('money_mismatch', `Para kayıtlarında ${n} tutarsızlık: ${m.problems.map((p) => p.message).join('; ')}`, n, 0, { checkedAt: m.at, problems: m.problems });
  }
  if (m.error) add('alerts_error', `Para denetimi çalışmadı: ${m.error}`, null, null);
  // Ödeme güvenliği (finance-guard.mjs): payouts stopped, and payouts or accounts waiting for a staff member's review.
  const breaker = await breakerOf(db).catch(() => ({ open: false }));
  if (breaker.open) add('payouts_paused', `Ödemeler acil durdurmada: ${breaker.reason}`, 1, 0, { since: breaker.at, source: breaker.source });
  const waiting = (
    await db
      .query(
        `SELECT (SELECT count(*) FROM withdrawals WHERE review IS NOT NULL AND released_at IS NULL AND status = 'pending')
              + (SELECT count(*) FROM agency_payouts WHERE review IS NOT NULL AND released_at IS NULL AND status IN ('pending', 'ready')) AS n`,
      )
      .catch(() => ({ rows: [{ n: 0 }] }))
  ).rows[0];
  if (Number(waiting.n) > 0) add('payout_review', `${Number(waiting.n)} ödeme güvenlik incelemesi bekliyor`, Number(waiting.n), 0);
  // Aile Faz 6: suspicious family activity piling up without anyone looking.
  const guard = familyRulesOf(live()).guard;
  if (guard.on) {
    const open = Number((await db.query("SELECT count(*) AS n FROM family_suspicions WHERE status = 'open'")).rows[0].n);
    if (open >= guard.alert) add('family_suspicious', `Ailelerde bakılmamış ${open} şüpheli kayıt var`, open, guard.alert);
  }
  // Agency payouts: the two-person rule (payout_policy.two_person) switched off in the last 24 hours. The moment it went
  // from on to off counts, not the last save: another change to the policy while it is off raises nothing again.
  // Read: the window's rows and the last one before it (on by default when there is none).
  const pays = (
    await db.query(
      `(SELECT id, value, set_by, created_at FROM agency_settings WHERE key = 'payout_policy' AND created_at < now() - interval '24 hours' ORDER BY created_at DESC, id DESC LIMIT 1)
       UNION ALL (SELECT id, value, set_by, created_at FROM agency_settings WHERE key = 'payout_policy' AND created_at >= now() - interval '24 hours')
       ORDER BY created_at, id`,
    )
  ).rows;
  const off = (r) => r.value?.two_person === false;
  if (pays.length && off(pays.at(-1))) {
    let j = pays.length - 1;
    while (j > 0 && off(pays[j - 1])) j--;
    // pays[j] switched it off, unless it is the row from before the window (switched off earlier).
    if (Date.now() - new Date(pays[j].created_at).getTime() < 24 * 3600e3)
      add('payout_two_person_off', 'Ajans ödemelerinde iki kişili onay kapatıldı: onaylayan kişi ödemeyi de işaretleyebilir', null, null, { by: pays[j].set_by, at: pays[j].created_at });
  }
  // Web mağazası: money taken that no coins answered yet, webhooks that fail or are forged, orders nobody settles.
  const st = (
    await db.query(
      `SELECT (SELECT count(*) FROM store_webhook_events WHERE outcome = 'rejected' AND received_at > now() - interval '1 hour') AS rejected,
              (SELECT count(*) FROM store_webhook_events WHERE outcome = 'error' AND received_at < now() - interval '30 minutes') AS errors,
              (SELECT count(*) FROM store_orders WHERE status = 'held' AND updated_at < now() - make_interval(hours => $1)) AS held,
              (SELECT count(*) FROM store_reviews WHERE status = 'open' AND kind IN ('mismatch', 'duplicate_payment')) AS mismatch,
              (SELECT count(*) FROM store_orders WHERE status = 'chargeback' AND closed_at > now() - interval '24 hours') AS chargebacks,
              (SELECT count(*) FROM store_orders WHERE status IN ('created', 'pending') AND expires_at < now() - interval '1 hour' AND created_at > now() - interval '3 days') AS stuck`,
      [T.storeHeldH],
    )
  ).rows[0];
  const n = (k) => Number(st[k]);
  if (n('rejected') > T.storeRejected1h) add('store_webhook_rejected', `Web mağazasına son bir saatte imzası tutmayan ${n('rejected')} ödeme bildirimi geldi`, n('rejected'), T.storeRejected1h);
  if (n('errors') > 0) add('store_webhook_failing', `Web mağazasının ${n('errors')} ödeme bildirimi işlenemedi (sağlayıcı yeniden deniyor)`, n('errors'), 0);
  if (n('held') > 0) add('store_held', `Web mağazasında ${n('held')} ödenmiş sipariş ${T.storeHeldH} saattir kontrol bekliyor`, n('held'), 0);
  if (n('mismatch') > 0) add('store_mismatch', `Web mağazasında ${n('mismatch')} ödeme tutarı ya da mükerrer ödeme incelemesi açık`, n('mismatch'), 0);
  if (n('chargebacks') >= T.storeChargebacks24h) add('store_chargeback', `Web mağazasında son 24 saatte ${n('chargebacks')} ters ibraz (chargeback)`, n('chargebacks'), T.storeChargebacks24h);
  if (n('stuck') > 0) add('store_stuck', `Web mağazasında ${n('stuck')} siparişin süresi geçti ama kapanmadı (mutabakat çalışmıyor olabilir)`, n('stuck'), 0);
  // Destek's AI stopped while it is switched on: people wait for staff, who may think it answers.
  const ai = await supportAiState();
  if (ai.on && ai.key) {
    if (ai.totalFull) add('support_ai_limit', `Destek yapay zekâsı toplam ${ai.totalUsd} dolarlık sınırına geldi ve durdu; talepler personelde`, ai.spentUsd, ai.totalUsd);
    else if (ai.dayFull) add('support_ai_limit', `Destek yapay zekâsı bugünkü ${ai.dailyUsd} dolarlık sınırına geldi; talepler yarına kadar personelde`, ai.todayUsd, ai.dailyUsd);
    if (ai.pausedUntil && !ai.busy) add('support_ai_failing', 'Destek yapay zekâsı yanıt veremiyor (anahtar, kredi ya da sağlayıcı sorunu); talepler personelde', null, null, { pausedUntil: ai.pausedUntil, lastProblem: ai.lastProblem });
  }
  return out;
}

let cached = { at: 0, codes: [] };
let running = null;

/** The warning codes for the public health answer (no ids, no amounts), reused for ALERT_CACHE_S. */
export async function warningCodes() {
  if (Date.now() - cached.at < CACHE_MS) return cached.codes;
  running ??= checkAll()
    .then((w) => [...new Set(w.map((x) => x.code))])
    .catch((e) => {
      console.error('health checks failed', e.message);
      return ['alerts_error'];
    })
    .then((codes) => ((cached = { at: Date.now(), codes }), codes))
    .finally(() => (running = null));
  return running;
}

export const alertRoutes = {
  /** ?only=backup: the nightly backup alone, one small row; the panel's strip asks it every minute on every page. */
  async 'GET /api/admin/alerts'(req, url) {
    const u = await auth(req);
    if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    if (url.searchParams.get('only') === 'backup') return { warnings: await backupWarnings() };
    return { warnings: await checkAll(), thresholds: T, financeSync: FINANCE_ON, recentFailures: lastFailures(20) };
  },

  /**
   * The money checks now, waited for: { at, ms, since, problems, error }. ?all=1 checks every account and ledger
   * row, the ones before migration 071 too (docs/PARA_DENETIMI.md).
   */
  async 'GET /api/admin/money-check'(req, url) {
    const u = await auth(req);
    if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
    return moneyCheck({ force: true, wait: true, all: url.searchParams.get('all') === '1' });
  },
};
