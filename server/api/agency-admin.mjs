// The centre's side of the agency network (platform management): the organisation tree, applications,
// status, rates and tiers by hand (with a reason, never back-dated), settings with history, performance runs,
// the commission ledger (income, reversal, adjustment, period close), payouts with separated duties,
// transfers, who referred an agency, roles, BD, appeals, reports, background jobs.
// Each route checks one platform permission (PLATFORM_PERMS in agency-lib.mjs); users.role = admin holds all.
//
//   GET  /api/admin/agency/tree | overview | list | members | settings | performance | balances | payouts | transfers | moves | reclaims | penalties
//        | penalty-types | audit
//        | roles | staff | appeals | report | bd-report
//   POST /api/admin/agency/create | decide | status | rename | rate | tier | parent | assign | settings
//        | performance/run | commissions/run | income | commissions/reverse | reclaim | penalty | penalty/cancel
//        | penalty-types | adjust | periods/close | owner
//        | payouts/decide | transfers/decide | roles | staff/set | staff/remove | bd | ops-score
//        | violation | appeals/decide | simulate | jobs/run
import { HttpError, PLAN_PER_CALL, REF, UUID, auth, clientIp, db, env, liveBan, publicNoOf, readJson, text, tx } from './core.mjs';
import { crewAgencySql, notCrew } from './crew-rule.mjs';
import { payoutTl } from './catalog.mjs';
import { agencyMove, agencyPayout, queueEvent } from './finance-sync.mjs';
import { live } from './live-settings.mjs';
import {
  AGENCY_PERMS,
  CRITERIA,
  DEFAULTS,
  INCOME_TYPES,
  PLATFORM_PERMS,
  STATUS_LABEL,
  accessOf,
  agencyRow,
  alignOpenPeriods,
  audit,
  balances,
  calcEvent,
  cadenceKey,
  chainAt,
  d4,
  e4,
  effectiveChain,
  fmt4,
  needPlatform,
  notice,
  periodEnd,
  periodOf,
  rateAt,
  rateViews,
  recordIncome,
  reverseAssistantShares,
  settingsAt,
  tierName,
  topRate,
  usdOf,
  validateSetting,
} from './agency-lib.mjs';
import { activityJobs } from './agency-activity.mjs';
import { leaveJobs } from './agency-leave.mjs';
import { correctSettledWeek, lateFixPrefix, levelName, settleLevels } from './agency-levels.mjs';
import { levelFor } from './agency-level-rules.mjs';
import { addDays, payingTiers, weekBounds, weekStartOf } from './host-bonus-rules.mjs';
import { earnersOf } from './host-bonus.mjs';
import {
  approveAgency,
  approveTransfer,
  checkCanFoundSub,
  firstAgencyOfPerson,
  linkStreamer,
  moveParent,
  namesFor,
  payoutStep,
  rejectTransfer,
  setStatus,
  transferView,
  unlinkStreamer,
} from './agency-ops.mjs';
import { endAllOf, endForOwner, toldOwner } from './agency-assistants.mjs';
import { assistantJobs } from './agency-assistants-admin.mjs';
import { applyTier, calcPending, runPerformance } from './agency-perf.mjs';
import { PLAY_PAYOUT, insertAgency, payToView, playMoneyOn } from './agency.mjs';
import { ownAccounts, panelDetail } from './panel.mjs';
import { openRoomOf, whoIs } from './public-no.mjs';
import { releaseRooms } from './agency-room-hold.mjs';
import { closeFamilyOfAgency, tellAgencyFamilyClosed } from './families.mjs';
import { closeHeldRooms } from './room-autoclose.mjs';
import { banOf, banUntilText } from './withdraw.mjs';
import { idName } from './verify.mjs';
import { assertAgencyPayoutVerified, assertDailyCap, assertPayoutsOpen, reviewText } from './finance-guard.mjs';
import { financeLog } from './finance-log.mjs';
import { agencyPayoneer, assertNoOpenPayoneer } from './payoneer.mjs';

const TEST = env.ALLOW_TEST_TOPUP === '1';
const bad = (m) => {
  throw new HttpError(400, m);
};
const uuid = (v, what = 'kimlik') => (typeof v === 'string' && UUID.test(v) ? v : bad(`Geçersiz ${what}`));
const reasonOf = (v) => text(v, 3, 300, 'Gerekçe');
const n = (v) => Number(v ?? 0);
const dateParam = (v, dflt) => {
  if (!v) return dflt;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? bad('Geçersiz tarih') : d;
};
/** A future (or now) moment from input; a past one is refused: rules never change earnings already made. */
const notPast = (v) => {
  if (v === undefined || v === null) return new Date();
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) bad('Geçersiz tarih');
  if (d.getTime() < Date.now() - 60e3) bad('Geçmiş tarihli değişiklik yapılamaz; geçmiş kazançlar değişmez');
  return d;
};
export async function center(c, req, perm) {
  const u = await auth(req, { q: c });
  const acc = await accessOf(c, u);
  const { values: s } = await settingsAt(c);
  if (perm) await needPlatform(c, acc, perm, req.url);
  return { u, acc, s };
}

const pctLabel = (r) => `%${(Math.round(r * 1e4) / 100).toLocaleString('tr-TR')}`;

/**
 * Nobody decides money of their own agency (panel#7): its payouts, adjustments and recorded incomes are refused to a
 * person who owns it, works in it (staff, assistant) or streams in it now, counting the app accounts the panel says
 * are theirs (X-Panel-User appUsers). 409 own_agency; another staff member decides it.
 */
export async function notOwnAgency(c, u, agencyId) {
  const mine = ownAccounts(u);
  const r = await c.query(
    `SELECT 1 FROM agencies a WHERE a.id = $1 AND (a.owner_id = ANY($2::uuid[])
        OR EXISTS (SELECT 1 FROM agency_streamers s WHERE s.agency_id = a.id AND s.ended_at IS NULL AND s.streamer_id = ANY($2::uuid[]))
        OR EXISTS (SELECT 1 FROM staff_assignments t WHERE t.agency_id = a.id AND t.revoked_at IS NULL AND t.user_id = ANY($2::uuid[]))
        OR EXISTS (SELECT 1 FROM agency_assistants x WHERE x.agency_id = a.id AND x.ended_at IS NULL AND x.user_id = ANY($2::uuid[])))`,
    [agencyId, mine],
  );
  if (r.rowCount)
    throw Object.assign(new HttpError(409, 'Bu ajans senin (panelde senin adına kayıtlı bir uygulama hesabı sahibi, çalışanı ya da yayıncısı). Kendi ajansının parasına karar veremezsin; başka bir yetkili karar versin.'), {
      extra: { code: 'own_agency' },
    });
}

/** The live ban of agency `agencyId`'s owner (the payout goes to them), as staff see it, or null. */
export async function ownerBan(c, agencyId) {
  const owner = (await c.query('SELECT owner_id FROM agencies WHERE id = $1', [agencyId])).rows[0]?.owner_id;
  return owner ? banOf(await liveBan(c, owner)) : null;
}

/**
 * A closed agency's payout while a reversal came in after it was asked for (an unclaimed negative row): the
 * agency earns nothing more to pay that back from, so it is not approved or paid as asked. Refused: reject it,
 * and the owner's next request nets the reversal in (agency.mjs payouts/request).
 */
export async function closedDebtOf(c, p) {
  if ((await c.query('SELECT status FROM agencies WHERE id = $1', [p.agency_id])).rows[0]?.status !== 'closed') return;
  // FOR UPDATE, so a reversal can't write its rows between this check and the payout's step: commissions/reverse
  // takes the agency FOR KEY SHARE first (and the rows' key checks KEY SHARE), which only FOR UPDATE conflicts
  // with. Either it committed before (its negative rows are seen here) or it waits until this decision commits.
  // Same order as the reversal (the agency, then rows and accounts); only a closed agency, which earns nothing.
  await c.query('SELECT 1 FROM agencies WHERE id = $1 FOR UPDATE', [p.agency_id]);
  const r = await c.query('SELECT coalesce(sum(amount), 0) AS debt FROM agency_ledger WHERE agency_id = $1 AND payout_id IS NULL AND amount < 0', [p.agency_id]);
  const debt = d4(r.rows[0].debt);
  if (debt < 0)
    throw Object.assign(new HttpError(409, `Bu kapatılmış ajansın talepten sonra ${(-debt).toLocaleString('tr-TR')} elmaslık geri alınan kaydı var. Talebi reddet; sahibi yeniden istediğinde geri alınan kısım düşülür.`), {
      extra: { code: 'closed_agency_debt', debt },
    });
}

/**
 * Marks an approved (ready) agency payout paid inside the caller's transaction (the payout locked): its step with the
 * payment reference, the payout rate in effect and the TL, the finance panel's payout queued, the finance log and the
 * agency's notice. Staff's Ödendi (decide › pay) and a transfer Payoneer reports paid (payoneer.mjs) both end here.
 */
export async function settleAgencyPayout(c, p, { actor, panel = {}, paymentRef, note = '', ip = '', forced = {}, rate = live().payoutUsdTry, extra = {} }) {
  const tl = payoutTl(n(p.usd), rate);
  await payoutStep(c, p, 'paid', actor, note, { paymentRef, ...forced });
  const paid = (await c.query('UPDATE agency_payouts SET pay_usd_try = $2, pay_tl = $3 WHERE id = $1 RETURNING *', [p.id, rate, tl])).rows[0];
  // The finance panel books it as paid out (finance-sync.mjs), only once this decision commits.
  if (Number(paid.pay_tl) > 0) await queueEvent(c, agencyPayout(paid));
  await financeLog(c, { actor, action: 'agency_payout.paid', target: `agency_payout:${p.id}`, before: { status: p.status }, after: { status: 'paid', payUsdTry: rate, payTl: tl }, detail: { agency: p.agency_id, amount: d4(p.amount), usd: n(p.usd), paymentRef, approvedBy: p.approved_by ?? null, note, ...extra, ...panel }, ip });
  await notice(c, p.agency_id, 'payout', 'Ödemen yapıldı', `${d4(p.amount)} elmas (${n(p.usd)} USD = ${tl.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL, kur ${rate.toLocaleString('tr-TR', { minimumFractionDigits: 2 })}), referans ${paymentRef}`);
  return paid;
}

// --- Statistics by gift date (stats audit Dec 2026) ----------------------------------------------------------
/**
 * Per commission `k` (agency_commissions k): `x.rev`, the centre reversed it (it then counts for nothing, as for its
 * week's level); `x.topup`, the rest of the rate its week settled at. During the week every income is written at
 * level 0's rate and agency-levels.mjs pays the rest as the week's 'level' row when the week closes; put back on each
 * commission here, a range counts the top-up of its own gifts (not of the weeks that happened to close in it). NULL
 * while the week is open (or for an income written at its final rate: level_week NULL).
 */
const LEVEL_OF = `CROSS JOIN LATERAL (
    SELECT EXISTS (SELECT 1 FROM agency_ledger l JOIN agency_ledger r ON r.reverses = l.id WHERE l.commission_id = k.id) AS rev,
           (SELECT k.base_diamonds * (round(w.rate * 10000) - round((k.agency_rate + k.transition_rate) * 10000)) / 10000
              FROM agency_level_weeks w WHERE w.agency_id = k.agency_id AND w.week_start = k.level_week) AS topup) x`;
/** What commission `k` gave its agencies in the end: nothing if reversed, else its shares and its week's top-up. */
const COMMISSION_OF = '(CASE WHEN x.rev THEN 0 ELSE k.agency_amount + k.parent_amount + k.transition_amount + coalesce(x.topup, 0) END)';
/**
 * The BD's part of commission `k` (after LEVEL_OF): `bd.own`, its row on the commission (nothing once reversed and
 * the reversal wrote it back, ref reversal:<commission>:<bd>; a commission reversed before the reversal did that
 * (Dec 2026) still has the BD's row in bd_ledger, so it still counts, as GET /api/admin/agency/bd sums it);
 * `bd.topup`, its share of the commission's level top-up, at the rate of the BD's row for that week
 * (agency-levels.mjs, ref level:week:agency:bd:period).
 */
const BD_OF = `CROSS JOIN LATERAL (
    SELECT coalesce(sum(b.amount) FILTER (WHERE NOT x.rev OR NOT EXISTS (SELECT 1 FROM bd_ledger r WHERE r.ref = 'reversal:' || b.commission_id || ':' || b.bd_id)), 0) AS own, coalesce(sum(x.topup * bl.rate) FILTER (WHERE NOT x.rev), 0) AS topup
      FROM bd_ledger b
      LEFT JOIN bd_ledger bl ON x.topup IS NOT NULL AND bl.ref = 'level:' || to_char(k.level_week, 'YYYY-MM-DD') || ':' || k.agency_id || ':' || b.bd_id || ':' || k.period
     WHERE b.commission_id = k.id) bd`;

// --- Background jobs ---------------------------------------------------------------------------------------
/**
 * Gift income that never reached income_events (recordIncome runs in a savepoint: a failed write leaves the gift sent
 * without it) is added back from gift_events. A run looks at the last BACKFILL_RECENT of gifts (a range of
 * gift_events_time and one index probe per gift: about 5 ms); the whole BACKFILL_FULL once a day, on the first run after
 * a start and when staff run the jobs. Every run read the 35 days of both tables before (Dec 2026, 1.2M gifts: about
 * 2 s and 120 MB of temp files, six times an hour, finding nothing). The window is written into the text, not sent as
 * a value: a named statement's generic plan (core.mjs) would be that full read for the short window too.
 */
const BACKFILL_RECENT = '2 hours';
const BACKFILL_FULL = '35 days';
// When a scheduled run next reads the whole BACKFILL_FULL (0: the first run after a start). A full pass that failed (the
// statement limit as gifts grow, a lock) is tried again 1 h later, then 2, 4, … up to a day; retried on every run, it
// would read the 35 days six times an hour, fail each time, and leave the last hours unchecked.
let backfillFullNext = 0;
let backfillFullFails = 0;
async function backfillGiftIncome(full) {
  const r = await db.query(
    `INSERT INTO income_events (streamer_id, source_type, source_ref, diamonds, occurred_at)
     SELECT g.recipient, 'gift', 'gift:' || g.id, g.total, g.created_at FROM gift_events g
      WHERE g.created_at > now() - interval '${full ? BACKFILL_FULL : BACKFILL_RECENT}' AND g.total > 0
        AND NOT EXISTS (SELECT 1 FROM income_events e WHERE e.source_ref = 'gift:' || g.id)
        -- Left out on purpose: an unverified streamer's earning (earning-rule.mjs).
        AND NOT EXISTS (SELECT 1 FROM unpaid_earnings n WHERE n.income_ref = 'gift:' || g.id)
     ON CONFLICT (source_ref) DO NOTHING`,
  );
  return r.rowCount;
}

/**
 * Runs the periodic work once: gift income a failed write left out, missed commissions, the week's agency levels
 * (once), closing periods past their grace days, transfer decision timeouts. Safe to run any number of times. Each step
 * on its own: one that fails is logged (out.failed) and the steps after it still run. `fullBackfill`: the whole 35
 * days of gift income now (staff ran the jobs), not only the last hours.
 */
export async function runJobs(now = new Date(), { fullBackfill = false } = {}) {
  const out = {};
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      console.error(`agency job ${name}`, String(e?.message ?? e).slice(0, 300));
      (out.failed ??= []).push(name);
    }
  };
  // A step of its own: a backfill that fails (the full one past the statement limit) doesn't hold the commissions back.
  await step('backfill', async () => {
    if (!fullBackfill && Date.now() < backfillFullNext) {
      out.backfilled = await backfillGiftIncome(false);
      return;
    }
    try {
      out.backfilled = await backfillGiftIncome(true);
      backfillFullNext = Date.now() + 86400e3;
      backfillFullFails = 0;
    } catch (e) {
      backfillFullNext = Date.now() + Math.min(86400e3, 3600e3 * 2 ** backfillFullFails++);
      // This run still checks the last hours (a gift whose income failed just now isn't left for the retry); the step
      // is reported failed all the same (out.failed: 'backfill').
      out.backfilled = await backfillGiftIncome(false);
      throw e;
    }
  });
  await step('calc', async () => {
    // Each commission in its own transaction (calcPending).
    out.calc = await calcPending();
  });
  const { values: s } = await settingsAt(db);
  // Ajans seviyeleri (agency-levels.mjs): the week that ended is settled once. They replaced the performance
  // engine's monthly run, which no longer sets any rate (24 Nov 2026).
  // Before the periods close: a referral reward goes into the week it is for, and that week's money opens with it. With
  // period_close_days 0 the week closed first and the rewards waited a week more (28 Dec 2026).
  await step('levels', async () => {
    out.levels = await settleLevels(now);
  });
  await step('periods', async () => {
    // A row written in the other kind of period (the period was changed, or a weekly level written with its incomes'
    // older period) moves to the current kind first (alignOpenPeriods).
    out.aligned = await tx((c) => alignOpenPeriods(c, s.commission_period));
    // Periods with ledger rows that ended more than period_close_days ago are closed.
    const open = await db.query('SELECT DISTINCT period FROM agency_ledger l WHERE NOT EXISTS (SELECT 1 FROM agency_periods p WHERE p.period = l.period)');
    out.closed = [];
    for (const { period } of open.rows) {
      if (periodEnd(period).getTime() + s.period_close_days * 86400e3 <= now.getTime()) {
        await db.query('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
        out.closed.push(period);
      }
    }
  });
  // Transfer timeouts: the agency a streamer leaves did not answer in time → its approval is given by the rule.
  await step('timeouts', async () => {
    const late = await db.query(
      `SELECT id FROM agency_transfers WHERE status = 'pending' AND kind IN ('streamer_move', 'streamer_leave') AND 'from' = ANY(needs)
          AND NOT (approvals ? 'from') AND created_at < now() - make_interval(days => $1::int)`,
      [s.transfer_policy.decision_days],
    );
    out.timeouts = 0;
    for (const { id } of late.rows) {
      try {
        await tx(async (c) => {
          const t = (await c.query("SELECT * FROM agency_transfers WHERE id = $1 AND status = 'pending' FOR UPDATE", [id])).rows[0];
          if (!t || t.approvals.from) return;
          await approveTransfer(c, t, 'from', null, { mode: Number(t.fee) > 0 ? 'paid' : 'free', timeout: true });
          out.timeouts++;
        });
      } catch (e) {
        // A transfer the rules no longer let complete (the account deleted, the agency it goes to closed or suspended,
        // the streamer no longer eligible, the fee not payable) is cancelled with the reason, so it never stops this
        // step again; anything else is tried again next run.
        if (!(e instanceof HttpError)) {
          console.error('agency transfer timeout', id, String(e?.message ?? e).slice(0, 200));
          continue;
        }
        const note = `Süresi doldu; tamamlanamadı: ${e.message}`.slice(0, 300);
        await tx(async (c) => {
          const r = await c.query("UPDATE agency_transfers SET status = 'cancelled', decided_at = now(), decision_note = $2 WHERE id = $1 AND status = 'pending' RETURNING id", [id, note]);
          if (r.rowCount) await audit(c, null, 'transfer.cancel', 'transfer', id, { before: { status: 'pending' }, after: { status: 'cancelled' }, reason: note });
        });
        out.timeoutsCancelled = (out.timeoutsCancelled ?? 0) + 1;
      }
    }
  });
  await step('leaves', async () => Object.assign(out, await leaveJobs(s)));
  await step('assistants', async () => Object.assign(out, await assistantJobs(s)));
  await step('expired', async () => {
    out.expired = (await db.query("UPDATE agency_transfers SET status = 'cancelled', decided_at = now(), decision_note = 'Süresi doldu' WHERE status = 'pending' AND created_at < now() - make_interval(days => greatest(30, $1::int + 1))", [s.transfer_policy.decision_days])).rowCount;
  });
  await step('policy', async () => Object.assign(out, await streamerPolicyJobs(s)));
  // The 60-day rule and returns (agency-activity.mjs).
  await step('activity', async () => Object.assign(out, await tx((c) => activityJobs(c))));
  return out;
}

/**
 * streamer_policy on links made before it (or around it): a man's account leaves its agency (women_only); an
 * account that joined an agency by its own choice while the same person's earlier account was in another goes
 * to that first agency (one_agency_per_person). Links made by a transfer or by the centre stay where they are.
 */
export async function streamerPolicyJobs(s) {
  const out = { policyGender: 0, multiAccount: 0 };
  if (s.streamer_policy.women_only) {
    const r = await db.query("UPDATE agency_streamers m SET ended_at = now(), end_reason = 'policy_gender' FROM users u WHERE u.id = m.streamer_id AND m.ended_at IS NULL AND u.gender = 'Erkek' RETURNING m.agency_id");
    out.policyGender = r.rowCount;
    for (const id of new Set(r.rows.map((x) => x.agency_id))) await notice(db, id, 'status', 'Erkek hesaplar ajanstan çıkarıldı', 'Ajanslarda yalnız kadın hesaplar yayıncı olabilir; erkek hesaplar katkısını Aile üyesi olarak verir. Bir erkeği ajans asistanı yapabilirsin: getirdiği yayıncıların kazancından komisyon payı alır.');
  }
  if (!s.streamer_policy.one_agency_per_person) return out;
  const dup = await db.query(
    `SELECT m.streamer_id FROM agency_streamers m WHERE m.ended_at IS NULL AND m.method IN ('code', 'link', 'invite', 'application')
        AND EXISTS (SELECT 1 FROM agency_streamers o JOIN agencies a ON a.id = o.agency_id
                     WHERE o.ended_at IS NULL AND a.status = 'approved' AND o.agency_id <> m.agency_id AND o.joined_at < m.joined_at
                       AND o.streamer_id IN (SELECT d2.user_id FROM device_accounts d1 JOIN device_accounts d2 ON d2.device_id = d1.device_id
                                              WHERE d1.user_id = m.streamer_id AND d2.user_id <> m.streamer_id))`,
  );
  for (const { streamer_id: id } of dup.rows) {
    try {
      await tx(async (c) => {
        const cur = (await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL FOR UPDATE', [id])).rows[0];
        const first = await firstAgencyOfPerson(c, id);
        if (!cur || !first || first.id === cur.agency_id) return;
        // One streamer per phone (owners, 26 Nov 2026): the later account can't stream at all, so it leaves (no move).
        await unlinkStreamer(c, id, 'multi_account');
        await audit(c, null, 'streamer.multi_account', 'streamer', id, { before: { agency: cur.agency_id }, after: { agency: null, first: first.id } });
        await notice(c, cur.agency_id, 'transfer', 'Bir yayıncın ajanstan çıktı', 'Aynı telefonda başka bir yayıncı hesabı var; bir telefonda yalnız bir hesap yayıncı olabilir.');
        out.multiAccount++;
      });
    } catch (e) {
      console.error('agency multi-account', String(e?.message ?? e).slice(0, 200));
    }
  }
  return out;
}

/**
 * runJobs every 10 minutes (AGENCY_JOBS_MS, short in tests), the first 20 s after the start (or sooner); off with
 * AGENCY_JOBS=0. Started by index.mjs once the migrations are in: a run beside them read tables not made yet, or held
 * one a migration was changing. One run at a time: a slow one (the full backfill, many pending commissions) is not
 * overlapped by the next.
 */
let jobsTimer = null;
export function startAgencyJobs() {
  if (jobsTimer || env.AGENCY_JOBS === '0') return;
  const every = Number(env.AGENCY_JOBS_MS) >= 100 ? Number(env.AGENCY_JOBS_MS) : 10 * 60_000;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await runJobs().catch((e) => console.error('agency jobs', String(e?.message ?? e).slice(0, 300)));
    running = false;
  };
  setTimeout(run, Math.min(20_000, every)).unref();
  jobsTimer = setInterval(run, every);
  jobsTimer.unref();
}

// --- Routes ------------------------------------------------------------------------------------------------
/** A closed or rejected agency gets no room: its room stays shut (agency-room-hold.mjs). */
const mayHaveRoom = (a) => {
  if (['closed', 'rejected'].includes(a.status)) throw new HttpError(409, 'Kapalı ya da reddedilmiş ajansa oda bağlanmaz');
};
/**
 * Links the open room `no` names (the room's ID, its owner's) to agency `agencyId`; a 404 or 409 that says why. A
 * closed agency that still held it lets it go, so it opens again as the new agency's room.
 */
async function linkRoom(c, agencyId, no) {
  const owner = await whoIs(String(no ?? ''), c);
  const room = owner ? await openRoomOf(owner.id, c) : null;
  if (!room) throw new HttpError(404, 'Bu ID’de açık bir oda yok: odanın ID’sini (oda sahibinin ID’si) yazın');
  await releaseRooms(owner.id, c);
  const taken = await c.query('SELECT name FROM agencies WHERE room_id = $1 AND id <> $2', [room.id, agencyId]);
  if (taken.rowCount) throw new HttpError(409, `Bu oda zaten ${taken.rows[0].name} ajansına bağlı`);
  await c.query('UPDATE agencies SET room_id = $2 WHERE id = $1', [agencyId, room.id]);
  return { id: room.id, title: room.title, no: owner.public_no === null || owner.public_no === undefined ? null : String(owner.public_no) };
}

/** How far back POST reclaim may start: income events are kept complete for 35 days (runJobs' backfill). */
/** Ajans cezaları (migration 215): a type as staff edit it, and a fine as the panel lists it. */
const penaltyTypeView = (t) => ({ id: t.id, name: t.name, diamonds: Number(t.diamonds), points: t.points, active: t.active, sort: t.sort, updatedAt: t.updated_at });
const penaltyView = (p) => ({
  id: Number(p.id),
  agencyId: p.agency_id,
  typeId: p.type_id,
  typeName: p.type_name,
  diamonds: Number(p.diamonds),
  usd: usdOf(p.diamonds),
  points: p.points,
  reason: p.reason,
  at: p.created_at,
  cancelledAt: p.cancelled_at,
  cancelReason: p.cancel_reason,
});
const PENALTY_MAX = 1e10;

const RECLAIM_DAYS = 31;
const reclaimView = (r) => ({
  id: Number(r.id),
  streamer: r.streamer_id,
  fromAgencyId: r.from_agency_id,
  toAgencyId: r.to_agency_id,
  since: r.since,
  reason: r.reason,
  moved: r.moved,
  diamonds: Number(r.diamonds),
  fromAmount: d4(r.from_amount),
  toAmount: d4(r.to_amount),
  at: r.created_at,
});

/**
 * Reverses commission `id` with everything it gave: its agency rows (and a late income's level correction), the
 * assistant's share, the BD's row, and its settled week's top-up. 404 when nothing of it is left to reverse. `rows`:
 * the agency rows reversed. One notice per row unless `notify` is false (POST reclaim sends one for all).
 */
async function reverseCommission(c, x, id, reason, { notify = true, extra = {} } = {}) {
  // Locked first, then read which are not reversed yet: a second reverse of the same commission waits here and then
  // sees the first one's rows (in one statement it would still see none, and fail on the unique key: a 500).
  // The agencies before their rows: a payout request holds its agency and then claims the rows, and the new rows'
  // key check needs the agency (the other way round the two deadlock). With them the commission's own agency and
  // the referral parent its week paid, for a settled week's correction rows (correctSettledWeek).
  const k = (await c.query('SELECT id, agency_id, occurred_at, level_week::text AS level_week FROM agency_commissions WHERE id = $1', [id])).rows[0];
  const week = k ? (k.level_week ?? weekStartOf(k.occurred_at)) : null;
  await c.query(
    `SELECT 1 FROM agencies WHERE id IN (SELECT agency_id FROM agency_ledger WHERE commission_id = $1) OR id = $2::uuid
        OR id IN (SELECT agency_id FROM agency_ledger WHERE kind = 'difference' AND ref = 'referral:' || $3::text || ':' || $2::text) ORDER BY id FOR KEY SHARE`,
    [id, k?.agency_id ?? null, week],
  );
  // Then its settled week, if any (as correctSettledWeek locks it): a reversal of another income of the week writing
  // this one's late correction rows (lateFixPrefix) has committed them before they are read below.
  if (k) await c.query('SELECT 1 FROM agency_level_weeks WHERE agency_id = $1 AND week_start = $2 FOR UPDATE', [k.agency_id, week]);
  // Its own rows, and those of a late income's level correction (correctSettledWeek, written when another income
  // of its week was reversed): they come back with it, or its level difference would be taken back twice.
  const late = k ? lateFixPrefix(week, id) : null;
  const own = 'l.commission_id = $1 OR (l.agency_id = $2::uuid AND starts_with(l.ref, $3))';
  await c.query(`${PLAN_PER_CALL} SELECT 1 FROM agency_ledger l WHERE ${own} ORDER BY id FOR UPDATE`, [id, k?.agency_id ?? null, late]);
  const rows = await c.query(`${PLAN_PER_CALL} SELECT l.* FROM agency_ledger l WHERE (${own}) AND NOT EXISTS (SELECT 1 FROM agency_ledger r WHERE r.reverses = l.id) ORDER BY l.id`, [
    id,
    k?.agency_id ?? null,
    late,
  ]);
  if (!rows.rows.some((l) => Number(l.commission_id) === id)) throw new HttpError(404, 'Ters kaydı yapılacak komisyon yok');
  const period = periodOf(new Date(), x.s.commission_period);
  const reversals = new Map();
  for (const l of rows.rows) {
    const rv = await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, rate, commission_id, reverses, period, note, created_by) VALUES ($1,'reversal',$2,$3,NULL,$4,$5,$6,$7) RETURNING id", [l.agency_id, fmt4(-e4(l.amount)), l.rate, l.id, period, reason, x.u.id]);
    reversals.set(Number(l.id), rv.rows[0].id);
    if (notify) await notice(c, l.agency_id, 'ledger', 'Komisyon ters kaydı', `${d4(l.amount)} elmaslık kayıt düzeltildi: ${reason}`);
  }
  // The agency assistant's part of it goes back from their wallet, as the owner's 'assistant' row is reversed above.
  // With a late correction's 'assistant' row, its assistant ledger row (agency_ledger_id) comes back too.
  const assistants = await reverseAssistantShares(c, id, period, reversals, [...reversals.keys()]);
  // The BD's row on it (a platform-paid item) comes off too: a negative row, once (its ref).
  const bdRows = await c.query(
    `INSERT INTO bd_ledger (bd_id, agency_id, commission_id, basis, rate, amount, period, ref)
     SELECT bd_id, agency_id, NULL::bigint, -basis, rate, -amount, $2, 'reversal:' || commission_id || ':' || bd_id FROM bd_ledger WHERE commission_id = $1
     UNION ALL
     SELECT bd_id, agency_id, NULL::bigint, -basis, rate, -amount, $2, 'reversal:' || ref FROM bd_ledger WHERE starts_with(ref, $3)
     ON CONFLICT DO NOTHING RETURNING amount`,
    [id, period, late],
  );
  const bd = d4(bdRows.rows.reduce((s, r) => s + Number(r.amount), 0));
  // Its week already settled: the level top-up it fed, with the assistant's, the BD's and the referral parent's parts.
  const settled = await correctSettledWeek(c, k, period, reason, x.u.id);
  await audit(c, x.u.id, 'commission.reverse', 'commission', id, { after: { rows: rows.rowCount, assistants, bd, period, week: settled, ...panelDetail(x.u), ...extra }, reason });
  return { reversed: rows.rowCount, rows: rows.rows, assistants, period, bd, week: settled };
}

/**
 * The check of the last week that closed (Bakiyeler): `week` its Monday; `bonus` the bonus run (paid people and
 * diamonds, the ones the rule pays who got none, wallet rows and notices that miss); `levels` the level run;
 * `doubles` incomes with two commissions; `unbooked` the week's commissions without a ledger row.
 */
async function weekCheck() {
  const last = (await db.query('SELECT week_start::text AS week, is_on, done_at, people, diamonds, tiers FROM host_bonus_runs ORDER BY week_start DESC LIMIT 1')).rows[0];
  const week = last?.week ?? addDays(weekStartOf(Date.now()), -7);
  const { from, to } = weekBounds(week);
  const level = (await db.query('SELECT done_at FROM agency_level_runs WHERE week_start = $1', [week])).rows[0];
  const paid = (
    await db.query(
      `SELECT b.user_id, b.ref, (SELECT count(*) FROM ledger l WHERE l.user_id = b.user_id AND l.ref = b.ref)::int AS wallet,
              (SELECT count(*) FROM team_notices n WHERE n.target = b.user_id AND n.ref = 'hbonus:' || b.week_start::text)::int AS notices
         FROM host_bonuses b WHERE b.week_start = $1 AND b.bonus > 0`,
      [week],
    )
  ).rows;
  const tiers = Array.isArray(last?.tiers) ? last.tiers : Array.isArray(last?.tiers?.tiers) ? last.tiers.tiers : null;
  let missed = [];
  if (last?.is_on && last.done_at && tiers?.length) {
    const got = new Set((await db.query('SELECT user_id FROM host_bonuses WHERE week_start = $1', [week])).rows.map((r) => r.user_id));
    const due = (await earnersOf(db, week, payingTiers(tiers))).filter((e) => !got.has(e.userId));
    if (due.length) {
      const nos = new Map((await db.query('SELECT id, public_no FROM users WHERE id = ANY($1::uuid[])', [due.map((e) => e.userId)])).rows.map((r) => [r.id, r.public_no]));
      missed = due.map((e) => ({ no: nos.get(e.userId) == null ? null : String(nos.get(e.userId)), earned: e.earned, bonus: e.tier.bonus }));
    }
  }
  const k = (
    await db.query(
      `SELECT (SELECT count(*) FROM (SELECT income_event_id FROM agency_commissions WHERE income_event_id IS NOT NULL AND occurred_at >= $1 AND occurred_at < $2
                 GROUP BY income_event_id HAVING count(*) > 1) d)::int AS doubles,
              (SELECT count(*) FROM agency_commissions c WHERE c.occurred_at >= $1 AND c.occurred_at < $2 AND c.reclaimed_at IS NULL
                 AND (c.agency_amount + c.parent_amount + c.transition_amount) > 0
                 AND NOT EXISTS (SELECT 1 FROM agency_ledger l WHERE l.commission_id = c.id))::int AS unbooked,
              (SELECT count(*) FROM agency_commissions WHERE occurred_at >= $1 AND occurred_at < $2)::int AS commissions`,
      [from, to],
    )
  ).rows[0];
  return {
    week,
    bonus: {
      on: last ? last.is_on : null,
      doneAt: last?.done_at ?? null,
      people: paid.length,
      diamonds: Number(last?.diamonds ?? 0),
      missed,
      noWallet: paid.filter((b) => b.wallet !== 1).length,
      noNotice: paid.filter((b) => b.notices < 1).length,
    },
    levels: { doneAt: level?.done_at ?? null },
    commissions: k.commissions,
    doubles: k.doubles,
    unbooked: k.unbooked,
  };
}

export const agencyAdminRoutes = {
  async 'GET /api/admin/agency/tree'(req) {
    const x = await center(db, req);
    const all = x.acc.admin || x.acc.platform.has('agencies.view');
    if (!all && !x.acc.platform.has('bd.assigned')) await needPlatform(db, x.acc, 'agencies.view');
    const r = await db.query(
      `SELECT a.*, u.name AS owner_name,
         (SELECT count(*) FROM agency_streamers m WHERE m.agency_id = a.id AND m.ended_at IS NULL)::int AS streamers,
         (SELECT coalesce(sum(k.base_diamonds), 0) FROM agency_commissions k WHERE k.reclaimed_at IS NULL AND k.agency_id = a.id AND k.occurred_at > now() - interval '30 days') AS volume30,
         (SELECT coalesce(sum(k.base_diamonds), 0) FROM agency_commissions k WHERE k.reclaimed_at IS NULL AND k.chain @> ARRAY[a.id] AND k.occurred_at > now() - interval '30 days') AS org_volume30,
         (SELECT coalesce(sum(l.amount), 0) FROM agency_ledger l WHERE l.agency_id = a.id AND l.created_at > now() - interval '30 days') AS earned30,
         (SELECT row_to_json(z) FROM (SELECT sc.score, sc.rank, sc.overtakes, sc.flags FROM agency_perf_scores sc JOIN agency_perf_runs pr ON pr.id = sc.run_id
             WHERE sc.agency_id = a.id AND pr.dry_run = false ORDER BY sc.run_id DESC LIMIT 1) z) AS perf,
         (SELECT b.bd_id FROM bd_assignments b WHERE b.agency_id = a.id AND b.ended_at IS NULL) AS bd_id,
         (SELECT row_to_json(z) FROM (SELECT bu.name, bu.public_no::text AS no FROM bd_assignments b JOIN users bu ON bu.id = b.bd_id WHERE b.agency_id = a.id AND b.ended_at IS NULL LIMIT 1) z) AS bd_user,
         u.public_no AS owner_no, u.deleted_at IS NOT NULL AS owner_deleted,
         (SELECT row_to_json(z) FROM (SELECT ro.id, ro.title, ru.public_no::text AS no FROM rooms ro JOIN users ru ON ru.id = ro.owner WHERE ro.id = a.room_id AND ro.closed_at IS NULL) z) AS room
       FROM agencies a LEFT JOIN users u ON u.id = a.owner_id
      WHERE a.status IN ('approved', 'suspended', 'pending', 'draft') AND NOT ${crewAgencySql('a')} ORDER BY a.level, a.name LIMIT 5000`,
    );
    const rows = all ? r.rows : r.rows.filter((a) => x.acc.bd.has(a.id));
    const live = (a) => a.status === 'approved' || a.status === 'suspended';
    // Every rate in one statement (rateViews), not one per agency.
    const rates = await rateViews(db, rows.filter(live), x.s);
    const nodes = [];
    for (const a of rows) {
      const rv = rates.get(a.id) ?? null;
      nodes.push({
        id: a.id,
        parentId: a.parent_id,
        name: a.name,
        code: a.code,
        level: a.level,
        status: a.status,
        owner: a.owner_name,
        tier: a.level_key ?? null,
        tierName: levelName(x.s, a.level_key),
        // Aday ajans / aktif ajans as the agency job last worked it out (agency-activity.mjs).
        // Aday ajans ended (24 Nov 2026): none, so no card shows it.
        activity: null,
        streamers: a.streamers,
        volume30: n(a.volume30),
        orgVolume30: n(a.org_volume30),
        earned30: d4(a.earned30),
        rate: rv?.rate ?? null,
        parentShare: rv?.parentShare ?? null,
        upcoming: rv?.upcoming ?? null,
        score: a.perf ? n(a.perf.score) : null,
        rank: a.perf?.rank ?? null,
        overtakes: a.perf?.overtakes ?? false,
        flags: a.perf?.flags ?? [],
        bd: a.bd_id,
        // The BD and the owner as staff know them: name and ID in the app (bd above stays for the calls).
        bdName: a.bd_user?.name ?? null,
        bdNo: a.bd_user?.no ?? null,
        ownerNo: a.owner_no === null || a.owner_no === undefined ? null : String(a.owner_no),
        // Sahibini değiştir (14 Dec 2026): the owner deleted their account (the panel offers the change).
        ownerDeleted: a.owner_deleted === true,
        // Its own room (owners, 25 Nov 2026), while open: { id, title, no }.
        room: a.room ?? null,
      });
    }
    return { nodes, poolCap: x.s.pool_cap, topRate: x.s.top_rate };
  },

  /**
   * Ajans merkezi at a glance. The last 30 days by gift date, as the report counts them: commission30 with each week's
   * level top-up and without reversed commissions, bd30 with the BD's share of the top-ups; levelPendingBase30, the
   * diamonds of weeks still open (their top-up comes when the week closes). unpaid: what the agencies have earned and
   * no payout has claimed yet, each agency's own balance (agency_ledger without payout_id) counted only when above 0,
   * so one agency's debt doesn't hide another's earnings; with payouts_open it is what the agencies are owed now
   * (the finance panel's Ana panel › Bekleyen ajans hakedişleri).
   */
  async 'GET /api/admin/agency/overview'(req) {
    const x = await center(db, req, 'agencies.view');
    const { level_pending30: pending30, ...r } = (
      await db.query(
        `SELECT (SELECT count(*) FROM agencies a WHERE level = 1 AND status = 'approved' AND NOT ${crewAgencySql('a')})::int AS tops,
                (SELECT count(*) FROM agencies a WHERE level > 1 AND status = 'approved' AND NOT ${crewAgencySql('a')})::int AS subs,
                (SELECT count(*) FROM agencies a WHERE status = 'suspended' AND NOT ${crewAgencySql('a')})::int AS suspended,
                (SELECT count(*) FROM agencies a WHERE status = 'pending' AND NOT ${crewAgencySql('a')})::int AS pending,
                (SELECT count(*) FROM agency_streamers WHERE ended_at IS NULL AND ${notCrew('streamer_id')})::int AS streamers,
                m.base30, m.commission30, m.bd30, m.level_pending30,
                (SELECT coalesce(sum(amount), 0) FROM agency_payouts WHERE status IN ('pending', 'ready')) AS payouts_open,
                (SELECT count(*) FROM agency_payouts WHERE status IN ('pending', 'ready'))::int AS payouts_open_count,
                u.unpaid, u.unpaid_agencies,
                (SELECT count(*) FROM agency_transfers WHERE status = 'pending' AND 'center' = ANY(needs) AND NOT (approvals ? 'center'))::int AS transfers_waiting,
                (SELECT count(*) FROM agency_appeals WHERE status = 'open')::int AS appeals_open,
                (SELECT count(*) FROM income_events WHERE calc_status = 'pending')::int AS calc_pending
           FROM (SELECT coalesce(sum(k.base_diamonds), 0) AS base30, coalesce(sum(${COMMISSION_OF}), 0) AS commission30, coalesce(sum(bd.own + bd.topup), 0) AS bd30,
                        coalesce(sum(k.base_diamonds) FILTER (WHERE NOT x.rev AND k.level_week IS NOT NULL AND x.topup IS NULL), 0) AS level_pending30
                   FROM agency_commissions k ${LEVEL_OF} ${BD_OF} WHERE k.reclaimed_at IS NULL AND k.occurred_at > now() - interval '30 days') m,
                (SELECT coalesce(sum(bal), 0) AS unpaid, count(*)::int AS unpaid_agencies
                   FROM (SELECT sum(amount) AS bal FROM agency_ledger WHERE payout_id IS NULL GROUP BY agency_id) b WHERE bal > 0) u`,
      )
    ).rows[0];
    return {
      ...r,
      base30: n(r.base30),
      commission30: d4(r.commission30),
      bd30: d4(r.bd30),
      levelPendingBase30: n(pending30),
      payouts_open: d4(r.payouts_open),
      unpaid: d4(r.unpaid),
      usd: { base30: usdOf(r.base30), commission30: usdOf(r.commission30), unpaid: usdOf(r.unpaid), payoutsOpen: usdOf(r.payouts_open) },
      poolCap: x.s.pool_cap,
    };
  },

  /**
   * The finance panel's Ajans / BD / Yayıncı lists, taken from here (owners, 22 Nov 2026: they were typed in by hand
   * there, and a streamer the panel didn't know stayed "unmatched"): every agency with its code, status, upper agency,
   * BD and its commission rate now; every BD with an agency; every streamer in an agency now. Read only.
   */
  async 'GET /api/admin/agency/finance-roster'(req) {
    const x = await center(db, req, 'agencies.view');
    const [agencies, bds, streamers] = await Promise.all([
      db.query(
        `SELECT a.*, b.bd_id FROM agencies a LEFT JOIN bd_assignments b ON b.agency_id = a.id AND b.ended_at IS NULL
          WHERE a.status IN ('approved', 'suspended', 'closed') AND NOT ${crewAgencySql('a')} ORDER BY a.level, a.name LIMIT 5000`,
      ),
      db.query(
        `SELECT DISTINCT u.id, u.name, u.public_no FROM bd_assignments b JOIN users u ON u.id = b.bd_id WHERE b.ended_at IS NULL AND u.deleted_at IS NULL ORDER BY u.name LIMIT 5000`,
      ),
      db.query(
        `SELECT m.streamer_id, m.agency_id, u.name, u.public_no FROM agency_streamers m JOIN users u ON u.id = m.streamer_id
          WHERE m.ended_at IS NULL AND u.deleted_at IS NULL AND ${notCrew('u.id')} ORDER BY m.joined_at LIMIT 50000`,
      ),
    ]);
    // Every rate in one statement (rateViews), not one per agency.
    const rates = await rateViews(db, agencies.rows.filter((a) => a.status !== 'closed'), x.s);
    const out = [];
    for (const a of agencies.rows) {
      const rv = rates.get(a.id) ?? null;
      out.push({ id: a.id, code: a.code, name: a.name, status: a.status, parentId: a.parent_id, bd: a.bd_id ?? null, rate: rv?.rate ?? null });
    }
    return {
      agencies: out,
      bds: bds.rows.map((u) => ({ id: u.id, name: u.name, publicNo: u.public_no === null ? null : String(u.public_no) })),
      streamers: streamers.rows.map((m) => ({ id: m.streamer_id, name: m.name, publicNo: m.public_no === null ? null : String(m.public_no), agencyId: m.agency_id })),
      topRate: x.s.top_rate,
      poolCap: x.s.pool_cap,
    };
  },

  /**
   * An agency's streamers now (owners, 11 Dec 2026: the panel showed only how many): each one's ID, name, how and when
   * they joined, and who invited them (an assistant). Read only, newest first, at most 1000.
   */
  async 'GET /api/admin/agency/members'(req, url) {
    await center(db, req, 'agencies.view');
    const id = url.searchParams.get('id') ?? '';
    if (!UUID.test(id)) throw new HttpError(400, 'Ajans seçilmedi');
    const r = await db.query(
      `SELECT u.public_no, u.name, s.method, s.joined_at, i.name AS invited_by_name, i.public_no AS invited_by_no
         FROM agency_streamers s JOIN users u ON u.id = s.streamer_id LEFT JOIN users i ON i.id = s.invited_by
        WHERE s.agency_id = $1 AND s.ended_at IS NULL ORDER BY s.joined_at DESC LIMIT 1000`,
      [id],
    );
    return {
      members: r.rows.map((m) => ({
        publicNo: publicNoOf(m),
        name: m.name,
        method: m.method,
        joinedAt: m.joined_at,
        invitedBy: m.invited_by_name ? { name: m.invited_by_name, publicNo: publicNoOf({ public_no: m.invited_by_no }) } : null,
      })),
    };
  },

  async 'GET /api/admin/agency/list'(req, url) {
    const x = await center(db, req, 'agencies.view');
    const q = url.searchParams;
    const vals = [];
    // A test account's agency is on its person's card (crew.mjs), not among the agencies.
    const where = [`NOT ${crewAgencySql('a')}`];
    if (q.get('status')) where.push(`a.status = $${vals.push(q.get('status'))}`);
    if (q.get('pendingWith')) where.push(`a.pending_with = $${vals.push(q.get('pendingWith'))}`);
    if (q.get('q')) where.push(`(a.name ILIKE $${vals.push(`%${q.get('q')}%`)} OR a.code = upper($${vals.length}))`);
    const r = await db.query(
      `SELECT a.*, u.name AS owner_name, u.public_no::text AS owner_no, u.deleted_at IS NOT NULL AS owner_deleted, p.name AS parent_name,
              (SELECT h.note FROM agency_status_history h WHERE h.agency_id = a.id AND h.to_status = 'closed' AND a.status = 'closed' ORDER BY h.id DESC LIMIT 1) AS close_reason,
              (SELECT row_to_json(z) FROM (SELECT ro.title, ru.public_no::text AS no FROM rooms ro JOIN users ru ON ru.id = ro.owner WHERE ro.id = a.room_id AND a.status = 'closed') z) AS held_room
         FROM agencies a LEFT JOIN users u ON u.id = a.owner_id LEFT JOIN agencies p ON p.id = a.parent_id
        WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC LIMIT 300`,
      vals,
    );
    return {
      agencies: r.rows.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        level: a.level,
        status: a.status,
        pendingWith: a.pending_with,
        parent: a.parent_id ? { id: a.parent_id, name: a.parent_name } : null,
        owner: a.owner_id ? { id: a.owner_id, name: a.owner_name, no: a.owner_no ?? null, deleted: a.owner_deleted === true } : null,
        country: a.country,
        region: a.region,
        contact: { name: a.contact_name, phone: a.contact_phone, email: a.contact_email },
        expectedStreamers: a.expected_streamers,
        description: a.description,
        tier: a.level_key ?? null,
        tierName: levelName(x.s, a.level_key),
        // Aday ajans ended (24 Nov 2026): none, so no card shows it.
        activity: null,
        createdAt: a.created_at,
        // When and why it was closed (the panel's Kapananlar list); null while it is open.
        closedAt: a.closed_at ?? null,
        closeReason: a.close_reason || null,
        // The room it still holds, shut while it does (agency-room-hold.mjs): { title, no }; null for an open agency.
        room: a.held_room ?? null,
      })),
    };
  },

  /**
   * An agency's own room (owners, 25 Nov 2026): { agencyId, roomNo } links the open room that ID names (the room's ID
   * is its owner's); roomNo null takes the link off. Odalar shows the room under the agency's name. Taken off a closed
   * agency, the room is its owner's own again and opens (agency-room-hold.mjs); a closed agency gets no new one.
   */
  async 'POST /api/admin/agency/room'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'), true);
      const off = b.roomNo === null || b.roomNo === '';
      if (!off) mayHaveRoom(a);
      const room = off ? null : await linkRoom(c, a.id, b.roomNo);
      if (!room) await c.query('UPDATE agencies SET room_id = NULL WHERE id = $1', [a.id]);
      await audit(c, x.u.id, 'agency.room', 'agency', a.id, { before: { room: a.room_id ?? null }, after: { room: room?.id ?? null } });
      return { room };
    });
  },

  /**
   * Oda oluştur (owners, 5 Dec 2026): staff open a room for an agency and link it at once, without the Cömertlik level
   * a person needs to open one themselves (rooms.mjs mayOpenRoom). The room is the agency owner's, or the person whose
   * ID staff write (`ownerNo`); its title the agency's name unless staff write one. A person with an open room already:
   * 409 (Oda bağla links that one).
   */
  async 'POST /api/admin/agency/room/create'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'), true);
      mayHaveRoom(a);
      const who = b.ownerNo ? await whoIs(String(b.ownerNo).trim(), c) : a.owner_id ? { id: a.owner_id } : null;
      if (!who) throw new HttpError(404, b.ownerNo ? 'Bu ID’de kullanıcı yok' : 'Ajansın yöneticisi yok: odanın kimin olacağını ID ile yazın');
      const u = (await c.query('SELECT id, public_no FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [who.id])).rows[0];
      if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
      if (await openRoomOf(u.id, c)) throw new HttpError(409, 'Bu kişinin zaten açık bir odası var: Oda bağla ile onu bağlayın');
      const title = text(b.title === undefined || b.title === null || String(b.title).trim() === '' ? a.name.slice(0, 40) : b.title, 1, 40, 'Oda adı');
      await c.query("INSERT INTO rooms (owner, title, announcement, room_type) VALUES ($1, $2, '', 'free')", [u.id, title]);
      const room = await linkRoom(c, a.id, u.public_no);
      await audit(c, x.u.id, 'agency.room', 'agency', a.id, { before: { room: a.room_id ?? null }, after: { room: room.id, created: true, owner: u.id } });
      return { room };
    });
  },

  async 'POST /api/admin/agency/create'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      let parent = null;
      if (b.parentId) {
        parent = await agencyRow(c, uuid(b.parentId, 'üst ajans'), true);
        await checkCanFoundSub(c, parent, x.s);
      }
      const a = await insertAgency(c, b, { parent, owner: b.owner ? uuid(b.owner, 'yönetici') : null, actor: x.u.id, status: 'pending', pendingWith: 'center' });
      await approveAgency(c, a, x.u.id, 'Merkez oluşturdu');
      // Its own room, by the room's ID (owners, 25 Nov 2026): a wrong ID stops the founding, nothing is kept.
      const room = b.roomNo ? await linkRoom(c, a.id, b.roomNo) : null;
      if (room) await audit(c, x.u.id, 'agency.room', 'agency', a.id, { before: { room: null }, after: { room: room.id } });
      return { agency: { id: a.id, code: a.code, name: a.name, level: a.level, status: 'approved', room } };
    });
  },

  async 'POST /api/admin/agency/decide'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (a.status !== 'pending') throw new HttpError(409, 'Bu başvuru onay beklemiyor');
      if (b.approve === true) {
        await approveAgency(c, a, x.u.id, b.note ?? '');
      } else {
        const note = reasonOf(b.note);
        await setStatus(c, a, 'rejected', x.u.id, note);
        await audit(c, x.u.id, 'agency.reject', 'agency', a.id, { reason: note });
      }
      return { status: a.status === 'pending' ? 'approved' : a.status };
    });
  },

  async 'POST /api/admin/agency/status'(req) {
    const b = await readJson(req);
    const done = await tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      const reason = reasonOf(b.reason);
      const from = a.status;
      if (b.status === 'suspended') {
        if (a.status !== 'approved') throw new HttpError(409, 'Yalnızca aktif ajans askıya alınır');
      } else if (b.status === 'approved') {
        if (a.status !== 'suspended') throw new HttpError(409, 'Yalnızca askıdaki ajans yeniden açılır');
      } else if (b.status === 'closed') {
        if (!['approved', 'suspended'].includes(a.status)) throw new HttpError(409, 'Ajans açık değil');
        const ended = await c.query("UPDATE agency_streamers SET ended_at = now(), end_reason = 'agency_closed' WHERE agency_id = $1 AND ended_at IS NULL", [a.id]);
        await c.query('UPDATE agency_parents SET valid_to = now() WHERE agency_id = $1 AND valid_to IS NULL', [a.id]);
        await c.query("UPDATE agency_requests SET status = 'cancelled', decided_at = now() WHERE agency_id = $1 AND status = 'pending'", [a.id]);
        await endAllOf(c, a.id, x.u.id);
        b.ended = ended.rowCount;
      } else bad('Durum: suspended, approved veya closed');
      // Financial history stays as it is: ledger, commissions and payouts are never touched by a status change.
      await setStatus(c, a, b.status, x.u.id, reason);
      // Its owner's family ends with it (owners, 20 Dec 2026).
      const family = b.status === 'closed' && a.owner_id ? await closeFamilyOfAgency(c, a.owner_id, x.u.id) : null;
      await notice(c, a.id, 'status', b.status === 'suspended' ? 'Ajansın askıya alındı' : b.status === 'closed' ? 'Ajansın kapatıldı' : 'Ajansın yeniden aktif', reason);
      await audit(c, x.u.id, 'agency.status', 'agency', a.id, { before: { status: from }, after: { status: b.status, streamersReleased: b.ended ?? 0, ...(family && { familyClosed: family.name, familyMembers: family.members.length }) }, reason });
      return { status: b.status, family };
    });
    // Its room shuts now, not at the next sweep, and nobody opens it (agency-room-hold.mjs).
    if (done.family) tellAgencyFamilyClosed(done.family);
    if (done.status === 'closed') await closeHeldRooms().catch((e) => console.error('closed agency room', e.message));
    return { status: done.status, familyClosed: done.family?.name ?? null };
  },

  /**
   * Adı değiştir (owners, 14 Dec 2026): { id, name } renames an agency under the founding rules (2–60 characters; no
   * other open agency has it, case aside). Every place shows the name from agencies.name, so it changes everywhere at
   * once (Odalar chip, office, chat, lists); the audit keeps old → new and the agency gets a notice.
   */
  async 'POST /api/admin/agency/rename'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (['closed', 'rejected'].includes(a.status)) throw new HttpError(409, 'Kapalı ya da reddedilmiş ajansın adı değişmez');
      const name = text(b.name, 2, 60, 'Ajans adı');
      if (name === a.name) bad('Ad zaten böyle');
      const taken = await c.query("SELECT 1 FROM agencies WHERE lower(name) = lower($1) AND id <> $2 AND status NOT IN ('rejected', 'closed')", [name, a.id]);
      if (taken.rowCount) throw new HttpError(409, 'Bu adla açık bir ajans var');
      await c.query('UPDATE agencies SET name = $2 WHERE id = $1', [a.id, name]).catch((e) => {
        throw e.code === '23505' && e.constraint === 'agencies_open_name' ? new HttpError(409, 'Bu adla açık bir ajans var') : e;
      });
      await notice(c, a.id, 'name', `Ajansının adı “${name}” olarak değiştirildi`, `Eski adı: ${a.name}`);
      await audit(c, x.u.id, 'agency.rename', 'agency', a.id, { before: { name: a.name }, after: { name } });
      return { name };
    });
  },

  /**
   * Sahibini değiştir (owners, 14 Dec 2026): { id, ownerNo, note, resetBalance = true } links the agency to another
   * account, as when its owner deleted their account and opened a new one. The agency stays as it is (code,
   * streamers, level, parent and sub-agencies, assistants, ledger history); only agencies.owner_id moves. Refused: a
   * closed or rejected agency, an unknown or deleted account, the same owner, a person who owns another open agency,
   * streams in one now or is another agency's assistant now, and while a payout of the agency waits (it goes to the
   * owner). The agency's own assistant may take it over (owners, 28 Dec 2026): the assistantship, or an offer of it,
   * ends with the change (`assistantEnded`) and they are told.
   * The agency's room moves with it: rooms.owner is the new account (the room's ID is its owner's), opened again if it
   * closed with the old account, and neither account keeps a Yönetici row in it; refused when the new account has
   * another open room. resetBalance (agencies.ledger as well): the unpaid commission the old owner earned is zeroed by
   * 'adjustment' rows, period by period (closed periods' money, fines included, in the newest closed period), so
   * neither "Çekilebilir" nor "Hesaplanıyor" carries it to the new owner. agency_audit and audit_events keep it.
   */
  async 'POST /api/admin/agency/owner'(req) {
    const b = await readJson(req);
    const ip = clientIp(req);
    const done = await tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const reset = b.resetBalance !== false;
      if (reset) await needPlatform(c, x.acc, 'agencies.ledger', req.url);
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (reset) await notOwnAgency(c, x.u, a.id);
      if (['closed', 'rejected'].includes(a.status)) throw new HttpError(409, 'Kapalı ya da reddedilmiş ajansın sahibi değişmez');
      const note = reasonOf(b.note);
      const who = await whoIs(String(b.ownerNo ?? '').trim(), c);
      if (!who) throw new HttpError(404, 'Bu ID’de açık bir hesap yok');
      const to = (await c.query('SELECT id, name, public_no FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [who.id])).rows[0];
      if (!to) throw new HttpError(404, 'Bu ID’de açık bir hesap yok');
      if (to.id === a.owner_id) bad('Bu hesap zaten ajansın sahibi');
      const owns = await c.query("SELECT name FROM agencies WHERE owner_id = $1 AND id <> $2 AND status IN ('draft', 'pending', 'approved', 'suspended')", [to.id, a.id]);
      if (owns.rowCount) throw new HttpError(409, `Bu hesap zaten ${owns.rows[0].name} ajansının sahibi`);
      const streams = await c.query('SELECT g.name FROM agency_streamers s JOIN agencies g ON g.id = s.agency_id WHERE s.streamer_id = $1 AND s.ended_at IS NULL', [to.id]);
      if (streams.rowCount) throw new HttpError(409, `Bu hesap şu an ${streams.rows[0].name} ajansında yayıncı: önce oradan ayrılmalı`);
      const assists = await c.query('SELECT g.name FROM agency_assistants s JOIN agencies g ON g.id = s.agency_id WHERE s.user_id = $1 AND s.agency_id <> $2 AND s.ended_at IS NULL', [to.id, a.id]);
      if (assists.rowCount) throw new HttpError(409, `Bu hesap şu an ${assists.rows[0].name} ajansında asistan: önce asistanlıktan çıkarılmalı`);
      if ((await c.query("SELECT 1 FROM agency_payouts WHERE agency_id = $1 AND status IN ('pending', 'ready')", [a.id])).rowCount)
        throw new HttpError(409, 'Ajansın bekleyen bir ödeme talebi var: ödeme eski sahibe gider. Önce onu sonuçlandırın (Ödemeler).');
      const from = a.owner_id ? (await c.query('SELECT id, name, public_no, deleted_at FROM users WHERE id = $1', [a.owner_id])).rows[0] : null;

      // The room: the new account owns it; opened again if it closed with the old account.
      let room = null;
      if (a.room_id) {
        const r = (await c.query('SELECT id, owner, closed_at FROM rooms WHERE id = $1 FOR UPDATE', [a.room_id])).rows[0];
        const other = await openRoomOf(to.id, c);
        if (other && other.id !== a.room_id)
          throw new HttpError(409, `Yeni hesabın açık bir odası var (${other.title}): ajansın odası ona geçemez. O odayı kapatın ya da sonra Oda bağla ile onu bağlayın.`);
        await c.query('UPDATE rooms SET owner = $2, closed_at = NULL WHERE id = $1', [r.id, to.id]);
        // No Yönetici row for the new owner (the owner outranks it) nor the old one (no rank left in the room).
        const staff = await c.query('DELETE FROM room_admins WHERE room_id = $1 AND user_id = ANY($2::uuid[])', [r.id, [to.id, r.owner]]);
        // The list pin is the owner's (room-rank.mjs): it follows the room when the new account has none.
        await c.query('UPDATE room_rank_pins SET owner = $2 WHERE owner = $1 AND NOT EXISTS (SELECT 1 FROM room_rank_pins WHERE owner = $2)', [r.owner, to.id]);
        room = { id: r.id, reopened: r.closed_at !== null, fromOwner: r.owner, staffRemoved: staff.rowCount };
      }

      // The new owner holds every agency permission: their staff rows in it end.
      await c.query('UPDATE staff_assignments SET revoked_at = now(), revoked_by = $3 WHERE agency_id = $1 AND user_id = $2 AND revoked_at IS NULL', [a.id, to.id, x.u.id]);
      const assistant = await endForOwner(c, to.id, a.id, x.u.id);
      await c.query('UPDATE agencies SET owner_id = $2 WHERE id = $1', [a.id, to.id]);

      // The old owner's unpaid commission, zeroed bucket by bucket (agency-lib.mjs balances).
      let zeroed = 0;
      const rows = [];
      if (reset) {
        const ledgerNote = (from?.deleted_at ? 'Eski sahip hesabı silindi' : 'Sahip değişti: eski sahibin bakiyesi sıfırlandı').slice(0, 300);
        const sums = (
          await c.query(
            `SELECT CASE WHEN ap.period IS NOT NULL OR l.penalty_id IS NOT NULL THEN NULL ELSE l.period END AS open_period, sum(l.amount) AS s,
                    max(l.penalty_id) AS penalty, max(l.period) FILTER (WHERE l.penalty_id IS NOT NULL) AS penalty_period
               FROM agency_ledger l LEFT JOIN agency_periods ap ON ap.period = l.period
              WHERE l.agency_id = $1 AND l.payout_id IS NULL GROUP BY 1`,
            [a.id],
          )
        ).rows;
        const stamp = Date.now();
        for (const s of sums) {
          const sum = e4(s.s);
          if (sum === 0) continue;
          let period = s.open_period;
          let penalty = null;
          if (period === null) {
            // Payable money goes back in the newest closed period; with none closed yet (only fines), on the fine.
            period = (await c.query('SELECT period FROM agency_periods ORDER BY closed_at DESC LIMIT 1')).rows[0]?.period ?? null;
            if (period === null) [period, penalty] = [s.penalty_period, Number(s.penalty)];
          }
          await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note, created_by, penalty_id) VALUES ($1,'adjustment',$2,$3,$4,$5,$6,$7)", [
            a.id,
            fmt4(-sum),
            `sahip:${stamp}:${period}`,
            period,
            ledgerNote,
            x.u.id,
            penalty,
          ]);
          zeroed += sum;
          rows.push({ period, amount: d4(-sum / 1e4) });
        }
      }

      const before = { owner: from ? { id: from.id, no: from.public_no === null ? null : String(from.public_no), deleted: !!from?.deleted_at } : null };
      const after = { owner: { id: to.id, no: to.public_no === null ? null : String(to.public_no) }, room, resetBalance: reset, zeroed: d4(zeroed / 1e4), rows, ...(assistant && { assistantEnded: true }) };
      await notice(c, a.id, 'owner', 'Ajansın sahibi değişti', `Yeni sahip: ${to.name}`);
      await audit(c, x.u.id, 'agency.owner', 'agency', a.id, { before, after, reason: note });
      await c.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'agency.owner_change', $2, $3, $4)", [
        x.u.id,
        to.id,
        JSON.stringify({ agency: a.id, before, after, note, ...panelDetail(x.u) }),
        ip,
      ]);
      return { answer: { owner: { id: to.id, name: to.name, no: after.owner.no }, room: room && { id: room.id, reopened: room.reopened }, zeroed: d4(zeroed / 1e4), assistantEnded: !!assistant }, assistant, agency: a.name };
    });
    if (done.assistant && !done.assistant.offer) await toldOwner(done.answer.owner.id, done.assistant.id, done.agency);
    return done.answer;
  },

  /** A manual rate correction: from now or a future date, with a reason; optionally held from the engine. */
  async 'POST /api/admin/agency/rate'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.rates');
      // Ajans seviyeleri (24 Nov 2026): the week's level sets the rate.
      if (x) throw new HttpError(409, 'Komisyon oranı artık haftalık ajans seviyesinden gelir; elle oran ve kademe verilmez (Ajans seviyeleri)');
    });
  },

  async 'POST /api/admin/agency/tier'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.rates');
      if (x) throw new HttpError(409, 'Komisyon oranı artık haftalık ajans seviyesinden gelir; elle oran ve kademe verilmez (Ajans seviyeleri)');
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (!a.parent_id || !['approved', 'suspended'].includes(a.status)) throw new HttpError(409, 'Kademe yalnızca açık alt ajanslarda');
      if (!x.s.tiers.some((t) => t.key === b.tier)) bad('Kademe bulunamadı');
      const reason = reasonOf(b.reason);
      const before = { tier: a.tier };
      const r = await applyTier(c, a, b.tier, notPast(b.effectiveFrom), { source: 'manual', actor: x.u.id, reason });
      if (b.holdUntil) await c.query('UPDATE agencies SET tier_hold_until = $2 WHERE id = $1', [a.id, notPast(b.holdUntil)]);
      await audit(c, x.u.id, 'agency.tier', 'agency', a.id, { before, after: { tier: b.tier, rate: r.rate, effectiveFrom: r.effectiveFrom }, reason });
      return r;
    });
  },

  async 'POST /api/admin/agency/parent'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (a.status !== 'approved') throw new HttpError(409, 'Ajans aktif değil');
      const to = b.parentId ? uuid(b.parentId, 'üst ajans') : null;
      if (to === a.parent_id) bad('Bu kayıt zaten böyle');
      await moveParent(c, a, to, x.u.id, reasonOf(b.reason));
      return { parentId: to, level: to ? 2 : 1 };
    });
  },

  async 'POST /api/admin/agency/assign'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const streamer = uuid(b.streamer, 'yayıncı');
      const reason = reasonOf(b.reason);
      const before = await unlinkStreamer(c, streamer, 'admin');
      if (b.agencyId) await linkStreamer(c, streamer, await agencyRow(c, uuid(b.agencyId, 'ajans'), true), 'admin', x.u.id);
      await audit(c, x.u.id, 'streamer.assign', 'streamer', streamer, { before: { agency: before?.agency_id ?? null }, after: { agency: b.agencyId ?? null }, reason });
      return { agencyId: b.agencyId ?? null };
    });
  },

  async 'GET /api/admin/agency/settings'(req) {
    const x = await center(db, req, 'agencies.view');
    const h = await db.query('SELECT s.id, s.key, s.value, s.reason, s.created_at, u.name AS set_by FROM agency_settings s LEFT JOIN users u ON u.id = s.set_by ORDER BY s.id DESC LIMIT 200');
    return { values: x.s, defaults: DEFAULTS, criteria: CRITERIA, incomeTypes: INCOME_TYPES, history: h.rows.map((r) => ({ ...r, id: Number(r.id) })) };
  },

  async 'POST /api/admin/agency/settings'(req) {
    const b = await readJson(req, 50_000);
    return tx(async (c) => {
      await c.query('LOCK TABLE agency_settings IN SHARE ROW EXCLUSIVE MODE');
      const x = await center(c, req, 'agencies.settings');
      if (typeof b.key !== 'string' || !(b.key in DEFAULTS)) bad('Bilinmeyen ayar');
      const reason = reasonOf(b.reason);
      const value = validateSetting(b.key, b.value, x.s);
      // The payouts' two-person rule is not switched off by someone who could then approve and pay alone: only an
      // admin of the app itself or, from the finance panel, its Süper yönetici (app.agency_roles, theirs alone).
      const twoPersonOff = b.key === 'payout_policy' && x.s.payout_policy.two_person && value.two_person === false;
      if (twoPersonOff && !(x.u.panel ? (x.u.panel.perms ?? []).includes('app.agency_roles') : x.acc.admin))
        throw Object.assign(new HttpError(403, 'Ödemelerde iki kişili onayı yalnız Süper yönetici kapatabilir. Kapatılması gerekiyorsa ondan iste.'), { extra: { code: 'super_admin_only' } });
      if (b.key === 'pool_cap' && value < x.s.top_rate) bad('Havuz sınırı üst ajans oranının altına inemez; önce üst ajans oranını düşür');
      await c.query('INSERT INTO agency_settings (key, value, reason, set_by) VALUES ($1,$2,$3,$4)', [b.key, JSON.stringify(value), reason, x.u.id]);
      // Aylık ↔ Haftalık: the earnings of the open periods move to the new kind at once (alignOpenPeriods).
      const moved = b.key === 'commission_period' && value !== x.s.commission_period ? await alignOpenPeriods(c, value) : undefined;
      await audit(c, x.u.id, 'settings.set', 'setting', b.key, { before: x.s[b.key], after: twoPersonOff ? { ...value, twoPersonOff: true, ...panelDetail(x.u) } : value, reason, ...(moved !== undefined && { moved }) });
      return { key: b.key, value, ...(moved !== undefined && { moved }) };
    });
  },

  async 'POST /api/admin/agency/performance/run'(req) {
    const b = await readJson(req);
    const x = await center(db, req, 'agencies.performance');
    // The performance engine set rates by score; the weekly levels replaced it (agency-levels.mjs).
    if (x) throw new HttpError(409, 'Komisyon oranı artık haftalık ajans seviyesinden gelir; elle oran ve kademe verilmez (Ajans seviyeleri)');
    await calcPending();
    const r = await tx((c) =>
      runPerformance(c, {
        asOf: TEST && b.asOf ? new Date(b.asOf) : new Date(),
        effectiveFrom: b.effectiveFrom ? notPast(b.effectiveFrom) : null,
        dryRun: b.dryRun === true,
        actor: x.u.id,
        note: typeof b.note === 'string' ? b.note.slice(0, 300) : 'Elle değerlendirme',
      }),
    );
    return r;
  },

  async 'GET /api/admin/agency/performance'(req, url) {
    const x = await center(db, req, 'agencies.view');
    const runs = await db.query('SELECT r.*, u.name AS run_by_name FROM agency_perf_runs r LEFT JOIN users u ON u.id = r.run_by ORDER BY r.id DESC LIMIT 30');
    const runId = url.searchParams.get('runId') ? Number(url.searchParams.get('runId')) : runs.rows[0] ? Number(runs.rows[0].id) : null;
    const scores = runId
      ? await db.query('SELECT sc.*, a.name, a.level, p.name AS parent_name FROM agency_perf_scores sc JOIN agencies a ON a.id = sc.agency_id LEFT JOIN agencies p ON p.id = sc.parent_id WHERE sc.run_id = $1 ORDER BY sc.rank', [runId])
      : { rows: [] };
    return {
      runs: runs.rows.map((r) => ({ id: Number(r.id), asOf: r.as_of, windowFrom: r.window_from, effectiveFrom: r.effective_from, dryRun: r.dry_run, cadenceKey: r.cadence_key, runBy: r.run_by_name, note: r.note })),
      runId,
      scores: scores.rows.map((s) => ({
        agencyId: s.agency_id,
        name: s.name,
        level: s.level,
        parent: s.parent_id ? { id: s.parent_id, name: s.parent_name } : null,
        score: n(s.score),
        rank: s.rank,
        parentScore: s.parent_score === null ? null : n(s.parent_score),
        overtakes: s.overtakes,
        qualified: s.qualified_tier,
        current: s.current_tier,
        assigned: s.assigned_tier,
        assignedName: tierName(x.s, s.assigned_tier),
        change: s.change,
        streak: s.streak,
        flags: s.flags,
        metrics: s.metrics,
        normalized: s.normalized,
      })),
    };
  },

  /** Computes the commissions still waiting now, one income at a time (calcPending): { checked, computed, failed }. */
  async 'POST /api/admin/agency/commissions/run'(req) {
    await center(db, req, 'agencies.ledger');
    return calcPending();
  },

  /**
   * Records a streamer income the commission is based on, outside gifts (a campaign, bonus or task reward the
   * platform pays). It does not move diamonds: the wallet credit is the paying feature's job.
   */
  async 'POST /api/admin/agency/income'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      const streamer = uuid(b.streamer, 'yayıncı');
      if (ownAccounts(x.u).includes(streamer)) throw Object.assign(new HttpError(409, 'Bu yayıncı hesabı senin; kendine gelir kaydedemezsin. Başka bir yetkili kaydetsin.'), { extra: { code: 'own_account' } });
      const now = (await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [streamer])).rows[0];
      if (now) await notOwnAgency(c, x.u, now.agency_id);
      if (!INCOME_TYPES.includes(b.type)) bad('Geçersiz gelir türü');
      if (!Number.isSafeInteger(b.diamonds) || b.diamonds === 0 || Math.abs(b.diamonds) > 1e10) bad('Geçersiz elmas');
      if (b.type === 'refund' ? b.diamonds > 0 : b.diamonds < 0) bad('İade negatif, diğer gelirler pozitif olmalı');
      if (typeof b.ref !== 'string' || !REF.test(b.ref)) bad('Geçersiz istek kimliği');
      const at = TEST && b.occurredAt ? new Date(b.occurredAt) : null;
      const com = await recordIncome(c, streamer, b.type, `manual:${b.ref}`, b.diamonds, at);
      await audit(c, x.u.id, 'income.record', 'streamer', streamer, { after: { type: b.type, diamonds: b.diamonds, ref: b.ref, occurredAt: at } });
      const ev = await c.query('SELECT id, calc_status FROM income_events WHERE source_ref = $1', [`manual:${b.ref}`]);
      if (!ev.rowCount) throw new HttpError(500, 'Gelir kaydedilemedi');
      return { eventId: Number(ev.rows[0].id), status: ev.rows[0].calc_status, commission: com ? { id: Number(com.id), txn: com.txn, totalRate: n(com.total_rate), agencyAmount: d4(com.agency_amount), parentAmount: d4(com.parent_amount) } : null };
    });
  },

  async 'POST /api/admin/agency/commissions/reverse'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      const reason = reasonOf(b.reason);
      const id = Number(b.commissionId);
      if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Ters kaydı yapılacak komisyon yok');
      const { rows: _rows, ...out } = await reverseCommission(c, x, id, reason);
      return out;
    });
  },

  /**
   * Yayıncıyı eski ajansına geri al (owners, 5 Dec 2026): a streamer who opened another account and joined another
   * agency, which the agencies proved and the system missed, goes back to agency `agencyId` as of `since` (default the
   * week's Monday 00:00, Türkiye; at most RECLAIM_DAYS back). The commissions her current agency got from her since
   * then are reversed with everything they gave (reverseCommission; one already reversed stays so), her link to it
   * ends at `since` (or where it began, if later) and her link to the old agency starts at `since`; then the same
   * incomes (and those of that time no agency had) are computed again, at the old agency's own rate. Her own diamonds
   * do not move. `reason` is the evidence note. Replay-safe by `ref`. The finance panel gets one agency_move event.
   */
  async 'POST /api/admin/agency/reclaim'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      await needPlatform(c, x.acc, 'agencies.manage', req.url);
      const streamer = uuid(b.streamer, 'yayıncı');
      const to = uuid(b.agencyId, 'ajans');
      const reason = reasonOf(b.reason);
      if (typeof b.ref !== 'string' || !REF.test(b.ref)) bad('Geçersiz istek kimliği');
      const seen = (await c.query('SELECT * FROM agency_reclaims WHERE ref = $1', [b.ref])).rows[0];
      if (seen) return { ...reclaimView(seen), replay: true };
      const since = dateParam(b.since, weekBounds(weekStartOf()).from);
      if (since.getTime() > Date.now()) bad('Başlangıç tarihi ileride olamaz');
      if (since.getTime() < Date.now() - RECLAIM_DAYS * 86400e3) bad(`En fazla ${RECLAIM_DAYS} gün geriye gidilebilir`);
      if (ownAccounts(x.u).includes(streamer)) throw Object.assign(new HttpError(409, 'Bu yayıncı hesabı senin; başka bir yetkili yapsın.'), { extra: { code: 'own_account' } });
      const cur = (await c.query('SELECT * FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL FOR UPDATE', [streamer])).rows[0];
      if (!cur) throw new HttpError(409, 'Bu yayıncı şu an bir ajansta değil; Yayıncı bağla ile ekleyin');
      if (cur.agency_id === to) throw new HttpError(409, 'Yayıncı zaten bu ajansta');
      const other = await c.query('SELECT 1 FROM agency_streamers WHERE streamer_id = $1 AND id <> $2 AND ended_at > $3', [streamer, cur.id, since]);
      if (other.rowCount) throw new HttpError(409, 'Yayıncı bu tarihten sonra başka bir ajansta da bulunmuş; başlangıcı şimdiki ajansına girdiği güne çekin');
      await notOwnAgency(c, x.u, cur.agency_id);
      await notOwnAgency(c, x.u, to);
      const target = await agencyRow(c, to);
      if (target.status !== 'approved') throw new HttpError(409, 'Bu ajans şu an yayıncı kabul etmiyor');
      const rc = (
        await c.query('INSERT INTO agency_reclaims (ref, streamer_id, from_agency_id, to_agency_id, since, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [
          b.ref,
          streamer,
          cur.agency_id,
          to,
          since,
          reason,
          x.u.id,
        ])
      ).rows[0];

      // 1. What her current agency got from her since then comes back.
      const ks = await c.query('SELECT id, income_event_id FROM agency_commissions WHERE streamer_id = $1 AND agency_id = $2 AND reclaimed_at IS NULL AND occurred_at >= $3 ORDER BY id', [
        streamer,
        cur.agency_id,
        since,
      ]);
      let fromAmount = 0;
      for (const k of ks.rows) {
        const live = await c.query('SELECT 1 FROM agency_ledger l WHERE l.commission_id = $1 AND NOT EXISTS (SELECT 1 FROM agency_ledger r WHERE r.reverses = l.id)', [k.id]);
        if (!live.rowCount) continue; // the centre reversed it before: it stays reversed, nobody gets it
        const r = await reverseCommission(c, x, Number(k.id), reason, { notify: false, extra: { reclaim: Number(rc.id) } });
        fromAmount += r.rows.filter((l) => l.agency_id === cur.agency_id).reduce((t, l) => t + e4(l.amount), 0);
        await c.query('UPDATE agency_commissions SET reclaimed_at = now(), reclaim_id = $2 WHERE id = $1', [k.id, rc.id]);
        await c.query("UPDATE income_events SET calc_status = 'pending' WHERE id = $1", [k.income_event_id]);
      }

      // 2. Her links: the current one ends at `since` (nothing of it is left if it began later), the old agency's starts then.
      await c.query("UPDATE agency_streamers SET ended_at = greatest(joined_at, $2), end_reason = 'reclaimed' WHERE id = $1", [cur.id, since]);
      const link = await linkStreamer(c, streamer, target, 'admin', x.u.id);
      await c.query('UPDATE agency_streamers SET joined_at = $2 WHERE id = $1', [link.id, since]);
      await c.query("UPDATE agency_transfers SET status = 'cancelled', decided_at = now(), decision_note = 'Yayıncı eski ajansına geri alındı' WHERE streamer_id = $1 AND status = 'pending'", [streamer]);

      // 3. The same incomes, and those of that time no agency had, are computed again: now for the old agency.
      await c.query("UPDATE income_events SET calc_status = 'pending' WHERE streamer_id = $1 AND occurred_at >= $2 AND calc_status = 'no_agency'", [streamer, since]);
      const evs = await c.query("SELECT id, diamonds FROM income_events WHERE streamer_id = $1 AND occurred_at >= $2 AND calc_status = 'pending' ORDER BY id", [streamer, since]);
      let toAmount = 0;
      let diamonds = 0;
      let moved = 0;
      for (const ev of evs.rows) {
        const com = await calcEvent(c, ev.id);
        if (!com) continue;
        moved++;
        diamonds += Number(ev.diamonds);
        const own = await c.query('SELECT coalesce(sum(amount), 0) AS a FROM agency_ledger WHERE commission_id = $1 AND agency_id = $2', [com.id, to]);
        toAmount += e4(own.rows[0].a);
      }
      const done = (
        await c.query('UPDATE agency_reclaims SET moved = $2, diamonds = $3, from_amount = $4, to_amount = $5 WHERE id = $1 RETURNING *', [rc.id, moved, diamonds, fmt4(fromAmount), fmt4(toAmount)])
      ).rows[0];

      const name = (await c.query('SELECT name FROM users WHERE id = $1', [streamer])).rows[0]?.name ?? 'Bir yayıncı';
      const day = since.toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });
      await notice(c, cur.agency_id, 'transfer', 'Yayıncı eski ajansına geri alındı', `${name}, ${day} tarihinden geçerli olarak önceki ajansına döndü; bu tarihten beri ondan gelen ${d4(fromAmount)} elmas komisyon geri alındı. Gerekçe: ${reason}`);
      await notice(c, to, 'transfer', 'Yayıncın ajansına geri döndü', `${name}, ${day} tarihinden geçerli olarak ajansına döndü; bu tarihten beri kazandığı gelirin ${d4(toAmount)} elmas komisyonu hesabına yazıldı.`);
      await audit(c, x.u.id, 'streamer.reclaim', 'streamer', streamer, {
        before: { agency: cur.agency_id },
        after: { agency: to, since, moved, diamonds, fromAmount: d4(fromAmount), toAmount: d4(toAmount), reclaim: Number(rc.id), ...panelDetail(x.u) },
        reason,
      });
      await queueEvent(c, agencyMove({ id: Number(rc.id), streamerId: streamer, fromId: cur.agency_id, toId: to, since, at: new Date(rc.created_at) }));
      return reclaimView(done);
    });
  },

  async 'GET /api/admin/agency/reclaims'(req, url) {
    await center(db, req, 'agencies.view');
    const streamer = url.searchParams.get('streamer');
    const r = await db.query(
      `SELECT r.*, f.name AS from_name, t.name AS to_name, u.name AS streamer_name, u.public_no
         FROM agency_reclaims r JOIN agencies f ON f.id = r.from_agency_id JOIN agencies t ON t.id = r.to_agency_id JOIN users u ON u.id = r.streamer_id
        ${streamer ? 'WHERE r.streamer_id = $1' : ''} ORDER BY r.id DESC LIMIT 100`,
      streamer ? [uuid(streamer, 'yayıncı')] : [],
    );
    return { reclaims: r.rows.map((x) => ({ ...reclaimView(x), streamerName: x.streamer_name, streamerNo: x.public_no ?? null, fromName: x.from_name, toName: x.to_name })) };
  },

  /** Ajans cezaları: the kinds staff pick from (Defter ve kurallar › Ceza türleri). */
  async 'GET /api/admin/agency/penalty-types'(req) {
    await center(db, req, 'agencies.view');
    const r = await db.query('SELECT * FROM agency_penalty_types ORDER BY active DESC, sort, id');
    return { types: r.rows.map(penaltyTypeView) };
  },

  /** Adds a type (no id) or changes one: name, default diamonds (0: typed each time), violation points, on/off, order. */
  async 'POST /api/admin/agency/penalty-types'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      const name = text(b.name, 2, 60, 'Ad');
      if (!Number.isSafeInteger(b.diamonds) || b.diamonds < 0 || b.diamonds > PENALTY_MAX) bad('Varsayılan tutar 0 ya da pozitif bir elmas sayısı olmalı');
      if (!Number.isSafeInteger(b.points) || b.points < 0 || b.points > 100) bad('İhlal puanı 0–100');
      if (typeof b.active !== 'boolean') bad('Açık/kapalı seçilmeli');
      const sort = Number.isSafeInteger(b.sort) ? b.sort : 0;
      // Compared in Turkish here (the database's lower() leaves İ as it is).
      const key = (v) => v.toLocaleLowerCase('tr-TR');
      const all = await c.query('SELECT id, name FROM agency_penalty_types WHERE id <> $1', [Number.isSafeInteger(b.id) ? b.id : 0]);
      if (all.rows.some((t) => key(t.name) === key(name))) throw new HttpError(409, 'Bu adla bir ceza türü zaten var');
      let before = null;
      let row;
      if (b.id === undefined || b.id === null) {
        row = (await c.query('INSERT INTO agency_penalty_types (name, diamonds, points, active, sort, updated_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [name, b.diamonds, b.points, b.active, sort, x.u.id])).rows[0];
      } else {
        before = (await c.query('SELECT * FROM agency_penalty_types WHERE id = $1 FOR UPDATE', [b.id])).rows[0];
        if (!before) throw new HttpError(404, 'Ceza türü bulunamadı');
        row = (await c.query('UPDATE agency_penalty_types SET name = $2, diamonds = $3, points = $4, active = $5, sort = $6, updated_by = $7, updated_at = now() WHERE id = $1 RETURNING *', [b.id, name, b.diamonds, b.points, b.active, sort, x.u.id])).rows[0];
      }
      await audit(c, x.u.id, 'agency.penalty_type', 'penalty_type', String(row.id), { before: before && penaltyTypeView(before), after: penaltyTypeView(row) });
      return { type: penaltyTypeView(row) };
    });
  },

  /**
   * Fines agency `agencyId` `diamonds` of type `typeId` for `reason` (the case and its evidence), once per `ref`. The fine
   * is a minus row of its ledger that counts at once, whatever the period (balances, agency.mjs payouts/request): its
   * balance may go below zero, and it can withdraw again once its earnings have covered it. The type's violation points
   * go to its reliability score. Nobody fines an agency they belong to.
   */
  async 'POST /api/admin/agency/penalty'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      if (typeof b.ref !== 'string' || !REF.test(b.ref)) bad('Geçersiz istek kimliği');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'));
      await notOwnAgency(c, x.u, a.id);
      const same = (await c.query('SELECT * FROM agency_penalties WHERE ref = $1', [b.ref])).rows[0];
      if (same) {
        if (same.agency_id !== a.id) throw new HttpError(409, 'Bu istek kimliği başka bir ceza için kullanıldı');
        return { penalty: penaltyView(same), replay: true };
      }
      const t = (await c.query('SELECT * FROM agency_penalty_types WHERE id = $1', [Number.isSafeInteger(b.typeId) ? b.typeId : 0])).rows[0];
      if (!t || !t.active) bad('Ceza türünü seç');
      if (!Number.isSafeInteger(b.diamonds) || b.diamonds < 1 || b.diamonds > PENALTY_MAX) bad('Ceza tutarını elmas olarak yaz (en az 1)');
      const reason = reasonOf(b.reason);
      const ins = await c.query(
        'INSERT INTO agency_penalties (ref, agency_id, type_id, type_name, diamonds, points, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (ref) DO NOTHING RETURNING *',
        [b.ref, a.id, t.id, t.name, b.diamonds, t.points, reason, x.u.id],
      );
      // The same ref sent twice at once: the second waits for the first and gets its fine.
      if (!ins.rowCount) return { penalty: penaltyView((await c.query('SELECT * FROM agency_penalties WHERE ref = $1', [b.ref])).rows[0]), replay: true };
      let p = ins.rows[0];
      const note = `Ceza: ${t.name}. ${reason}`.slice(0, 300);
      if (t.points > 0) {
        const v = await c.query('INSERT INTO agency_violations (agency_id, points, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [a.id, t.points, note, x.u.id]);
        p = (await c.query('UPDATE agency_penalties SET violation_id = $2 WHERE id = $1 RETURNING *', [p.id, v.rows[0].id])).rows[0];
      }
      const period = periodOf(new Date(), x.s.commission_period);
      await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note, created_by, penalty_id) VALUES ($1,'adjustment',$2,$3,$4,$5,$6,$7)", [
        a.id,
        -b.diamonds,
        `ceza:${p.id}`,
        period,
        note,
        x.u.id,
        p.id,
      ]);
      await notice(c, a.id, 'violation', 'Ajansına ceza kesildi', `${t.name}: ${b.diamonds.toLocaleString('tr-TR')} elmas. ${reason} Bakiyen eksideyse kazancın cezayı kapatınca yeniden para çekebilirsin.`);
      await audit(c, x.u.id, 'agency.penalty', 'agency', a.id, { after: { penalty: Number(p.id), type: t.name, diamonds: b.diamonds, points: t.points, period }, reason });
      const open = await c.query("SELECT 1 FROM agency_payouts WHERE agency_id = $1 AND status IN ('pending', 'ready')", [a.id]);
      return { penalty: penaltyView(p), balance: (await balances(c, a.id)).available, openPayout: open.rowCount > 0, replay: false };
    });
  },

  /** Cancels fine `id` (an accepted appeal, a mistake): a plus row of the same amount, and its points no longer count. */
  async 'POST /api/admin/agency/penalty/cancel'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      if (!Number.isSafeInteger(b.id)) bad('Geçersiz ceza');
      const p0 = (await c.query('SELECT agency_id FROM agency_penalties WHERE id = $1', [b.id])).rows[0];
      if (!p0) throw new HttpError(404, 'Ceza bulunamadı');
      await notOwnAgency(c, x.u, p0.agency_id);
      const p = (await c.query('SELECT * FROM agency_penalties WHERE id = $1 FOR UPDATE', [b.id])).rows[0];
      if (p.cancelled_at) return { penalty: penaltyView(p), replay: true };
      const reason = reasonOf(b.reason);
      const done = (await c.query('UPDATE agency_penalties SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1 RETURNING *', [p.id, x.u.id, reason])).rows[0];
      const period = periodOf(new Date(), x.s.commission_period);
      await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note, created_by, penalty_id) VALUES ($1,'adjustment',$2,$3,$4,$5,$6,$7)", [
        p.agency_id,
        Number(p.diamonds),
        `ceza:${p.id}:iptal`,
        period,
        `Ceza iptal: ${p.type_name}. ${reason}`.slice(0, 300),
        x.u.id,
        p.id,
      ]);
      await notice(c, p.agency_id, 'violation', 'Cezan iptal edildi', `${p.type_name}: ${Number(p.diamonds).toLocaleString('tr-TR')} elmas bakiyene geri yazıldı. ${reason}`);
      await audit(c, x.u.id, 'agency.penalty_cancel', 'agency', p.agency_id, { before: { penalty: Number(p.id), cancelled: false }, after: { cancelled: true, diamonds: Number(p.diamonds) }, reason });
      return { penalty: penaltyView(done), replay: false };
    });
  },

  /** Fines, newest first: all, or one agency's (`agency`). */
  async 'GET /api/admin/agency/penalties'(req, url) {
    await center(db, req, 'agencies.view');
    const agency = url.searchParams.get('agency');
    const r = await db.query(
      `SELECT p.*, a.name AS agency_name, a.code AS agency_code, u.name AS by_name, cu.name AS cancelled_by_name
         FROM agency_penalties p JOIN agencies a ON a.id = p.agency_id LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users cu ON cu.id = p.cancelled_by
        ${agency ? 'WHERE p.agency_id = $1' : ''} ORDER BY p.id DESC LIMIT 200`,
      agency ? [uuid(agency, 'ajans')] : [],
    );
    return { penalties: r.rows.map((p) => ({ ...penaltyView(p), agencyName: p.agency_name, agencyCode: p.agency_code, by: p.by_name, cancelledBy: p.cancelled_by_name })) };
  },

  async 'POST /api/admin/agency/adjust'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.ledger');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'));
      await notOwnAgency(c, x.u, a.id);
      if (typeof b.amount !== 'number' || !Number.isFinite(b.amount) || b.amount === 0 || Math.abs(b.amount) > 1e10) bad('Geçersiz tutar');
      if (typeof b.ref !== 'string' || !REF.test(b.ref)) bad('Geçersiz istek kimliği');
      const reason = reasonOf(b.reason);
      const period = periodOf(new Date(), x.s.commission_period);
      const r = await c.query(
        "INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, note, created_by) VALUES ($1,'adjustment',$2,$3,$4,$5,$6) ON CONFLICT (agency_id, kind, ref) DO NOTHING RETURNING id",
        [a.id, fmt4(e4(b.amount)), b.ref, period, reason, x.u.id],
      );
      if (r.rowCount) {
        await notice(c, a.id, 'ledger', 'Komisyon düzeltmesi', `${d4(b.amount)} elmas: ${reason}`);
        await audit(c, x.u.id, 'ledger.adjust', 'agency', a.id, { after: { amount: d4(b.amount), period }, reason });
      }
      return { id: r.rowCount ? Number(r.rows[0].id) : null, replay: !r.rowCount, period };
    });
  },

  async 'POST /api/admin/agency/periods/close'(req) {
    const b = await readJson(req);
    const x = await center(db, req, 'agencies.ledger');
    const end = periodEnd(String(b.period ?? ''));
    if (end > new Date()) bad('Dönem henüz bitmedi');
    // The commissions still waiting first, one at a time (calcPending): one that fails doesn't keep the period open; it
    // stays pending and, computed later, goes into the period open then (calcEvent). `calc` says how many failed.
    const calc = await calcPending();
    const r = await db.query('INSERT INTO agency_periods (period, closed_by) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING period', [b.period, x.u.id]);
    await audit(db, x.u.id, 'period.close', 'period', b.period, { after: { closed: r.rowCount > 0, calcFailed: calc.failed } });
    return { period: b.period, closed: true, replay: !r.rowCount, calc };
  },

  /**
   * Bakiyeler (owners, 21 Dec 2026: "bu bilgileri alabileceğimiz yer var mı panelde"): every agency's money now
   * (balances(): available = closed periods' unclaimed, calculating = open periods, in a payout, paid), the newest
   * periods with when each closed or will close (period_close_days after its end), and a check of the last closed
   * week: the bonus run and the level run done, everyone who reached a bonus tier paid (earnersOf, the rule the run
   * pays by), each bonus in the wallet and with its notice, no income with two commissions, no commission without its
   * ledger row. Read only.
   */
  async 'GET /api/admin/agency/balances'(req) {
    const x = await center(db, req, 'agencies.view');
    const agencies = (
      await db.query(
        `SELECT a.id, a.name, a.code, a.status, u.public_no AS owner_no,
                coalesce(sum(l.amount) FILTER (WHERE l.payout_id IS NULL AND (ap.period IS NOT NULL OR l.penalty_id IS NOT NULL)), 0) AS available,
                coalesce(sum(l.amount) FILTER (WHERE l.payout_id IS NULL AND ap.period IS NULL AND l.penalty_id IS NULL), 0) AS calculating,
                coalesce(sum(l.amount) FILTER (WHERE p.status IN ('pending', 'ready')), 0) AS in_payout,
                coalesce(sum(l.amount) FILTER (WHERE p.status = 'paid'), 0) AS paid
           FROM agency_ledger l JOIN agencies a ON a.id = l.agency_id LEFT JOIN users u ON u.id = a.owner_id
           LEFT JOIN agency_payouts p ON p.id = l.payout_id LEFT JOIN agency_periods ap ON ap.period = l.period
          GROUP BY a.id, u.public_no ORDER BY available DESC, calculating DESC, a.name LIMIT 5000`,
      )
    ).rows.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      status: r.status,
      ownerNo: r.owner_no === null ? null : String(r.owner_no),
      available: d4(r.available),
      calculating: d4(r.calculating),
      inPayout: d4(r.in_payout),
      paid: d4(r.paid),
    }));
    const closeDays = Number(x.s.period_close_days) || 0;
    const periods = (
      await db.query(
        `SELECT g.period, sum(g.amount) AS amount, count(DISTINCT g.agency_id)::int AS agencies, ap.closed_at, ap.closed_by IS NOT NULL AS by_hand, cu.name AS closed_by_name
           FROM agency_ledger g LEFT JOIN agency_periods ap ON ap.period = g.period LEFT JOIN users cu ON cu.id = ap.closed_by
          GROUP BY g.period, ap.closed_at, ap.closed_by, cu.name ORDER BY g.period DESC LIMIT 8`,
      )
    ).rows.map((r) => {
      let end = null;
      try {
        end = periodEnd(r.period);
      } catch {}
      return {
        period: r.period,
        amount: d4(r.amount),
        agencies: r.agencies,
        closedAt: r.closed_at,
        byHand: r.closed_at ? r.by_hand : null,
        closedBy: r.closed_at && r.by_hand ? r.closed_by_name : null,
        endsAt: end,
        closesAt: !r.closed_at && end ? new Date(+end + closeDays * 86400e3) : null,
      };
    });
    return { agencies, periods, closeDays, period: x.s.commission_period, check: await weekCheck() };
  },

  async 'GET /api/admin/agency/payouts'(req, url) {
    const x = await center(db, req);
    if (!['agencies.payouts.approve', 'agencies.payouts.pay', 'agencies.ledger'].some((p) => x.acc.admin || x.acc.platform.has(p))) await needPlatform(db, x.acc, 'agencies.payouts.approve');
    const st = url.searchParams.get('status');
    const r = await db.query(
      `SELECT p.*, a.name AS agency_name, a.code, a.status AS agency_status, a.owner_id, u.name AS requested_by_name, ap.name AS approved_by_name, bk.name AS bank_name, bk.public_no::text AS bank_no, dp.paid_at AS bank_paid_at
         FROM agency_payouts p JOIN agencies a ON a.id = p.agency_id JOIN users u ON u.id = p.requested_by LEFT JOIN users ap ON ap.id = p.approved_by LEFT JOIN users bk ON bk.id = p.bank_id
         LEFT JOIN diamond_sale_paid dp ON dp.transfer = p.transfer_id
        ${st ? 'WHERE p.status = $1' : ''} ORDER BY p.id DESC LIMIT 200`,
      st ? [st] : [],
    );
    // payable: false = commission on a server with play money; it can't be approved or paid (agency.mjs PLAY_PAYOUT).
    const playMoney = await playMoneyOn(db);
    // The TL to send now, at the payout rate in effect (Canlı ayarlar › payout_usd_try); paid ones keep theirs.
    const rate = live().payoutUsdTry;
    // Open ones: a live ban of the agency's owner, for staff to see before approving or paying (null otherwise).
    const bans = new Map();
    for (const id of new Set(r.rows.filter((p) => p.status === 'pending' || p.status === 'ready').map((p) => p.agency_id))) bans.set(id, await ownerBan(db, id));
    // Payoneer (payoneer.mjs): the owner's link, the transfer and whether it can be sent now; null when Payoneer isn't set up.
    const pz = await agencyPayoneer(db, r.rows, x);
    // Ödeme bilgisi (agency.mjs payouts/request, 21 Dec 2026): to the staff who approve or pay, not to Komisyon
    // defteri readers. idName: the name on the owner's verified ID, for a holder that doesn't match it.
    const seesPayTo = x.acc.admin || x.acc.platform.has('agencies.payouts.approve') || x.acc.platform.has('agencies.payouts.pay');
    const names = new Map();
    if (seesPayTo) for (const id of new Set(r.rows.filter((p) => p.holder_matches_id === false).map((p) => p.owner_id))) names.set(id, await idName(id));
    return {
      playMoney,
      payUsdTry: rate,
      payouts: r.rows.map((p) => ({
        id: Number(p.id),
        agency: { id: p.agency_id, name: p.agency_name, code: p.code, status: p.agency_status },
        amount: d4(p.amount),
        usd: n(p.usd),
        tlNow: payoutTl(n(p.usd), rate),
        payUsdTry: p.pay_usd_try === null ? null : n(p.pay_usd_try),
        payTl: p.pay_tl === null ? null : n(p.pay_tl),
        currency: p.currency,
        status: p.status,
        statusLabel: STATUS_LABEL[p.status],
        // Sent to a Jeton Noktası by the agency's owner (agency.mjs payouts/bank, Dec 2026): paid by the bank, in TL,
        // outside the app; nothing for staff to approve or pay. An older panel doesn't read it (it shows the note).
        // sale / paidAt: its diamond sale, and when the bank's payment was marked (jeton.mjs markSalePaid; null: not yet).
        bank: p.bank_id ? { id: p.bank_id, name: p.bank_name, no: p.bank_no ?? null, sale: p.transfer_id === null ? null : Number(p.transfer_id), paidAt: p.bank_paid_at ?? null } : null,
        // Moved into the owner's own diamonds (agency.mjs payouts/self, 11 Dec 2026): no money sent; the owner's withdrawal is.
        self: p.self_transfer === true,
        requestedBy: p.requested_by_name,
        requestedAt: p.requested_at,
        approvedBy: p.approved_by_name,
        approvedAt: p.approved_at,
        paidAt: p.paid_at,
        paymentRef: p.payment_ref,
        note: p.note,
        payable: !playMoney,
        banned: p.status === 'pending' || p.status === 'ready' ? (bans.get(p.agency_id) ?? null) : null,
        // Güvenlik incelemesi (finance-guard.mjs): approved only with a note while it is open (an older panel shows the refusal).
        review: p.review ?? null,
        underReview: (p.status === 'pending' || p.status === 'ready') && !!p.review && !p.released_at,
        releasedAt: p.released_at ?? null,
        payoneer: pz.get(Number(p.id)) ?? null,
        // null: none typed (an older app, or not shown to this staffer); an older panel doesn't read them.
        payTo: seesPayTo ? payToView(p) : null,
        holderMatchesId: seesPayTo ? (p.holder_matches_id ?? null) : null,
        idName: seesPayTo && p.holder_matches_id === false ? (names.get(p.owner_id) ?? null) : null,
      })),
    };
  },

  /**
   * approve (pending → ready), pay (ready → paid, with the payment reference), reject, cancel. Approving and paying
   * re-check the agency owner's account (the money goes to them): a live ban is refused (account_banned) unless staff
   * send force with a note, as a withdrawal's start (withdraw.mjs); audited.
   */
  async 'POST /api/admin/agency/payouts/decide'(req) {
    const b = await readJson(req);
    const ip = clientIp(req);
    return tx(async (c) => {
      const x = await center(c, req);
      // The action's permission before the payout is looked up and locked: without it, nothing about it is learned.
      await needPlatform(c, x.acc, b.action === 'pay' ? 'agencies.payouts.pay' : 'agencies.payouts.approve', String(b.payoutId ?? ''));
      const p = (await c.query('SELECT * FROM agency_payouts WHERE id = $1 FOR UPDATE', [b.payoutId])).rows[0];
      if (!p) throw new HttpError(404, 'Ödeme talebi bulunamadı');
      // Separation of duties: nobody decides a payout of an agency they belong to or that they requested.
      if (x.acc.agency.has(p.agency_id) || p.requested_by === x.u.id) throw new HttpError(403, 'Kendi ajansının veya kendi talebinin ödemesine karar veremezsin');
      if (ownAccounts(x.u).includes(p.requested_by))
        throw Object.assign(new HttpError(409, 'Bu ödeme talebini panelde senin adına kayıtlı bir uygulama hesabı açtı. Kendi talebine karar veremezsin; başka bir yetkili karar versin.'), {
          extra: { code: 'own_account' },
        });
      await notOwnAgency(c, x.u, p.agency_id);
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : '';
      const force = b.force === true;
      /** The owner's live ban: refused unless forced with a note; what the audit records. */
      const banCheck = async (verb) => {
        const ban = await ownerBan(c, p.agency_id);
        if (!ban) return {};
        if (!force)
          throw Object.assign(new HttpError(409, `Bu ajansın sahibinin hesabı banlı (${ban.reason}, ${banUntilText(ban)}). Parayı gönderme; ödenecekse nedenini yazıp yine de ${verb}.`), {
            extra: { code: 'account_banned', ban },
          });
        if (!note) throw new HttpError(400, `Banlı hesabın ödemesini yine de ${verb === 'onayla' ? 'onaylamak' : 'ödendi işaretlemek'} için nedenini yaz`);
        await c.query("INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1, 'agency_payout.forced', $2, $3, $4)", [
          x.u.id,
          p.requested_by,
          JSON.stringify({ payout: Number(p.id), agency: p.agency_id, action: b.action, amount: d4(p.amount), banned: ban, note, before: { status: p.status }, ...panelDetail(x.u) }),
          ip,
        ]);
        return { forced: true, banned: ban };
      };
      const closedDebt = () => closedDebtOf(c, p);
      // A Payoneer transfer on its way (or one Payoneer paid): its answer decides, not a hand (payoneer.mjs).
      if (b.action === 'pay' || b.action === 'reject' || b.action === 'cancel') await assertNoOpenPayoneer(c, 'agency', p.id);
      switch (b.action) {
        case 'approve': {
          await needPlatform(c, x.acc, 'agencies.payouts.approve', String(p.id));
          if (p.status !== 'pending') throw new HttpError(409, 'Talep onay beklemiyor');
          if (await playMoneyOn(c)) throw new HttpError(409, PLAY_PAYOUT);
          // Ödeme güvenliği (finance-guard.mjs): the breaker, a review the server asked for (approved only by a staffer
          // who looked, with a note), the earnings behind it checked again, and the platform's daily total.
          await assertPayoutsOpen(c);
          const reviewing = !!p.review && !p.released_at;
          if (reviewing && !(force && note))
            throw Object.assign(new HttpError(409, `Bu ödeme otomatik güvenlik incelemesinde: ${reviewText(p.review)}. İnceledinse nedenini yazıp yine de onayla; ödendi işaretini başka bir yetkili verir.`), {
              extra: { code: 'under_review', review: p.review },
            });
          await closedDebt();
          const forced = await banCheck('onayla');
          await assertAgencyPayoutVerified(c, p);
          await assertDailyCap(c, n(p.usd));
          if (reviewing) await c.query('UPDATE agency_payouts SET released_at = now(), released_by = $2, release_note = $3 WHERE id = $1', [p.id, x.u.id, note]);
          await payoutStep(c, p, 'ready', x.u.id, note, forced);
          await financeLog(c, { actor: x.u.id, action: 'agency_payout.approve', target: `agency_payout:${p.id}`, before: { status: p.status }, after: { status: 'ready' }, detail: { agency: p.agency_id, amount: d4(p.amount), usd: n(p.usd), reviewed: reviewing ? p.review : null, note, ...panelDetail(x.u) }, ip });
          break;
        }
        case 'pay': {
          await needPlatform(c, x.acc, 'agencies.payouts.pay', String(p.id));
          if (p.status !== 'ready') throw new HttpError(409, 'Önce onaylanmalı');
          if (await playMoneyOn(c)) throw new HttpError(409, PLAY_PAYOUT);
          // Two people: the rule now, or as it was when the payout was approved (switching it off after approving
          // doesn't let the approver pay it alone).
          const twoPerson = x.s.payout_policy.two_person || (p.approved_at !== null && (await settingsAt(c, p.approved_at)).values.payout_policy.two_person);
          if (twoPerson && p.approved_by === x.u.id) throw new HttpError(403, 'Onaylayan kişi ödendi olarak işaretleyemez (iki kişili onay)');
          await assertPayoutsOpen(c);
          await closedDebt();
          const forced = await banCheck('ödendi işaretle');
          await assertAgencyPayoutVerified(c, p);
          const paymentRef = text(b.paymentRef, 3, 100, 'Ödeme referansı');
          // At the payout rate in effect, which must be the one the panel showed (payUsdTry); else nothing changes.
          const rate = live().payoutUsdTry;
          if (b.payUsdTry !== undefined && b.payUsdTry !== null && !(typeof b.payUsdTry === 'number' && Math.round(b.payUsdTry * 100) === Math.round(rate * 100))) {
            throw Object.assign(new HttpError(409, 'Ödeme kuru değişti; yeni TL tutarını kontrol et'), { extra: { code: 'rate_changed', payUsdTry: rate, tl: payoutTl(n(p.usd), rate) } });
          }
          await settleAgencyPayout(c, p, { actor: x.u.id, panel: panelDetail(x.u), paymentRef, note, ip, forced, rate });
          break;
        }
        case 'reject':
        case 'cancel':
          await needPlatform(c, x.acc, 'agencies.payouts.approve', String(p.id));
          if (!['pending', 'ready'].includes(p.status)) throw new HttpError(409, 'Talep açık değil');
          await payoutStep(c, p, b.action === 'reject' ? 'rejected' : 'cancelled', x.u.id, reasonOf(b.note));
          await notice(c, p.agency_id, 'payout', b.action === 'reject' ? 'Ödeme talebin reddedildi' : 'Ödeme talebin iptal edildi', note);
          break;
        default:
          bad('İşlem: approve, pay, reject, cancel');
      }
      return { status: p.status };
    });
  },

  async 'GET /api/admin/agency/transfers'(req, url) {
    await center(db, req, 'agencies.transfers');
    const st = url.searchParams.get('status') ?? 'pending';
    // 'all' (the panel's Tümü, 5 Dec 2026): every request, newest first.
    const r = st === 'all' ? await db.query('SELECT * FROM agency_transfers ORDER BY id DESC LIMIT 200') : await db.query('SELECT * FROM agency_transfers WHERE status = $1 ORDER BY id DESC LIMIT 200', [st]);
    const names = await namesFor(db, r.rows);
    return { transfers: r.rows.map((t) => transferView(t, names)) };
  },

  /**
   * The moves the centre made itself, which are no transfer request (owners, 5 Dec 2026: "yayıncıların transferini
   * göremedim"): Yayıncı bağla / ajanstan çıkar (streamer.assign) and Yayıncıyı geri al (streamer.reclaim), newest 200.
   */
  async 'GET /api/admin/agency/moves'(req) {
    await center(db, req, 'agencies.transfers');
    const r = await db.query(
      `SELECT x.id, x.action, x.created_at, x.reason, x.before->>'agency' AS from_id, x.after->>'agency' AS to_id,
              s.name AS streamer_name, s.public_no, f.name AS from_name, f.code AS from_code, t.name AS to_name, t.code AS to_code, u.name AS by_name
         FROM agency_audit x
         LEFT JOIN users s ON s.id::text = x.target_id
         LEFT JOIN agencies f ON f.id::text = x.before->>'agency'
         LEFT JOIN agencies t ON t.id::text = x.after->>'agency'
         LEFT JOIN users u ON u.id = x.actor_id
        WHERE x.action IN ('streamer.assign', 'streamer.reclaim') AND x.result = 'ok'
        ORDER BY x.id DESC LIMIT 200`,
    );
    return {
      moves: r.rows.map((m) => ({
        id: Number(m.id),
        kind: m.action === 'streamer.reclaim' ? 'reclaim' : 'assign',
        at: m.created_at,
        streamerName: m.streamer_name ?? null,
        streamerNo: m.public_no ?? null,
        from: m.from_id ? { id: m.from_id, name: m.from_name ?? null, code: m.from_code ?? null } : null,
        to: m.to_id ? { id: m.to_id, name: m.to_name ?? null, code: m.to_code ?? null } : null,
        reason: m.reason,
        by: m.by_name ?? null,
      })),
    };
  },

  async 'POST /api/admin/agency/transfers/decide'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.transfers');
      const t = (await c.query('SELECT * FROM agency_transfers WHERE id = $1 FOR UPDATE', [b.transferId])).rows[0];
      if (!t) throw new HttpError(404, 'Talep bulunamadı');
      if (b.approve !== true) {
        await rejectTransfer(c, t, x.u.id, reasonOf(b.note));
        for (const id of [t.agency_id, t.from_agency_id, t.to_agency_id].filter(Boolean)) await notice(c, id, 'transfer', 'Transfer talebi reddedildi', b.note);
        return { transfer: transferView(t, await namesFor(c, [t])) };
      }
      const extra = {};
      if (b.mode !== undefined) {
        if (!['free', 'paid'].includes(b.mode)) bad('Geçersiz transfer türü');
        extra.mode = b.mode;
        if (b.mode === 'free') extra.fee = 0;
      }
      if (!t.needs.includes('center')) bad('Bu talep merkez onayı beklemiyor; yalnızca reddedilebilir');
      await approveTransfer(c, t, 'center', x.u.id, extra);
      await audit(c, x.u.id, 'transfer.center', 'transfer', t.id, { after: { status: t.status, ...extra }, reason: b.note ?? '' });
      return { transfer: transferView(t, await namesFor(c, [t])) };
    });
  },

  async 'GET /api/admin/agency/audit'(req, url) {
    await center(db, req, 'agencies.audit');
    const q = url.searchParams;
    const vals = [];
    const where = [];
    if (q.get('type')) where.push(`a.target_type = $${vals.push(q.get('type'))}`);
    if (q.get('target')) where.push(`a.target_id = $${vals.push(q.get('target'))}`);
    if (q.get('result')) where.push(`a.result = $${vals.push(q.get('result'))}`);
    const r = await db.query(`SELECT a.*, u.name AS actor_name FROM agency_audit a LEFT JOIN users u ON u.id = a.actor_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.id DESC LIMIT 300`, vals);
    return { rows: r.rows.map((a) => ({ id: Number(a.id), actor: a.actor_id ? { id: a.actor_id, name: a.actor_name } : null, action: a.action, targetType: a.target_type, targetId: a.target_id, before: a.before, after: a.after, result: a.result, reason: a.reason, at: a.created_at })) };
  },

  async 'GET /api/admin/agency/roles'(req) {
    await center(db, req, 'agencies.view');
    const r = await db.query('SELECT * FROM staff_roles ORDER BY scope, id');
    // agencyPerms: what an agency-scope role may hold, for editors outside the app (the finance panel).
    return { roles: r.rows.map((x) => ({ id: Number(x.id), name: x.name, scope: x.scope, permissions: x.permissions, protected: x.protected, archived: !!x.archived_at })), platformPerms: PLATFORM_PERMS, agencyPerms: AGENCY_PERMS };
  },

  async 'POST /api/admin/agency/roles'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.roles');
      const scope = b.scope;
      if (!['platform', 'agency'].includes(scope)) bad('Kapsam: platform veya agency');
      const cat = scope === 'platform' ? PLATFORM_PERMS : AGENCY_PERMS;
      if (!Array.isArray(b.permissions) || b.permissions.some((p) => !(p in cat))) bad('Bilinmeyen izin');
      const name = text(b.name, 2, 40, 'Rol adı');
      // A centre role gets from someone who is not an admin account only what they hold themselves (as staff/set
      // below, and agency.mjs staff/set in an agency): otherwise agencies.roles alone could make a role, or edit their
      // own, with every centre permission.
      const notHeld = (perms) => scope === 'platform' && !x.acc.admin && perms.some((p) => !x.acc.platform.has(p));
      if (b.id) {
        const old = (await c.query('SELECT * FROM staff_roles WHERE id = $1 FOR UPDATE', [b.id])).rows[0];
        if (!old) throw new HttpError(404, 'Rol bulunamadı');
        if (old.protected && !x.acc.admin) throw new HttpError(403, 'Korumalı rolü yalnızca yönetici hesabı değiştirebilir');
        if (old.scope !== scope) bad('Rolün kapsamı değiştirilemez');
        if (notHeld(b.permissions.filter((p) => !old.permissions.includes(p)))) throw new HttpError(403, 'Sahip olmadığın bir yetkiyi role ekleyemezsin');
        await c.query('UPDATE staff_roles SET name = $2, permissions = $3, archived_at = CASE WHEN $4 THEN now() ELSE NULL END, updated_by = $5, updated_at = now() WHERE id = $1', [b.id, name, [...new Set(b.permissions)], b.archive === true && !old.protected, x.u.id]);
        await audit(c, x.u.id, 'role.update', 'role', b.id, { before: { name: old.name, permissions: old.permissions }, after: { name, permissions: b.permissions, archived: b.archive === true } });
        return { id: Number(b.id) };
      }
      if (notHeld(b.permissions)) throw new HttpError(403, 'Sahip olmadığın bir yetkiyi role ekleyemezsin');
      const r = await c.query('INSERT INTO staff_roles (name, scope, permissions, updated_by) VALUES ($1,$2,$3,$4) RETURNING id', [name, scope, [...new Set(b.permissions)], x.u.id]).catch((e) => {
        if (e.code === '23505') throw new HttpError(409, 'Bu adla bir rol var');
        throw e;
      });
      await audit(c, x.u.id, 'role.create', 'role', r.rows[0].id, { after: { name, scope, permissions: b.permissions } });
      return { id: Number(r.rows[0].id) };
    });
  },

  async 'GET /api/admin/agency/staff'(req) {
    await center(db, req, 'agencies.roles');
    const r = await db.query(
      `SELECT s.*, u.name, r.name AS role_name, r.permissions FROM staff_assignments s JOIN users u ON u.id = s.user_id LEFT JOIN staff_roles r ON r.id = s.role_id
        WHERE s.agency_id IS NULL AND s.revoked_at IS NULL ORDER BY s.id`,
    );
    return { staff: r.rows.map((s) => ({ user: { id: s.user_id, name: s.name }, roleId: s.role_id === null ? null : Number(s.role_id), role: s.role_name, extra: s.extra, denied: s.denied, perms: [...new Set([...(s.permissions ?? []), ...s.extra])].filter((p) => !s.denied.includes(p)) })) };
  },

  async 'POST /api/admin/agency/staff/set'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.roles');
      const user = uuid(b.user, 'kullanıcı');
      const list = (v) => (v === undefined ? [] : Array.isArray(v) && v.every((p) => p in PLATFORM_PERMS) ? [...new Set(v)] : bad('Bilinmeyen izin'));
      const extra = list(b.extra);
      const denied = list(b.denied);
      let role = null;
      if (b.roleId !== undefined && b.roleId !== null) {
        role = (await c.query("SELECT permissions, protected FROM staff_roles WHERE id = $1 AND scope = 'platform' AND archived_at IS NULL", [b.roleId])).rows[0];
        if (!role) bad('Rol bulunamadı');
      }
      // Someone who is not an admin account changes no one's centre permissions to more than they hold themselves (as
      // agency.mjs staff/set in an agency), never their own, and never gives the protected role.
      if (!x.acc.admin) {
        if (user === x.u.id) throw new HttpError(403, 'Kendi merkez yetkilerini değiştiremezsin; bir yöneticiye başvur');
        if (role?.protected) throw new HttpError(403, 'Korumalı rolü yalnızca yönetici hesabı verebilir');
        const granted = [...new Set([...(role?.permissions ?? []), ...extra])].filter((p) => !denied.includes(p));
        if (granted.some((p) => !x.acc.platform.has(p))) throw new HttpError(403, 'Sahip olmadığın bir yetkiyi veremezsin');
      }
      const u = await c.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [user]);
      if (!u.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
      const before = await c.query('UPDATE staff_assignments SET revoked_at = now(), revoked_by = $2 WHERE user_id = $1 AND agency_id IS NULL AND revoked_at IS NULL RETURNING role_id, extra, denied', [user, x.u.id]);
      await c.query('INSERT INTO staff_assignments (user_id, agency_id, role_id, extra, denied, granted_by) VALUES ($1, NULL, $2, $3, $4, $5)', [user, b.roleId ?? null, extra, denied, x.u.id]);
      await audit(c, x.u.id, 'platform_staff.set', 'user', user, { before: before.rows[0] ?? null, after: { roleId: b.roleId ?? null, extra, denied } });
      return { user, roleId: b.roleId ?? null };
    });
  },

  async 'POST /api/admin/agency/staff/remove'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.roles');
      const r = await c.query('UPDATE staff_assignments SET revoked_at = now(), revoked_by = $2 WHERE user_id = $1 AND agency_id IS NULL AND revoked_at IS NULL RETURNING id', [uuid(b.user, 'kullanıcı'), x.u.id]);
      if (!r.rowCount) throw new HttpError(404, 'Personel bulunamadı');
      await audit(c, x.u.id, 'platform_staff.remove', 'user', b.user, {});
      return { removed: true };
    });
  },

  async 'POST /api/admin/agency/bd'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.manage');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'));
      const bd = b.bd ? uuid(b.bd, 'BD').toLowerCase() : null;
      // The BD earns platform money on the agency's commission: nobody names themselves (their own app accounts too),
      // nor someone for an agency of their own; the BD is a live account.
      if (bd) {
        if (ownAccounts(x.u).includes(bd))
          throw Object.assign(new HttpError(409, 'Bu BD hesabı senin; kendini BD atayamazsın. Başka bir yetkili atasın.'), { extra: { code: 'own_account' } });
        await notOwnAgency(c, x.u, a.id);
        if (!(await c.query('SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL', [bd])).rowCount) throw new HttpError(404, 'BD olarak atanacak hesap bulunamadı');
      }
      const before = await c.query('UPDATE bd_assignments SET ended_at = now() WHERE agency_id = $1 AND ended_at IS NULL RETURNING bd_id', [a.id]);
      if (bd) await c.query('INSERT INTO bd_assignments (bd_id, agency_id, assigned_by) VALUES ($1,$2,$3)', [bd, a.id, x.u.id]);
      await audit(c, x.u.id, 'bd.assign', 'agency', a.id, { before: { bd: before.rows[0]?.bd_id ?? null }, after: { bd, ...panelDetail(x.u) } });
      return { bd };
    });
  },

  async 'POST /api/admin/agency/ops-score'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.performance');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'), true);
      if (!Number.isSafeInteger(b.score) || b.score < 0 || b.score > 100) bad('Puan 0–100');
      const reason = reasonOf(b.reason);
      await c.query('UPDATE agencies SET ops_score = $2 WHERE id = $1', [a.id, b.score]);
      await audit(c, x.u.id, 'agency.ops_score', 'agency', a.id, { before: { ops: a.ops_score }, after: { ops: b.score }, reason });
      return { score: b.score };
    });
  },

  async 'POST /api/admin/agency/violation'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.performance');
      const a = await agencyRow(c, uuid(b.agencyId, 'ajans'));
      if (!Number.isSafeInteger(b.points) || b.points < 1 || b.points > 100) bad('Puan 1–100');
      const note = text(b.note, 3, 300, 'Açıklama');
      const r = await c.query('INSERT INTO agency_violations (agency_id, points, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [a.id, b.points, note, x.u.id]);
      await notice(c, a.id, 'violation', 'İhlal kaydı', note);
      await audit(c, x.u.id, 'agency.violation', 'agency', a.id, { after: { points: b.points }, reason: note });
      return { id: Number(r.rows[0].id) };
    });
  },

  async 'GET /api/admin/agency/appeals'(req, url) {
    await center(db, req, 'agencies.appeals');
    const r = await db.query('SELECT p.*, a.name AS agency_name, u.name AS by_name FROM agency_appeals p JOIN agencies a ON a.id = p.agency_id JOIN users u ON u.id = p.created_by WHERE p.status = $1 ORDER BY p.id DESC LIMIT 200', [url.searchParams.get('status') ?? 'open']);
    return { appeals: r.rows.map((p) => ({ id: Number(p.id), agency: { id: p.agency_id, name: p.agency_name }, subject: p.subject, body: p.body, status: p.status, by: p.by_name, createdAt: p.created_at, decisionNote: p.decision_note })) };
  },

  async 'POST /api/admin/agency/appeals/decide'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await center(c, req, 'agencies.appeals');
      const note = reasonOf(b.note);
      const r = await c.query("UPDATE agency_appeals SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1 AND status = 'open' RETURNING agency_id", [b.id, b.accept === true ? 'accepted' : 'rejected', x.u.id, note]);
      if (!r.rowCount) throw new HttpError(404, 'Açık itiraz bulunamadı');
      await notice(c, r.rows[0].agency_id, 'appeal', b.accept === true ? 'İtirazın kabul edildi' : 'İtirazın reddedildi', note);
      await audit(c, x.u.id, 'appeal.decide', 'appeal', b.id, { after: { accept: b.accept === true }, reason: note });
      return { status: b.accept === true ? 'accepted' : 'rejected' };
    });
  },

  /** How a base would be split now: for an agency's current chain, or for hypothetical rates. Nothing is written. */
  /**
   * What a week's diamonds give (Ajans seviyeleri): `base` diamonds, `active` streamers (default enough), `isNew`.
   * The old fields stay (one direct share, the pool the level's rate).
   */
  async 'POST /api/admin/agency/simulate'(req) {
    const b = await readJson(req);
    const x = await center(db, req, 'agencies.view');
    if (!Number.isSafeInteger(b.base) || b.base <= 0 || b.base > 1e12) bad('Matrah pozitif tam sayı (elmas)');
    const lv = x.s.weekly_levels;
    const active = Number.isSafeInteger(b.active) && b.active >= 0 ? b.active : lv.min_active;
    const { level, reason } = levelFor({ base: b.base, active, isNew: b.isNew === true }, lv);
    const pool = d4(b.base * level.rate);
    return {
      base: b.base,
      active,
      level: { key: level.key, name: level.name, rate: level.rate },
      reason,
      poolCap: lv.levels.at(-1).rate,
      totalRate: level.rate,
      pool,
      shares: [{ agency: 'Ajans', kind: 'direct', rate: level.rate, amount: pool }],
      platformKeeps: d4(b.base - pool),
      usd: { base: usdOf(b.base), pool: usdOf(pool) },
    };
  },

  /**
   * Report (§12): filters from, to, top, sub, streamer; BD sees their agencies only. Everything by gift date
   * (occurred_at): the commission is each income's shares plus its week's level top-up (totals.level; the top-up of a
   * week still open is not known yet: totals.levelPendingBase is those diamonds), less the commissions the centre
   * reversed (totals.reversal, negative); totals.bd the BD's rows plus their share of the top-ups (totals.bdLevel).
   * platformKeeps is null: the streamers keep the whole matrah and the commission and the BD's share are paid on top,
   * so what the platform keeps is the coins' revenue less platformPays (matrah + commission + BD), not known here.
   */
  async 'GET /api/admin/agency/report'(req, url) {
    const x = await center(db, req);
    const all = x.acc.admin || x.acc.platform.has('agencies.view');
    if (!all && !x.acc.platform.has('bd.reports')) await needPlatform(db, x.acc, 'agencies.view');
    const q = url.searchParams;
    const from = dateParam(q.get('from'), new Date(Date.now() - 30 * 86400e3));
    const to = dateParam(q.get('to'), new Date(Date.now() + 60e3));
    const vals = [from, to];
    // A commission reversed and computed again for another agency (POST reclaim) counts once, as its new row.
    const where = ['k.occurred_at >= $1', 'k.occurred_at < $2', 'k.reclaimed_at IS NULL'];
    if (q.get('top')) where.push(`k.top_agency_id = $${vals.push(uuid(q.get('top')))}`);
    if (q.get('agency')) where.push(`k.agency_id = $${vals.push(uuid(q.get('agency')))}`);
    if (q.get('sub')) where.push(`k.agency_id = $${vals.push(uuid(q.get('sub')))}`);
    if (q.get('streamer')) where.push(`k.streamer_id = $${vals.push(uuid(q.get('streamer')))}`);
    if (!all) where.push(`k.agency_id = ANY($${vals.push([...x.acc.bd])}::uuid[])`);
    const W = where.join(' AND ');
    const tot = (
      await db.query(
        `SELECT coalesce(sum(k.base_diamonds), 0) AS base, coalesce(sum(k.agency_amount), 0) AS direct, coalesce(sum(k.parent_amount), 0) AS difference,
                coalesce(sum(k.transition_amount), 0) AS transition, count(*)::int AS events, count(DISTINCT k.streamer_id)::int AS streamers,
                coalesce(sum(x.topup) FILTER (WHERE NOT x.rev), 0) AS level,
                coalesce(sum(k.agency_amount + k.parent_amount + k.transition_amount) FILTER (WHERE x.rev), 0) AS reversed,
                coalesce(sum(k.base_diamonds) FILTER (WHERE NOT x.rev AND k.level_week IS NOT NULL AND x.topup IS NULL), 0) AS level_pending,
                coalesce(sum(bd.own + bd.topup), 0) AS bd, coalesce(sum(bd.topup), 0) AS bd_level
           FROM agency_commissions k ${LEVEL_OF} ${BD_OF} WHERE ${W}`,
        vals,
      )
    ).rows[0];
    // Every agency on its own figures (owners, 10 Dec 2026): nothing is summed under the one that referred it.
    const byAgency = await db.query(
      `SELECT k.agency_id AS id, a.name, coalesce(sum(k.base_diamonds), 0) AS base, coalesce(sum(${COMMISSION_OF}), 0) AS commission,
              count(DISTINCT k.streamer_id)::int AS streamers
         FROM agency_commissions k JOIN agencies a ON a.id = k.agency_id ${LEVEL_OF} WHERE ${W} GROUP BY 1, 2 ORDER BY base DESC LIMIT 200`,
      vals,
    );
    const topStreamers = await db.query(
      `SELECT k.streamer_id AS id, u.name, coalesce(sum(k.base_diamonds), 0) AS base, coalesce(sum(${COMMISSION_OF}), 0) AS commission
         FROM agency_commissions k JOIN users u ON u.id = k.streamer_id ${LEVEL_OF} WHERE ${W} GROUP BY 1, 2 ORDER BY base DESC LIMIT 20`,
      vals,
    );
    const misc = (
      await db.query(
        `SELECT (SELECT count(*) FROM agency_streamers WHERE joined_at >= $1 AND joined_at < $2 AND ${notCrew('streamer_id')})::int AS new_streamers,
                (SELECT count(*) FROM agency_transfers WHERE status = 'completed' AND decided_at >= $1 AND decided_at < $2 AND ${notCrew('streamer_id')})::int AS transfers,
                (SELECT count(*) FROM agencies a WHERE approved_at >= $1 AND approved_at < $2 AND NOT ${crewAgencySql('a')})::int AS new_agencies,
                (SELECT coalesce(sum(amount), 0) FROM agency_payouts WHERE status = 'paid' AND bank_id IS NULL AND paid_at >= $1 AND paid_at < $2) AS paid,
                (SELECT coalesce(sum(amount), 0) FROM agency_payouts WHERE status = 'paid' AND bank_id IS NOT NULL AND paid_at >= $1 AND paid_at < $2) AS bank_paid,
                (SELECT coalesce(sum(amount), 0) FROM agency_payouts WHERE status IN ('pending', 'ready')) AS open_payouts`,
        [from, to],
      )
    ).rows[0];
    const commission = d4(n(tot.direct) + n(tot.difference) + n(tot.transition) + n(tot.level) - n(tot.reversed));
    const bd = d4(tot.bd);
    const pays = d4(n(tot.base) + commission + bd);
    return {
      from,
      to,
      totals: {
        base: n(tot.base),
        commission,
        level: d4(tot.level),
        // The commission's parts add up: direct + difference + transition + level + reversal.
        reversal: d4(-n(tot.reversed)),
        levelPendingBase: n(tot.level_pending),
        direct: d4(tot.direct),
        difference: d4(tot.difference),
        transition: d4(tot.transition),
        bd,
        bdLevel: d4(tot.bd_level),
        events: tot.events,
        streamers: tot.streamers,
        // Not knowable here (see above); an older panel shows a dash for it.
        platformKeeps: null,
        platformPays: pays,
        usd: { base: usdOf(tot.base), commission: usdOf(commission), bd: usdOf(bd), platformPays: usdOf(pays) },
      },
      ...(all ? { activity: { newStreamers: misc.new_streamers, transfers: misc.transfers, newAgencies: misc.new_agencies, paid: d4(misc.paid), bankPaid: d4(misc.bank_paid), openPayouts: d4(misc.open_payouts) } } : {}),
      byAgency: byAgency.rows.map((r) => ({ id: r.id, name: r.name, base: n(r.base), commission: d4(r.commission), streamers: r.streamers })),
      topStreamers: topStreamers.rows.map((r) => ({ id: r.id, name: r.name, base: n(r.base), commission: d4(r.commission) })),
    };
  },

  /** A BD's own view: the agencies they are responsible for and their separate BD commission. */
  async 'GET /api/admin/agency/bd-report'(req, url) {
    const x = await center(db, req);
    const other = url.searchParams.get('bd');
    if (other && other !== x.u.id) await needPlatform(db, x.acc, 'agencies.view');
    else if (!x.acc.admin && !x.acc.platform.has('bd.reports') && !x.acc.platform.has('bd.assigned')) await needPlatform(db, x.acc, 'bd.reports');
    const bd = other ? uuid(other, 'BD') : x.u.id;
    const ag = await db.query(
      `SELECT a.id, a.name, a.level, a.status, b.assigned_at,
         (SELECT coalesce(sum(k.base_diamonds), 0) FROM agency_commissions k WHERE k.reclaimed_at IS NULL AND k.agency_id = a.id AND k.occurred_at > now() - interval '30 days') AS org30,
         (SELECT coalesce(sum(k.base_diamonds), 0) FROM agency_commissions k WHERE k.reclaimed_at IS NULL AND k.agency_id = a.id AND k.occurred_at > now() - interval '60 days' AND k.occurred_at <= now() - interval '30 days') AS org_prev30
       FROM bd_assignments b JOIN agencies a ON a.id = b.agency_id WHERE b.bd_id = $1 AND b.ended_at IS NULL ORDER BY a.name`,
      [bd],
    );
    const led = await db.query('SELECT period, coalesce(sum(amount), 0) AS amount, count(*)::int AS rows FROM bd_ledger WHERE bd_id = $1 GROUP BY period ORDER BY period DESC LIMIT 24', [bd]);
    return {
      bd,
      policy: x.s.bd_policy,
      agencies: ag.rows.map((a) => ({ id: a.id, name: a.name, level: a.level, status: a.status, since: a.assigned_at, org30: n(a.org30), growth: n(a.org_prev30) > 0 ? Math.round(((n(a.org30) - n(a.org_prev30)) / n(a.org_prev30)) * 100) : null })),
      ledger: led.rows.map((r) => ({ period: r.period, amount: d4(r.amount), usd: usdOf(r.amount), rows: r.rows })),
    };
  },

  async 'POST /api/admin/agency/jobs/run'(req) {
    const x = await center(db, req, 'agencies.settings');
    // Staff asked for everything now: the whole 35 days of gift income too, not only the last hours.
    const r = await runJobs(new Date(), { fullBackfill: true });
    await audit(db, x.u.id, 'jobs.run', 'platform', '', { after: r });
    return r;
  },
};

