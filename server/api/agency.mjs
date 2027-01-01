// Agency panels and the streamer side of the agency network. The centre's routes are in agency-admin.mjs;
// the engine in agency-lib.mjs, agency-perf.mjs and agency-ops.mjs; the rules in docs/AJANS_HIYERARSI.md.
// Every check is here on the server: the app only shows what these return.
//
// Streamer:
//   GET  /api/agency/me                                   → { membership, requests, transfer, agencies, platform, streamer }
//   GET  /api/agency/lookup?code=                         → { agency }
//   POST /api/agency/join { code, method?, note? }        → { membership } (link) | { request } (code typed by hand, application)
//   POST /api/agency/requests/respond { requestId, accept } (an invite to me)
//   POST /api/agency/requests/cancel  { requestId }        (my join request)
//   POST /api/agency/transfer { toCode?, reason, ref }    → { transfer }  (move to another agency; from the centre
//        when held; leaving only if streamer_policy.can_leave)
// Agency panel (id = agency; who may see what: permsOn in agency-lib.mjs):
//   GET  /api/agency/overview?id=      GET /api/agency/streamers?id=&scope=direct|sub
//   GET  /api/agency/subagencies?id=   GET /api/agency/commissions?id=&from&to&streamer&sub&kind&format=csv
//   GET  /api/agency/performance?id=   GET /api/agency/report?id=&from&to&group=day|week|month
//   GET  /api/agency/requests?id=      POST /api/agency/invite { id, user | username, note? }
//   GET  /api/agency/invite/search?id=&q=  → { users }  (whom to invite, by name or username)
//   POST /api/agency/requests/decide { id, requestId, approve, note? }
//   POST /api/agency/sub/create { parentId, name, owner?, …, submit? }   POST /api/agency/sub/submit { id }
//   POST /api/agency/sub/decide { id, approve, note? }    POST /api/agency/apply { name, parentCode?, owner?, … }
//   GET  /api/agency/staff?id=   POST /api/agency/staff/set { id, user, roleId?, extra?, denied? }
//   POST /api/agency/staff/remove { id, user }            GET /api/agency/roles
//   GET  /api/agency/payouts?id=   POST /api/agency/payouts/request { id, currency, method?, details?: { holder, account }, ref }
//   POST /api/agency/payouts/cancel { id, payoutId }
//   GET  /api/agency/transfers?id=   POST /api/agency/transfers/approve { id, transferId, approve, mode?, note? }
//   POST /api/agency/appeal { id, subject, body }
//   GET  /api/agency/notices?id=
import { agencyMessagePerformance, periodOf } from './auto-chat.mjs';
import { HttpError, PLAN_PER_CALL, REF, UUID, afterCommit, assertClean, auth, blockedBetween, clientIp, db, env, liveBan, move, readJson, text, tx } from './core.mjs';
import { crewCash, crewSql, crewWall, isCrew } from './crew-rule.mjs';
import { diamondValueTl, sellMinDiamonds, sellMinText } from './catalog.mjs';
import { checkStateSql, earnView, verifyOf } from './earning-rule.mjs';
import { live } from './live-settings.mjs';
import {
  AGENCY_PERMS,
  PLATFORM_PERMS,
  STATUS_LABEL,
  accessOf,
  agencyByCode,
  agencyRow,
  audit,
  balances,
  d4,
  e4,
  fmt4,
  needAgency,
  assertCodeTries,
  codeMiss,
  freeJoinCode,
  notice,
  permsOn,
  rateView,
  rateViews,
  refusal,
  rowStatus,
  settingsAt,
  tierName,
  usdOf,
  viewerOf,
} from './agency-lib.mjs';
import { levelName, levelView, memberCommission } from './agency-levels.mjs';
import {
  HELD_MSG,
  LEAVE_MSG,
  approveTransfer,
  assertEligible,
  checkCanFoundSub,
  feeRule,
  firstAgencyOfPerson,
  linkStreamer,
  namesFor,
  openTransfer,
  payoutStep,
  rejectTransfer,
  setStatus,
  streamerState,
  submitAgency,
  transferView,
} from './agency-ops.mjs';
import { PLAY_MONEY, everHadPlayMoney } from './wallet.mjs';
import { myAssistant, resolveJoinCode } from './agency-assistants.mjs';

/** A code lookup that counts a wrong code against the person (agency-lib codeMiss), and stops one who tried too many. */
async function triedCode(uid, find) {
  assertCodeTries(uid);
  try {
    return await find();
  } catch (e) {
    if (e instanceof HttpError && e.code === 404) codeMiss(uid);
    throw e;
  }
}
import { assertCashOut, assertOwnerId } from './streamer-rule.mjs';
import { agencyReviewOf, assertPayoutsOpen, limitsOf, notifyAdmins, reviewText } from './finance-guard.mjs';
import { financeLog } from './finance-log.mjs';
import { womanSql } from './woman-rule.mjs';
import { idName } from './verify.mjs';
import { holderMatches } from './verify-rules.mjs';
import { payoutDetails } from './withdraw.mjs';
import { diamondsArrivedNotice } from './system-notices.mjs';

/**
 * Ödeme bilgisi (owners, 21 Dec 2026: "yayıncılardaki gibi IBAN ve hesap sahibi"): where staff send a payout, as a
 * diamond withdrawal takes it (withdraw.mjs payoutDetails: iban or other, the holder, plain Latin, an IBAN without
 * spaces), or null when the request carries none (an older app; the panel then says Ödeme bilgisi yok).
 */
export function payToOf(b) {
  if (b.method === undefined && b.details === undefined) return null;
  return payoutDetails(b.method, b.details);
}
/** A payout's details as the app and the panel read them; null when there are none. */
export const payToView = (r) => (r.pay_method ? { method: r.pay_method, holder: r.pay_holder, account: r.pay_account } : null);

/**
 * Commission is never paid out on a server that holds or held play money (test top-ups, test or sandbox
 * purchases): the same rule as diamond withdrawals (withdraw.mjs). Coins are fungible, so no commission there is
 * provably earned with real money. Requests, approvals and payments are refused; only reject or cancel remain.
 */
export const PLAY_PAYOUT = 'Test jetonundan gelen kazanç ödenemez';
export const playMoneyOn = async (c) => PLAY_MONEY || (await everHadPlayMoney(c));

// --- Small helpers -----------------------------------------------------------------------------------------
const bad = (m) => {
  throw new HttpError(400, m);
};
const uuid = (v, what = 'kimlik') => (typeof v === 'string' && UUID.test(v) ? v : bad(`Geçersiz ${what}`));
const ref = (v) => (typeof v === 'string' && REF.test(v) ? v : bad('Geçersiz istek kimliği'));
const opt = (v, max, field) => (v === undefined || v === null ? '' : text(v, 0, max, field));
const tlText = (v) => `${Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
/**
 * What a transfer of the agency's earnings takes (payouts/bank, payouts/self): the rows a payout request claims
 * (closed periods, fines, a closed agency's negatives), locked. Refused while a fine is bigger than them, or while a
 * take-back not yet netted waits (diamonds once moved can't be taken back). `exact`: their sum in 1/10000 diamonds.
 */
async function claimWhole(c, a, closed) {
  // The same rows a payout request claims (payouts/request).
  const rows = await c.query(
    `SELECT l.id, l.amount, l.penalty_id, ap.period AS closed_period FROM agency_ledger l LEFT JOIN agency_periods ap ON ap.period = l.period
      WHERE l.agency_id = $1 AND l.payout_id IS NULL AND (ap.period IS NOT NULL OR l.penalty_id IS NOT NULL OR ($2 AND l.amount < 0)) FOR UPDATE OF l`,
    [a.id, closed],
  );
  const exact = rows.rows.reduce((s, l) => s + e4(l.amount), 0);
  if (exact < 0 && rows.rows.some((l) => l.penalty_id !== null))
    throw Object.assign(new HttpError(409, `Ajansının ceza borcu var: ${Math.abs(exact / 1e4).toLocaleString('tr-TR')} elmas. Kazancın bu borcu kapatınca yeniden aktarabilirsin.`), {
      extra: { code: 'penalty_debt', debt: Math.abs(d4(exact / 1e4)) },
    });
  // A take-back not yet netted (owners, 6 Dec 2026, after the diamond review): a reversal of a refunded gift lands
  // in the open period, so the claim above doesn't net it until the period closes. Diamonds at a bank can't be
  // taken back, so nothing goes while one is waiting; once its period closes, the next transfer nets it. (A closed
  // agency's claim already nets every negative row.) The agency row is held FOR UPDATE, and a reversal takes it
  // FOR KEY SHARE first, so none slips in between this check and the transfer.
  if (!closed) {
    const owed = e4((await c.query('SELECT coalesce(sum(amount), 0) AS d FROM agency_ledger WHERE agency_id = $1 AND payout_id IS NULL AND amount < 0 AND NOT (id = ANY($2::bigint[]))', [a.id, rows.rows.map((l) => l.id)])).rows[0].d);
    if (owed < 0)
      throw Object.assign(
        new HttpError(409, `Ajansının geri alınan ${Math.abs(owed / 1e4).toLocaleString('tr-TR')} elmaslık kaydı var; dönem kapanınca kazancından düşülür. O zaman yeniden aktarabilirsin.`),
        { extra: { code: 'reversal_debt', debt: Math.abs(d4(owed / 1e4)) } },
      );
  }
  return { rows, exact };
}

/**
 * A fraction of a diamond can't move as diamonds: it leaves payout `payoutId` and stays payable, in the newest closed
 * period of the rows claimed (a closed agency with only open-period rows: the newest closed period). Returns it (1/10000).
 */
async function keepFraction(c, a, rows, exact, whole, payoutId, note) {
  const rest = exact - whole * 1e4;
  if (rest > 0) {
    const period = rows.rows.map((l) => l.closed_period).filter(Boolean).sort().at(-1) ?? (await c.query('SELECT max(period) AS p FROM agency_periods')).rows[0].p;
    await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, period, note, payout_id) VALUES ($1, 'adjustment', $2, $3, $4, $5)", [a.id, fmt4(-rest), period, note, payoutId]);
    await c.query("INSERT INTO agency_ledger (agency_id, kind, amount, period, note) VALUES ($1, 'adjustment', $2, $3, $4)", [a.id, fmt4(rest), period, note]);
  }
  return rest;
}

/** A payout sent to a Jeton Noktası (payouts/bank), as the app shows it. */
const bankPayoutView = (p, bank) => ({
  id: Number(p.id),
  amount: d4(p.amount),
  usd: Number(p.usd),
  status: p.status,
  valueTl: p.pay_tl === null ? null : Number(p.pay_tl),
  bank: p.bank_id ? { id: p.bank_id, name: bank?.id === p.bank_id ? bank.name : null } : null,
});
/**
 * A note or reason the other side reads (a streamer, another agency): no phone numbers, IBANs, e-mails, links
 * or social media accounts (contact-filter.mjs). The refusal is counted for `x.u` at `place`.
 */
const said = (s, x, place, field = 'note') => assertClean(s, x.u, place, field);
const dateParam = (v, dflt) => {
  if (!v) return dflt;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? bad('Geçersiz tarih') : d;
};
const n = (v) => Number(v ?? 0);
const TRANSFER_CLOSED = "Transfer şimdilik kapalı. Bir ajansa geçmek için Destek'e yaz; yönetim seni taşır.";

async function ctx(c, req) {
  const u = await auth(req, { q: c });
  const acc = await accessOf(c, u);
  const { values: s } = await settingsAt(c);
  return { u, acc, s };
}

/** The agency `id`, if the caller may see it (perm = a specific permission, else any relation). */
async function agencyFor(c, x, id, perm = null) {
  const a = await agencyRow(c, uuid(id, 'ajans'));
  if (perm) await needAgency(c, x.acc, perm, a);
  else if (!viewerOf(x.acc, a)) {
    throw await refusal(c, x.u.id, 'agency.view', 'agency', a.id, 'Bu ajans için yetkin yok');
  }
  return a;
}

/** Refuses (403) unless the centre is acting (agencies.manage): adding and approving agencies is the centre's. */
async function byCentre(c, x, a) {
  if (x.acc.admin || x.acc.platform.has('agencies.manage')) return;
  throw await refusal(c, x.u.id, 'agencies.manage', 'agency', a.id, 'Alt ajansları yalnız yönetim ekler ve onaylar');
}

/** Acting in an agency (never through the parent's view rights): own permissions only. */
async function actIn(c, x, a, perm) {
  if (x.acc.agency.get(a.id)?.has(perm)) return;
  throw await refusal(c, x.u.id, perm, 'agency', a.id, 'Bu işlem için bu ajansta yetkin yok');
}

/**
 * The agency of a payout action (`a`: its row, or its id from the request). A closed agency is nobody's to act in
 * any more (accessOf leaves it out), but what it earned is still its owner's: its owner alone sees its payouts and
 * asks for (or cancels) the last ones; its former team may still look (`check`, as before). Any other: `check`.
 */
async function payoutAgency(c, x, a, check, { look = false } = {}) {
  const row = typeof a === 'object' && a !== null ? a : await agencyRow(c, uuid(a, 'ajans'));
  if (row.status === 'closed') {
    if (row.owner_id === x.u.id) return row;
    if (!look) throw await refusal(c, x.u.id, 'payouts.request', 'agency', row.id, 'Kapatılan ajansın kalan kazancını yalnız ajansın sahibi isteyebilir');
  }
  await check(row);
  return row;
}

/** The closed agencies `userId` owns that still owe them something (or have a payout open), with their balances. */
async function closedOwned(userId) {
  const r = await db.query(
    `SELECT a.id, a.name, a.code, a.closed_at, EXISTS (SELECT 1 FROM agency_payouts p WHERE p.agency_id = a.id AND p.status IN ('pending', 'ready')) AS open
       FROM agencies a WHERE a.owner_id = $1 AND a.status = 'closed' ORDER BY a.closed_at DESC NULLS LAST LIMIT 5`,
    [userId],
  );
  const out = [];
  for (const a of r.rows) {
    const b = await balances(db, a.id);
    if (b.available !== 0 || b.calculating !== 0 || a.open) out.push({ id: a.id, name: a.name, code: a.code, status: 'closed', closedAt: a.closed_at, available: b.available, calculating: b.calculating, openPayout: a.open });
  }
  return out;
}

const card = (a, s) => ({
  id: a.id,
  code: a.code,
  name: a.name,
  level: a.level,
  status: a.status,
  parentId: a.parent_id,
  // The last closed week's level (agency-levels.mjs); its name only for a level the app shows (Bronz and up).
  tier: a.level_key ?? null,
  tierName: levelName(s, a.level_key),
  country: a.country,
  region: a.region,
  createdAt: a.created_at,
  approvedAt: a.approved_at,
});

/** The latest real performance evaluation of an agency, with the next tier and what it still needs. */
async function perfOf(c, a, s) {
  const r = await c.query(
    `SELECT sc.*, r.as_of, r.effective_from FROM agency_perf_scores sc JOIN agency_perf_runs r ON r.id = sc.run_id
      WHERE sc.agency_id = $1 AND r.dry_run = false ORDER BY sc.run_id DESC LIMIT 1`,
    [a.id],
  );
  if (!r.rowCount) return null;
  const x = r.rows[0];
  const out = {
    runId: Number(x.run_id),
    asOf: x.as_of,
    score: n(x.score),
    rank: x.rank,
    parentScore: x.parent_score === null ? null : n(x.parent_score),
    overtakes: x.overtakes,
    change: x.change,
    streak: x.streak,
    flags: x.flags,
    metrics: x.metrics,
    normalized: x.normalized,
    qualifiedTier: x.qualified_tier,
    next: null,
  };
  return out;
}

/** The start of this day, week or month on Turkey's calendar (the periods the panel's totals use). */
const since = (p) => `date_trunc('${p}', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'`;
const STREAMER_ROW = `SELECT ${checkStateSql('u')} AS check_state, m.streamer_id, m.agency_id, m.joined_at, m.method, m.contract, u.name, u.username, u.avatar_url, u.public_no::text AS public_no, u.deleted_at IS NOT NULL AS deleted, u.phone IS NOT NULL AS verified,
    (SELECT coalesce(sum(e.diamonds), 0) FROM income_events e WHERE e.streamer_id = m.streamer_id AND e.occurred_at >= greatest(m.joined_at, now() - interval '30 days')) AS d30,
    (SELECT coalesce(sum(e.diamonds), 0) FROM income_events e WHERE e.streamer_id = m.streamer_id AND e.occurred_at >= greatest(m.joined_at, ${since('week')})) AS d_week,
    (SELECT coalesce(sum(e.diamonds), 0) FROM income_events e WHERE e.streamer_id = m.streamer_id AND e.occurred_at >= greatest(m.joined_at, ${since('month')})) AS d_month,
    (SELECT coalesce(sum(l.seconds), 0) FROM presence_log l WHERE l.user_id = m.streamer_id AND l.left_at > now() - interval '30 days') AS online30,
    EXISTS (SELECT 1 FROM income_events e WHERE e.streamer_id = m.streamer_id AND e.diamonds > 0 AND e.occurred_at > now() - make_interval(days => $2::int))
      OR EXISTS (SELECT 1 FROM presence_log l WHERE l.user_id = m.streamer_id AND l.left_at > now() - make_interval(days => $2::int)) AS active
  FROM agency_streamers m JOIN users u ON u.id = m.streamer_id`;
const streamerView = (r) => ({
  id: r.streamer_id,
  name: r.name,
  username: r.username,
  // The 8-digit ID the app shows (Özet's search by ID, owners 26 Nov 2026).
  no: r.public_no ?? null,
  // A deleted account: her earnings stay in the lists, she can't be put on the team (Ekip, owners 29 Dec 2026).
  deleted: r.deleted,
  avatarUrl: r.avatar_url,
  agencyId: r.agency_id,
  joinedAt: r.joined_at,
  method: r.method,
  contract: r.contract,
  verified: r.verified,
  diamonds30: n(r.d30),
  usd30: usdOf(r.d30),
  // This week's and this month's earnings (Turkey's calendar, since they joined this agency).
  week: n(r.d_week),
  month: n(r.d_month),
  onlineHours30: Math.round(n(r.online30) / 360) / 10,
  active: r.active,
  // Cinsiyet doğrulaması missing (earning-rule.mjs): { state, blocked, day }, null when there is nothing to do.
  verify: earnView(r.check_state),
});

// --- Routes ------------------------------------------------------------------------------------------------
/**
 * Referans ajans (owners, 22 Nov and 10 Dec 2026): an agency sees the names and states of the agencies it brought, to
 * check they are recorded for it, and nothing inside them: no code, level, streamers, counts, earnings or scores.
 */
export const SUBS_HIDDEN = 'Referans ajansların yayıncıları ve rakamları gösterilmez.';

/**
 * "Yayıncı davet et" (owners, 22 Nov 2026): no agency sends invites any more; a streamer joins with the agency's
 * code or its invite link (an assistant's own code too). Every app's invite and its search are refused; migration
 * 113 cancelled the invites still waiting. AGENCY_INVITES=1 (.env) opens them again.
 */
export const INVITES_OPEN = env.AGENCY_INVITES === '1';
export const INVITES_CLOSED = 'Ajanslar yayıncıya davet gönderemez. Yayıncı, ajans koduyla ya da ajansın davet bağlantısıyla katılır.';

export const agencyRoutes = {
  // --- Streamer side ---
  async 'GET /api/agency/me'(req, url) {
    const x = await ctx(db, req);
    const m = await db.query(
      `SELECT m.*, a.name, a.code, a.level, a.parent_id, a.status AS agency_status, a.approved_at, a.created_at AS agency_created_at, p.name AS parent_name FROM agency_streamers m JOIN agencies a ON a.id = m.agency_id
         LEFT JOIN agencies p ON p.id = a.parent_id WHERE m.streamer_id = $1 AND m.ended_at IS NULL`,
      [x.u.id],
    );
    const reqs = await db.query(
      "SELECT r.*, a.name AS agency_name, a.code FROM agency_requests r JOIN agencies a ON a.id = r.agency_id WHERE r.user_id = $1 AND r.status = 'pending' ORDER BY r.id DESC",
      [x.u.id],
    );
    const tr = await db.query("SELECT * FROM agency_transfers WHERE streamer_id = $1 AND status = 'pending'", [x.u.id]);
    const ids = [...x.acc.agency.keys()];
    const ag = ids.length ? await db.query('SELECT * FROM agencies WHERE id = ANY($1::uuid[]) ORDER BY level, name', [ids]) : { rows: [] };
    const names = await namesFor(db, tr.rows);
    const st = await streamerState(db, x.u.id, x.s);
    const p = x.s.streamer_policy;
    const mr = m.rows[0];
    // My agency's commission this week, only for ?commission=1 (Yayıncı Merkezi; the Ben tab and older apps read
    // this route often and don't use it). Kept per agency for a minute (memberCommission); none while not approved.
    const wantRate = url?.searchParams.get('commission') === '1';
    const commission =
      wantRate && mr && (mr.agency_status === 'approved' || mr.agency_status === 'suspended')
        ? await memberCommission(db, { id: mr.agency_id, approved_at: mr.approved_at, created_at: mr.agency_created_at }, x.s)
        : null;
    return {
      // The streamer rules as they apply to me, so the app shows what is possible (the server checks again).
      // deviceTaken: another account on this phone is its streamer (owners, 26 Nov 2026): the app shows no "Yayıncı ol".
      streamer: { eligible: st.eligible, gender: st.gender, held: st.held, pickUntil: st.pickUntil, pickDays: p.pick_days, canLeave: p.can_leave, womenOnly: p.women_only, womanVerifyNeeded: !!st.womanNeeded, deviceTaken: !!st.taken, transferEnabled: !!x.s.transfer_policy.enabled, leaveEnabled: !!x.s.leave_policy.enabled, leaveDecisionDays: x.s.leave_policy.decision_days },
      membership: m.rowCount
        ? // parentName: never (owners, 25 Nov 2026: a referral agency shows no parent); kept null for older apps.
          {
            agency: { id: m.rows[0].agency_id, name: m.rows[0].name, code: m.rows[0].code, level: m.rows[0].level, parentName: null },
            joinedAt: m.rows[0].joined_at,
            method: m.rows[0].method,
            // Added Dec 2026, only with ?commission=1: { rate 0–1, name of the level or null } (null: none), paid on top of my diamonds.
            ...(wantRate && { commission }),
          }
        : null,
      requests: reqs.rows.map((r) => ({ id: Number(r.id), kind: r.kind, method: r.method, agency: { id: r.agency_id, name: r.agency_name, code: r.code }, note: r.note, createdAt: r.created_at })),
      transfer: tr.rowCount ? transferView(tr.rows[0], names) : null,
      agencies: ag.rows.map((a) => ({ ...card(a, x.s), viewer: viewerOf(x.acc, a), perms: [...permsOn(x.acc, a)] })),
      platform: [...x.acc.platform],
      // My agency assistant card (agency-assistants.mjs): my share, my code, what I earned; null if I never was one.
      assistant: await myAssistant(db, x.u.id),
      // My closed agencies with money still to pay (or a payout open): their owner asks for the last payout (POST
      // /api/agency/payouts/request). A new field: older apps never read it.
      closedAgencies: await closedOwned(x.u.id),
    };
  },

  /** An agency's code, or an agency assistant's own code (`assistant` names who invites; join with the same code). */
  async 'GET /api/agency/lookup'(req, url) {
    const me = await auth(req);
    const { agency: a, assistant } = await triedCode(me.id, () => resolveJoinCode(db, url.searchParams.get('code')));
    // A test account's agency (crew-rule.mjs) is nobody's but the test accounts', and they have no other.
    if (a.status !== 'approved' || (await isCrew(db, a.owner_id)) !== (await isCrew(db, me.id))) {
      codeMiss(me.id);
      throw new HttpError(404, 'Bu kodla aktif bir ajans yok');
    }
    // parentName: never shown (owners, 25 Nov 2026: a referral agency shows no parent); null for older apps.
    return { agency: { id: a.id, name: a.name, code: a.code, level: a.level, parentName: null }, assistant: assistant ? { name: assistant.name } : null };
  },

  async 'POST /api/agency/join'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      // An assistant's code joins their agency and records them as the one who brought this streamer.
      const { agency: a, assistant } = await triedCode(x.u.id, () => resolveJoinCode(c, b.code));
      const invitedBy = assistant && assistant.userId !== x.u.id ? assistant.userId : null;
      const method = b.method ?? 'code';
      if (!['code', 'link', 'application'].includes(method)) bad('Geçersiz katılım yolu');
      if (a.status !== 'approved') throw new HttpError(409, 'Bu ajans şu an yayıncı kabul etmiyor');
      if ((await isCrew(c, a.owner_id)) !== (await isCrew(c, x.u.id))) throw crewWall();
      const st = await streamerState(c, x.u.id, x.s);
      if (st.open) throw new HttpError(409, st.open === a.id ? 'Zaten bu ajanstasın' : 'Zaten bir ajansa bağlısın; değiştirmek için transfer talebi oluştur');
      assertEligible(st);
      if (st.held) throw new HttpError(409, HELD_MSG);
      // Owners, 11 Dec 2026: the agency's davet bağlantısı joins at once; a code typed by hand on Yayıncı ol (and
      // an application) waits for the agency's approval (join_policy). A second account of the same person joins
      // the first one's agency at once.
      const first = x.s.streamer_policy.one_agency_per_person ? await firstAgencyOfPerson(c, x.u.id) : null;
      if (method === 'link' || !x.s.join_policy.requires_approval || (first && first.id !== a.id)) {
        const m = await linkStreamer(c, x.u.id, a, method, x.u.id, null, new Date(), invitedBy);
        const to = m.agency_id === a.id ? a : await agencyRow(c, m.agency_id);
        if (to.id === a.id) await notice(c, a.id, 'request', `${x.u.name} davet kodunla ajansına katıldı`, '');
        return { membership: { agency: { id: to.id, name: to.name, code: to.code }, joinedAt: m.joined_at, method }, sameDevice: to.id !== a.id, verify: await verifyOf(c, x.u.id) };
      }
      try {
        await c.query('SAVEPOINT j');
        const r = await c.query("INSERT INTO agency_requests (agency_id, user_id, kind, method, note, created_by, invited_by) VALUES ($1,$2,'join',$3,$4,$2,$5) RETURNING *", [
          a.id,
          x.u.id,
          method,
          await said(opt(b.note, 300, 'Not'), x, 'agency.join'),
          invitedBy,
        ]);
        await c.query('RELEASE SAVEPOINT j');
        await notice(c, a.id, 'request', `${x.u.name} katılmak istiyor`, '');
        return { request: { id: Number(r.rows[0].id), status: 'pending', agency: { id: a.id, name: a.name } }, verify: await verifyOf(c, x.u.id) };
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT j');
        if (e.code === '23505') throw new HttpError(409, 'Bu ajansa zaten başvurdun');
        throw e;
      }
    });
  },

  async 'POST /api/agency/requests/respond'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const r = await c.query("SELECT * FROM agency_requests WHERE id = $1 AND user_id = $2 AND kind = 'invite' AND status = 'pending' FOR UPDATE", [b.requestId, x.u.id]);
      if (!r.rowCount) throw new HttpError(404, 'Davet bulunamadı');
      // Invites closed: none is left waiting (migration 113); one that somehow is can only be turned down.
      if (!INVITES_OPEN && b.accept === true) throw new HttpError(409, INVITES_CLOSED);
      const a = await agencyRow(c, r.rows[0].agency_id, true);
      // Whoever sent the invite brought this streamer (an agency assistant gets their share from it).
      if (b.accept === true) await linkStreamer(c, x.u.id, a, 'invite', x.u.id, null, r.rows[0].created_at, r.rows[0].created_by);
      await c.query('UPDATE agency_requests SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1', [r.rows[0].id, b.accept === true ? 'approved' : 'rejected', x.u.id]);
      return { status: b.accept === true ? 'approved' : 'rejected' };
    });
  },

  async 'POST /api/agency/requests/cancel'(req) {
    const b = await readJson(req);
    const u = await auth(req);
    const r = await db.query("UPDATE agency_requests SET status = 'cancelled', decided_by = $2, decided_at = now() WHERE id = $1 AND user_id = $2 AND kind = 'join' AND status = 'pending' RETURNING id", [b.requestId, u.id]);
    if (!r.rowCount) throw new HttpError(404, 'Başvuru bulunamadı');
    return { status: 'cancelled' };
  },

  async 'POST /api/agency/transfer'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      // Closed (owners, 10 Dec 2026): the centre moves a streamer on a Destek request; leaving is the leave route.
      if (!x.s.transfer_policy.enabled) throw new HttpError(409, TRANSFER_CLOSED);
      const reason = await said(text(b.reason, 3, 500, 'Gerekçe'), x, 'agency.transfer', 'reason');
      const link = await c.query('SELECT * FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [x.u.id]);
      const st = await streamerState(c, x.u.id, x.s);
      assertEligible(st);
      if (!link.rowCount) {
        // Held by the centre (streamer_policy): into an agency only by a move that agency and the centre approve.
        if (!st.held) throw new HttpError(409, 'Bir ajansa bağlı değilsin; davet koduyla doğrudan katılabilirsin');
        if (!b.toCode) bad('Geçmek istediğin ajansın kodunu yaz');
        const to = await agencyByCode(c, b.toCode);
        if (to.status !== 'approved') throw new HttpError(409, 'Hedef ajans aktif değil');
        const t = await openTransfer(c, { kind: 'streamer_move', streamerId: x.u.id, toId: to.id, needs: ['to', 'center'], mode: 'free', reason, ref: ref(b.ref), actor: x.u.id });
        await notice(c, to.id, 'transfer', `${x.u.name} ajansına katılmak istiyor`, 'Merkez hesabından geçiş: senin ve merkezin onayıyla tamamlanır.');
        return { transfer: transferView(t, await namesFor(c, [t])) };
      }
      const from = await agencyRow(c, link.rows[0].agency_id);
      const center = x.s.transfer_policy.require_center ? ['center'] : [];
      let t;
      if (b.toCode) {
        const to = await agencyByCode(c, b.toCode);
        if (to.status !== 'approved') throw new HttpError(409, 'Hedef ajans aktif değil');
        if (to.id === from.id) bad('Zaten bu ajanstasın');
        const fr = await feeRule(c, x.u.id, x.s);
        t = await openTransfer(c, { kind: 'streamer_move', streamerId: x.u.id, fromId: from.id, toId: to.id, needs: ['from', 'to', ...center], mode: fr.fee > 0 ? null : 'free', fee: fr.fee, feeRule: fr, reason, ref: ref(b.ref), actor: x.u.id });
        await notice(c, to.id, 'transfer', `${x.u.name} ajansına geçmek istiyor`, reason);
      } else {
        if (!x.s.streamer_policy.can_leave) throw new HttpError(409, LEAVE_MSG);
        t = await openTransfer(c, { kind: 'streamer_leave', streamerId: x.u.id, fromId: from.id, needs: ['from', ...center], mode: 'free', reason, ref: ref(b.ref), actor: x.u.id });
      }
      await notice(c, from.id, 'transfer', `${x.u.name} ${b.toCode ? 'başka bir ajansa geçmek' : 'ajanstan ayrılmak'} istiyor`, `${x.s.transfer_policy.decision_days} gün içinde karar verilmezse ayrılış onaylanmış sayılır.`);
      return { transfer: transferView(t, await namesFor(c, [t])) };
    });
  },

  // --- Agency panel ---
  async 'GET /api/agency/overview'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'));
    const perms = permsOn(x.acc, a);
    const counts = (
      await db.query(
        `SELECT (SELECT count(*) FROM agency_streamers WHERE agency_id = $1 AND ended_at IS NULL)::int AS streamers,
                (SELECT count(*) FROM agency_streamers m WHERE m.agency_id = $1 AND m.ended_at IS NULL
                   AND EXISTS (SELECT 1 FROM income_events e WHERE e.streamer_id = m.streamer_id AND e.diamonds > 0 AND e.occurred_at > now() - make_interval(days => $2::int)))::int AS active,
                (SELECT count(*) FROM agencies WHERE parent_id = $1 AND status IN ('approved', 'suspended'))::int AS subs,
                (SELECT count(*) FROM agencies WHERE parent_id = $1 AND status = 'approved')::int AS active_subs,
                (SELECT count(*) FROM agencies WHERE parent_id = $1 AND status IN ('draft', 'pending'))::int AS pending_subs,
                0 AS sub_streamers,
                -- The Talepler tab's number: joins, and the leave requests still to answer for who may answer them.
                ((SELECT count(*) FROM agency_requests WHERE agency_id = $1 AND status = 'pending' AND kind = 'join')
                 + (SELECT count(*) FROM agency_leaves WHERE agency_id = $1 AND status = 'pending' AND $3::boolean))::int AS pending_requests,
                -- Those leave requests alone: the office shows them in red.
                (SELECT count(*) FROM agency_leaves WHERE agency_id = $1 AND status = 'pending' AND $3::boolean)::int AS pending_leaves,
                (SELECT count(*) FROM agency_transfers WHERE status = 'pending' AND kind IN ('streamer_move', 'streamer_leave') AND $1 IN (from_agency_id, to_agency_id))::int AS pending_transfers`,
        [a.id, x.s.performance.active_days, perms.has('leaves.manage')],
      )
    ).rows[0];
    let earnings = null;
    if (perms.has('reports.commission')) {
      const e = (
        await db.query(
          `SELECT coalesce(sum(amount) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul'), 0) AS today,
                  -- The app's week (owners, 24 Nov 2026): Monday 00:00 to Sunday 23:59:59, Turkey time.
                  coalesce(sum(amount) FILTER (WHERE created_at >= (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')), 0) AS week,
                  coalesce(sum(amount) FILTER (WHERE created_at > now() - interval '30 days'), 0) AS month,
                  coalesce(sum(amount) FILTER (WHERE created_at > now() - interval '60 days' AND created_at <= now() - interval '30 days'), 0) AS prev_month,
                  coalesce(sum(amount) FILTER (WHERE kind IN ('direct', 'level') AND created_at > now() - interval '30 days'), 0) AS direct30,
                  coalesce(sum(amount) FILTER (WHERE kind = 'difference' AND created_at > now() - interval '30 days'), 0) AS difference30,
                  coalesce(sum(amount) FILTER (WHERE kind = 'transition' AND created_at > now() - interval '30 days'), 0) AS transition30,
                  coalesce(sum(amount) FILTER (WHERE kind = 'assistant' AND created_at > now() - interval '30 days'), 0) AS assistant30
             FROM agency_ledger WHERE agency_id = $1`,
          [a.id],
        )
      ).rows[0];
      earnings = { ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, d4(v)])), balances: await balances(db, a.id) };
      earnings.usd = { month: usdOf(earnings.month), available: usdOf(earnings.balances.available) };
    }
    const perf = perms.has('reports.performance') ? await perfOf(db, a, x.s) : null;
    let parent = null;
    // A referral agency's own owner and team never see that it hangs under another agency (owners, 25 Nov 2026):
    // only the parent sees it (Referans ajanslar); the centre and its BD still do. Older apps drew this as "Üst ajans".
    if (a.parent_id && !['owner', 'staff'].includes(viewerOf(x.acc, a))) {
      const p = await agencyRow(db, a.parent_id);
      parent = { id: p.id, name: p.name, score: perf?.parentScore ?? null };
    }
    const notices = await db.query('SELECT id, kind, title, body, created_at FROM agency_notices WHERE agency_id = $1 ORDER BY id DESC LIMIT 5', [a.id]);
    const owner = a.owner_id ? (await db.query('SELECT id, name FROM users WHERE id = $1', [a.owner_id])).rows[0] : null;
    return {
      agency: card(a, x.s),
      owner: owner ? { id: owner.id, name: owner.name } : null,
      viewer: viewerOf(x.acc, a),
      perms: [...perms],
      // Referred agencies by name only: apps leave their numbers out.
      subsHidden: true,
      counts,
      rate: await rateView(db, a, x.s),
      earnings,
      performance: perf,
      parent,
      // The agency's BD (owners, 26 Nov 2026): its name only, nothing else of BD (that is management's).
      bd: (await db.query("SELECT u.name FROM bd_assignments b JOIN users u ON u.id = b.bd_id WHERE b.agency_id = $1 AND b.ended_at IS NULL AND u.deleted_at IS NULL LIMIT 1", [a.id])).rows[0] ?? null,
      // Independence, change of referrer and closing as a sub-agency ended (10 Dec 2026): older apps read null.
      request: null,
      notices: ['owner', 'staff'].includes(viewerOf(x.acc, a)) ? notices.rows.map((r) => ({ id: Number(r.id), kind: r.kind, title: r.title, body: r.body, createdAt: r.created_at })) : [],
      // Older apps draw these (the retired tiers and pool); the weekly levels the app shows are `levels`.
      tiers: x.s.tiers,
      poolCap: x.s.pool_cap,
      levels: x.s.weekly_levels.levels.filter((l) => l.shown).map((l) => ({ key: l.key, name: l.name, rate: l.rate, from: l.from })),
      // Aday ajans / aktif ajans ended (24 Nov 2026): none, so an app hides its card.
      activity: null,
      // This week's level so far and last week's (agency-levels.mjs levelView).
      level: a.status === 'approved' || a.status === 'suspended' ? await levelView(db, a, x.s) : null,
    };
  },

  async 'GET /api/agency/streamers'(req, url) {
    const x = await ctx(db, req);
    const scope = url.searchParams.get('scope') ?? 'direct';
    if (!['direct', 'sub'].includes(scope)) bad('Geçersiz kapsam');
    const a = await agencyFor(db, x, url.searchParams.get('id'), scope === 'sub' ? 'subagencies.view' : 'streamers.view');
    if (scope === 'sub') throw new HttpError(403, SUBS_HIDDEN);
    // Deleted accounts last: apps up to 1.2.11 offer only the first 12 of these in Ekip › Ekibe ekle.
    const r = await db.query(`${STREAMER_ROW} WHERE m.agency_id = $1 AND m.ended_at IS NULL ORDER BY u.deleted_at IS NOT NULL, m.joined_at DESC LIMIT 500`, [a.id, x.s.performance.active_days]);
    return { scope, streamers: r.rows.map((row) => ({ ...streamerView(row), agencyName: a.name })) };
  },

  async 'GET /api/agency/subagencies'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'), 'subagencies.view');
    const r = await db.query("SELECT * FROM agencies WHERE parent_id = $1 AND status <> 'rejected' ORDER BY status = 'approved' DESC, name", [a.id]);
    // Name and state; every other field is there, empty, for an older app's parser.
    const zero = { day: 0, week: 0, month: 0 };
    const subagencies = r.rows.map((s) => ({
      ...card(s, x.s),
      code: '',
      tier: null,
      tierName: null,
      hidden: true,
      owner: null,
      pendingWith: s.pending_with,
      streamers: 0,
      active: 0,
      volume30: 0,
      earned30: null,
      mine30: 0,
      gifts: zero,
      mine: zero,
      rate: null,
      parentShare: null,
      upcoming: null,
      payoutStatus: null,
      score: null,
      overallRank: null,
      overtakes: false,
      next: null,
    }));
    return { subagencies, nearPromotion: [], hidden: true };
  },

  async 'GET /api/agency/commissions'(req, url) {
    const x = await ctx(db, req);
    const q = url.searchParams;
    const csv = q.get('format') === 'csv';
    const a = await agencyFor(db, x, q.get('id'), csv ? 'reports.export' : 'reports.commission');
    if (csv) await needAgency(db, x.acc, 'reports.commission', a);
    const from = dateParam(q.get('from'), new Date(Date.now() - 90 * 86400e3));
    const to = dateParam(q.get('to'), new Date(Date.now() + 60e3));
    const vals = [a.id, from, to];
    const where = ['l.agency_id = $1', 'l.created_at >= $2', 'l.created_at < $3'];
    // A row from another agency's income (old rows from referred agencies) names no streamer and none of its figures.
    const theirs = (l) => !!l.source_agency && l.source_agency !== a.id;
    if (q.get('streamer')) where.push(`k.streamer_id = $${vals.push(uuid(q.get('streamer')))} AND k.agency_id = $1`);
    if (q.get('sub')) where.push(`k.agency_id = $${vals.push(uuid(q.get('sub')))}`);
    if (q.get('kind')) where.push(`l.kind = $${vals.push(String(q.get('kind')))}`);
    const r = await db.query(
      `${PLAN_PER_CALL} SELECT l.*, k.txn, k.streamer_id, k.agency_id AS source_agency, k.parent_agency_id, k.base_diamonds, k.income_type, k.total_rate, k.agency_rate, k.parent_rate,
              k.transition_rate, k.agency_amount, k.parent_amount, k.transition_amount, k.rule_version, k.occurred_at, k.calculated_at, k.pool_cap,
              u.name AS streamer_name, sa.name AS source_name, p.status AS payout_status, ap.period IS NOT NULL AS closed
         FROM agency_ledger l LEFT JOIN agency_commissions k ON k.id = l.commission_id LEFT JOIN users u ON u.id = k.streamer_id
         LEFT JOIN agencies sa ON sa.id = k.agency_id LEFT JOIN agency_payouts p ON p.id = l.payout_id LEFT JOIN agency_periods ap ON ap.period = l.period
        WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ${csv ? 10000 : 300}`,
      vals,
    );
    const rows = r.rows.map((l) => ({
      id: Number(l.id),
      kind: l.kind,
      amount: d4(l.amount),
      rate: l.rate === null ? null : n(l.rate),
      period: l.period,
      status: rowStatus(l),
      statusLabel: STATUS_LABEL[rowStatus(l)],
      createdAt: l.created_at,
      note: l.note,
      txn: l.txn,
      streamer: l.streamer_id && !theirs(l) ? { id: l.streamer_id, name: l.streamer_name } : null,
      sourceAgency: l.source_agency ? { id: l.source_agency, name: l.source_name } : null,
      base: l.base_diamonds === null || theirs(l) ? null : n(l.base_diamonds),
      incomeType: l.income_type,
      totalRate: l.total_rate === null ? null : n(l.total_rate),
      subRate: l.agency_rate === null || theirs(l) ? null : n(l.agency_rate),
      parentRate: l.parent_rate === null ? null : n(l.parent_rate),
      subAmount: l.agency_amount === null || theirs(l) ? null : d4(l.agency_amount),
      parentAmount: l.parent_amount === null ? null : d4(l.parent_amount),
      transitionAmount: l.transition_amount === null ? null : d4(l.transition_amount),
      poolCap: l.pool_cap === null ? null : n(l.pool_cap),
      ruleVersion: l.rule_version,
      occurredAt: l.occurred_at,
      calculatedAt: l.calculated_at,
    }));
    if (csv) {
      await audit(db, x.u.id, 'reports.export', 'agency', a.id, { after: { rows: rows.length, from, to } });
      const head = ['islem', 'tur', 'yayinci', 'kaynak_ajans', 'matrah_elmas', 'toplam_oran', 'alt_oran', 'ust_fark_orani', 'tutar_elmas', 'tutar_usd', 'donem', 'durum', 'kural', 'gelir_zamani', 'hesap_zamani'];
      const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
      const lines = rows.map((x) => [x.txn ?? x.id, x.kind, x.streamer?.name, x.sourceAgency?.name, x.base, x.totalRate, x.subRate, x.parentRate, x.amount, usdOf(x.amount), x.period, x.statusLabel, x.ruleVersion, x.occurredAt?.toISOString?.() ?? '', x.calculatedAt?.toISOString?.() ?? ''].map(esc).join(','));
      return { csv: [head.join(','), ...lines].join('\n'), rows: rows.length };
    }
    const sum = (k) => d4(rows.filter((x) => x.kind === k).reduce((s, x) => s + x.amount, 0));
    return { rows, totals: { direct: d4(sum('direct') + sum('level')), level: sum('level'), difference: sum('difference'), transition: sum('transition'), assistant: sum('assistant'), fees: d4(sum('transfer_fee') + sum('leave_fee')), adjustments: d4(sum('adjustment') + sum('reversal')) } };
  },

  async 'GET /api/agency/performance'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'), 'reports.performance');
    const latest = await perfOf(db, a, x.s);
    const hist = await db.query(
      `SELECT sc.run_id, r.as_of, sc.score, sc.rank, sc.assigned_tier, sc.change, sc.overtakes, sc.metrics->>'volume' AS volume, sc.metrics->>'org_volume' AS org_volume, sc.metrics->>'active' AS active
         FROM agency_perf_scores sc JOIN agency_perf_runs r ON r.id = sc.run_id WHERE sc.agency_id = $1 AND r.dry_run = false ORDER BY sc.run_id DESC LIMIT 12`,
      [a.id],
    );
    const tiers = await db.query('SELECT * FROM agency_tier_history WHERE agency_id = $1 ORDER BY id DESC LIMIT 50', [a.id]);
    const rates = await db.query('SELECT * FROM agency_rates WHERE agency_id = $1 ORDER BY effective_from DESC, id DESC LIMIT 50', [a.id]);
    const total = latest ? (await db.query('SELECT count(*)::int AS n FROM agency_perf_scores WHERE run_id = $1', [latest.runId])).rows[0].n : 0;
    return {
      latest,
      ranked: total,
      history: hist.rows.map((h) => ({ runId: Number(h.run_id), asOf: h.as_of, score: n(h.score), rank: h.rank, tier: h.assigned_tier, tierName: tierName(x.s, h.assigned_tier), change: h.change, overtakes: h.overtakes, volume: n(h.volume), orgVolume: n(h.org_volume), active: n(h.active) })),
      tierHistory: tiers.rows.map((t) => ({ from: t.from_tier, fromName: tierName(x.s, t.from_tier), to: t.to_tier, toName: tierName(x.s, t.to_tier), fromRate: t.from_rate === null ? null : n(t.from_rate), toRate: n(t.to_rate), effectiveFrom: t.effective_from, source: t.source, reason: t.reason, at: t.created_at })),
      rateHistory: rates.rows.map((r) => ({ rate: n(r.rate), parentFloor: n(r.parent_floor), tier: r.tier, source: r.source, effectiveFrom: r.effective_from, reason: r.reason })),
      // Referred agencies' scores are never shown.
      subagencies: [],
      weights: x.s.weights,
      tiers: x.s.tiers,
      performance: x.s.performance,
    };
  },

  /**
   * Mesaj performansı (docs/OTOMATIK_MESAJ.md §11.2): how the agency's own streamers answer paid messages in the
   * period, one row each, the agency's totals and the change from the period before. Figures only: never a message.
   */
  async 'GET /api/agency/message-performance'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'), 'streamers.view');
    const p = periodOf(url);
    return { agency: { id: a.id, name: a.name }, period: p.period, range: p.range ?? null, ...(await agencyMessagePerformance(db, a.id, p)) };
  },

  async 'GET /api/agency/report'(req, url) {
    const x = await ctx(db, req);
    const q = url.searchParams;
    const a = await agencyFor(db, x, q.get('id'), 'reports.performance');
    const group = q.get('group') ?? 'day';
    if (!['day', 'week', 'month'].includes(group)) bad('Geçersiz gruplama');
    const from = dateParam(q.get('from'), new Date(Date.now() - 90 * 86400e3));
    const to = dateParam(q.get('to'), new Date(Date.now() + 60e3));
    const bucket = `to_char(date_trunc('${group}', %s AT TIME ZONE 'Europe/Istanbul'), 'YYYY-MM-DD')`;
    const vol = await db.query(
      `SELECT ${bucket.replace('%s', 'k.occurred_at')} AS b, coalesce(sum(k.base_diamonds), 0) AS direct
         FROM agency_commissions k WHERE k.reclaimed_at IS NULL AND k.agency_id = $1 AND k.occurred_at >= $2 AND k.occurred_at < $3 GROUP BY 1 ORDER BY 1`,
      [a.id, from, to],
    );
    const joins = await db.query(`SELECT ${bucket.replace('%s', 'joined_at')} AS b, count(*)::int AS n FROM agency_streamers WHERE agency_id = $1 AND joined_at >= $2 AND joined_at < $3 GROUP BY 1 ORDER BY 1`, [a.id, from, to]);
    let earn = [];
    if (permsOn(x.acc, a).has('reports.commission')) {
      const r = await db.query(
        // direct: what the agency keeps of its own streamers' commission, after an agency assistant's share.
        `SELECT ${bucket.replace('%s', 'created_at')} AS b, coalesce(sum(amount) FILTER (WHERE kind IN ('direct', 'assistant', 'level')), 0) AS direct, coalesce(sum(amount) FILTER (WHERE kind = 'difference'), 0) AS difference,
                coalesce(sum(amount) FILTER (WHERE kind = 'transition'), 0) AS transition, coalesce(sum(amount), 0) AS total
           FROM agency_ledger WHERE agency_id = $1 AND created_at >= $2 AND created_at < $3 GROUP BY 1 ORDER BY 1`,
        [a.id, from, to],
      );
      earn = r.rows.map((e) => ({ bucket: e.b, direct: d4(e.direct), difference: d4(e.difference), transition: d4(e.transition), total: d4(e.total) }));
    }
    // `org` (older apps) is the agency's own volume: a referred agency's gifts are not its figures.
    return { group, from, to, volume: vol.rows.map((v) => ({ bucket: v.b, direct: n(v.direct), org: n(v.direct) })), joins: joins.rows.map((j) => ({ bucket: j.b, count: j.n })), earnings: earn };
  },

  async 'GET /api/agency/requests'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'), 'streamers.view');
    const r = await db.query(
      `SELECT r.*, u.name, u.username FROM agency_requests r JOIN users u ON u.id = r.user_id WHERE r.agency_id = $1
        ORDER BY r.status = 'pending' DESC, r.id DESC LIMIT 100`,
      [a.id],
    );
    return { requests: r.rows.map((q) => ({ id: Number(q.id), kind: q.kind, method: q.method, status: q.status, user: { id: q.user_id, name: q.name, username: q.username }, note: q.note, createdAt: q.created_at, decidedAt: q.decided_at })) };
  },

  /**
   * "Yayıncı davet et": the people the app shows by name (few accounts have a username), found by name or
   * username, so the invite can name them by id. Only for whoever may invite in this agency; deleted accounts,
   * the caller and blocks either way are left out. `agency`: 'this' or 'other' when they already belong to one.
   */
  async 'GET /api/agency/invite/search'(req, url) {
    const x = await ctx(db, req);
    if (!INVITES_OPEN) throw new HttpError(403, INVITES_CLOSED);
    const a = await agencyRow(db, uuid(url.searchParams.get('id'), 'ajans'));
    await actIn(db, x, a, 'streamers.invite');
    const q = (url.searchParams.get('q') ?? '').trim().replace(/^@+/, '');
    if (q.length < 2) return { users: [] };
    if (q.length > 40) bad('Arama en fazla 40 karakter olabilir');
    const esc = q.replace(/[\\%_]/g, (m) => `\\${m}`);
    const r = await db.query(
      `SELECT u.id, u.name, u.username, u.avatar_url,
              (SELECT s.agency_id FROM agency_streamers s WHERE s.streamer_id = u.id AND s.ended_at IS NULL LIMIT 1) AS agency_id
         FROM users u
        WHERE u.deleted_at IS NULL AND u.id <> $1 AND (u.name ILIKE $2 OR u.username ILIKE $2)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = $1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = $1))
          AND ($5::boolean = false OR ${womanSql('u')})
          AND ${crewSql('u.id')} = $6::boolean
        ORDER BY lower(u.username) = lower($3) IS TRUE DESC, lower(u.name) = lower($3) DESC, u.name ILIKE $4 DESC, u.name, u.id
        LIMIT 20`,
      [x.u.id, `%${esc}%`, q, `${esc}%`, x.s.streamer_policy.women_only, await isCrew(db, a.owner_id)],
    );
    return {
      users: r.rows.map((u) => ({ id: u.id, name: u.name, username: u.username ?? null, avatarUrl: u.avatar_url ?? null, agency: u.agency_id === a.id ? 'this' : u.agency_id ? 'other' : null })),
    };
  },

  async 'POST /api/agency/invite'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      if (!INVITES_OPEN) throw new HttpError(403, INVITES_CLOSED);
      const a = await agencyRow(c, uuid(b.id, 'ajans'));
      await actIn(c, x, a, 'streamers.invite');
      if (a.status !== 'approved') throw new HttpError(409, 'Ajans aktif değil');
      const target = b.user
        ? await c.query('SELECT id, name FROM users WHERE id = $1 AND deleted_at IS NULL', [uuid(b.user, 'kullanıcı')])
        : await c.query('SELECT id, name FROM users WHERE lower(username) = lower($1) AND deleted_at IS NULL', [text(b.username, 2, 40, 'Kullanıcı adı')]);
      if (!target.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
      if ((await isCrew(c, a.owner_id)) !== (await isCrew(c, target.rows[0].id))) throw crewWall();
      const open = await c.query('SELECT agency_id FROM agency_streamers WHERE streamer_id = $1 AND ended_at IS NULL', [target.rows[0].id]);
      if (open.rowCount) throw new HttpError(409, open.rows[0].agency_id === a.id ? 'Bu yayıncı zaten ajansında' : 'Bu yayıncı başka bir ajansa bağlı; ancak kendi transfer talebiyle geçebilir');
      const st = await streamerState(c, target.rows[0].id, x.s);
      if (st.womanNeeded) throw new HttpError(409, 'Bu kişi henüz yüzünü doğrulamadı; doğrulayınca davet edebilirsin');
      if (!st.eligible) throw new HttpError(409, st.gender ? 'Ajanslarda yalnız kadın hesaplar yayıncı olabilir. Erkek bir hesabı Asistanlar bölümünden ID ile asistan yapabilirsin.' : 'Bu kişi profilinde cinsiyetini seçmemiş');
      if (st.held) throw new HttpError(409, 'Bu kişinin ajans seçme süresi doldu; ancak kendi transfer talebiyle katılabilir');
      try {
        await c.query('SAVEPOINT i');
        const r = await c.query("INSERT INTO agency_requests (agency_id, user_id, kind, method, note, created_by) VALUES ($1,$2,'invite','invite',$3,$4) RETURNING id", [a.id, target.rows[0].id, await said(opt(b.note, 300, 'Not'), x, 'agency.invite'), x.u.id]);
        await c.query('RELEASE SAVEPOINT i');
        await audit(c, x.u.id, 'streamer.invite', 'agency', a.id, { after: { user: target.rows[0].id } });
        return { request: { id: Number(r.rows[0].id), user: target.rows[0], status: 'pending' } };
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT i');
        if (e.code === '23505') throw new HttpError(409, 'Bu kişiyle bekleyen bir davet veya başvuru var');
        throw e;
      }
    });
  },

  async 'POST /api/agency/requests/decide'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      await actIn(c, x, a, 'streamers.approve');
      const note = await said(opt(b.note, 300, 'Not'), x, 'agency.request');
      const r = await c.query("SELECT * FROM agency_requests WHERE id = $1 AND agency_id = $2 AND kind = 'join' AND status = 'pending' FOR UPDATE", [b.requestId, a.id]);
      if (!r.rowCount) throw new HttpError(404, 'Başvuru bulunamadı');
      if (b.approve === true) await linkStreamer(c, r.rows[0].user_id, a, r.rows[0].method, x.u.id, null, r.rows[0].created_at, r.rows[0].invited_by);
      await c.query('UPDATE agency_requests SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1', [r.rows[0].id, b.approve === true ? 'approved' : 'rejected', x.u.id]);
      await audit(c, x.u.id, b.approve === true ? 'request.approve' : 'request.reject', 'agency', a.id, { after: { user: r.rows[0].user_id }, reason: note });
      return { status: b.approve === true ? 'approved' : 'rejected' };
    });
  },

  // --- Sub-agencies and applications ---
  // Only the centre records an agency as referred (Referans ajanslar) and only it approves an agency: the referrer sees
  // its name and its referral reward, and never manages it.
  async 'POST /api/agency/sub/create'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const parent = await agencyRow(c, uuid(b.parentId, 'üst ajans'), true);
      await byCentre(c, x, parent);
      await checkCanFoundSub(c, parent, x.s);
      const a = await insertAgency(c, b, { parent, owner: b.owner ? uuid(b.owner, 'yönetici') : null, actor: x.u.id, status: 'draft', pendingWith: null, screen: x.u });
      if (b.submit === true) await submitAgency(c, a, x.u.id);
      return { agency: card(await agencyRow(c, a.id), x.s) };
    });
  },

  async 'POST /api/agency/sub/submit'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (a.status !== 'draft' || !a.parent_id) throw new HttpError(409, 'Yalnızca taslak alt ajans başvurusu gönderilebilir');
      const parent = await agencyRow(c, a.parent_id, true);
      await byCentre(c, x, parent);
      await checkCanFoundSub(c, parent, x.s);
      await submitAgency(c, a, x.u.id);
      return { agency: card(await agencyRow(c, a.id), x.s) };
    });
  },

  /** Anyone may apply to run an agency: a top agency (the centre decides) or a sub-agency under a code. */
  async 'POST /api/agency/apply'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const bd = x.acc.platform.has('bd.acquire');
      const owner = b.owner && bd ? uuid(b.owner, 'yönetici') : x.u.id;
      let parent = null;
      if (b.parentCode) {
        parent = await agencyByCode(c, b.parentCode);
        await checkCanFoundSub(c, parent, x.s);
      }
      // The centre decides every application, one under a top agency's code too.
      const a = await insertAgency(c, b, { parent, owner, actor: x.u.id, status: 'pending', pendingWith: 'center', bd: bd ? x.u.id : null, screen: bd ? null : x.u });
      if (parent) await notice(c, parent.id, 'sub', `Yeni referans ajans başvurusu: ${a.name}`, 'Başvuruyu yönetim değerlendirir; onaylanırsa Referans ajanslar bölümünde görünür.');
      return { agency: card(a, x.s), pendingWith: a.pending_with };
    });
  },

  /** An older application still waiting for its parent agency: only the centre decides it now. */
  async 'POST /api/agency/sub/decide'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      if (a.status !== 'pending' || a.pending_with !== 'parent') throw new HttpError(409, 'Bu başvuru üst ajans kararı beklemiyor');
      const parent = await agencyRow(c, a.parent_id, true);
      await byCentre(c, x, parent);
      if (b.approve === true) await submitAgency(c, a, x.u.id);
      else {
        const note = await said(opt(b.note, 300, 'Not'), x, 'agency.sub_decide');
        await setStatus(c, a, 'rejected', x.u.id, note);
        await audit(c, x.u.id, 'agency.reject', 'agency', a.id, { reason: note });
      }
      return { agency: card(await agencyRow(c, a.id), x.s) };
    });
  },

  // --- Staff ---
  async 'GET /api/agency/roles'(req) {
    await auth(req);
    const r = await db.query("SELECT id, name, scope, permissions FROM staff_roles WHERE archived_at IS NULL ORDER BY scope, id");
    return { agencyPerms: AGENCY_PERMS, platformPerms: PLATFORM_PERMS, roles: r.rows.map((x) => ({ ...x, id: Number(x.id) })) };
  },

  async 'GET /api/agency/staff'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'));
    await actIn(db, x, a, 'staff.manage');
    const r = await db.query(
      `SELECT s.*, u.name, r.name AS role_name, r.permissions FROM staff_assignments s JOIN users u ON u.id = s.user_id LEFT JOIN staff_roles r ON r.id = s.role_id
        WHERE s.agency_id = $1 AND s.revoked_at IS NULL ORDER BY s.id`,
      [a.id],
    );
    const roles = await db.query("SELECT id, name, permissions FROM staff_roles WHERE scope = 'agency' AND archived_at IS NULL ORDER BY id");
    return {
      staff: r.rows.map((s) => {
        const denied = new Set(s.denied);
        return { user: { id: s.user_id, name: s.name }, roleId: s.role_id === null ? null : Number(s.role_id), role: s.role_name, extra: s.extra, denied: s.denied, perms: [...new Set([...(s.permissions ?? []), ...s.extra])].filter((p) => !denied.has(p)), since: s.granted_at };
      }),
      roles: roles.rows.map((x) => ({ ...x, id: Number(x.id) })),
      catalog: AGENCY_PERMS,
    };
  },

  async 'POST /api/agency/staff/set'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      await actIn(c, x, a, 'staff.manage');
      const user = uuid(b.user, 'kullanıcı');
      if (user === a.owner_id) bad('Ajans yöneticisi zaten bütün yetkilere sahip');
      const list = (v) => (v === undefined ? [] : Array.isArray(v) && v.every((p) => p in AGENCY_PERMS) ? [...new Set(v)] : bad('Bilinmeyen izin'));
      const extra = list(b.extra);
      const denied = list(b.denied);
      let rolePerms = [];
      if (b.roleId !== undefined && b.roleId !== null) {
        const r = await c.query("SELECT * FROM staff_roles WHERE id = $1 AND scope = 'agency' AND archived_at IS NULL", [b.roleId]);
        if (!r.rowCount) bad('Rol bulunamadı');
        rolePerms = r.rows[0].permissions;
      }
      // Staff can hand out only what they hold themselves; the owner and the centre anything in the catalog.
      const mine = x.acc.agency.get(a.id);
      const granted = [...new Set([...rolePerms, ...extra])].filter((p) => !denied.includes(p));
      if (!x.acc.owned.has(a.id) && granted.some((p) => !mine.has(p))) throw new HttpError(403, 'Sahip olmadığın bir yetkiyi veremezsin');
      const u = await c.query('SELECT id, name FROM users WHERE id = $1 AND deleted_at IS NULL', [user]);
      if (!u.rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
      // An assistant of another agency named from outside it belongs to no agency's team (owners, 15 Dec 2026).
      const asst = await c.query('SELECT g.name FROM agency_assistants s JOIN agencies g ON g.id = s.agency_id WHERE s.user_id = $1 AND s.agency_id <> $2 AND s.outside AND s.ended_at IS NULL', [user, a.id]);
      if (asst.rowCount) throw new HttpError(409, `Bu kişi ${asst.rows[0].name} ajansının asistanı; başka bir ajansın ekibine giremez.`);
      const before = await c.query('UPDATE staff_assignments SET revoked_at = now(), revoked_by = $3 WHERE user_id = $1 AND agency_id = $2 AND revoked_at IS NULL RETURNING role_id, extra, denied', [user, a.id, x.u.id]);
      await c.query('INSERT INTO staff_assignments (user_id, agency_id, role_id, extra, denied, granted_by) VALUES ($1,$2,$3,$4,$5,$6)', [user, a.id, b.roleId ?? null, extra, denied, x.u.id]);
      await audit(c, x.u.id, 'staff.set', 'agency', a.id, { before: before.rows[0] ?? null, after: { user, roleId: b.roleId ?? null, extra, denied } });
      return { staff: { user: u.rows[0], perms: granted } };
    });
  },

  async 'POST /api/agency/staff/remove'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'));
      await actIn(c, x, a, 'staff.manage');
      const r = await c.query('UPDATE staff_assignments SET revoked_at = now(), revoked_by = $3 WHERE user_id = $1 AND agency_id = $2 AND revoked_at IS NULL RETURNING id', [uuid(b.user, 'kullanıcı'), a.id, x.u.id]);
      if (!r.rowCount) throw new HttpError(404, 'Personel bulunamadı');
      await audit(c, x.u.id, 'staff.remove', 'agency', a.id, { after: { user: b.user } });
      return { removed: true };
    });
  },

  // --- Payouts ---
  async 'GET /api/agency/payouts'(req, url) {
    const x = await ctx(db, req);
    const a = await payoutAgency(db, x, url.searchParams.get('id'), (a) => agencyFor(db, x, a.id, 'reports.commission'), { look: true });
    const p = await db.query('SELECT p.*, b.name AS bank_name FROM agency_payouts p LEFT JOIN users b ON b.id = p.bank_id WHERE p.agency_id = $1 ORDER BY p.id DESC LIMIT 50', [a.id]);
    const h = p.rowCount ? await db.query('SELECT * FROM agency_payout_history WHERE payout_id = ANY($1::bigint[]) ORDER BY id', [p.rows.map((r) => r.id)]) : { rows: [] };
    // The take-back that holds a bank transfer (payouts/bank 'reversal_debt'): negatives the claim doesn't net yet.
    const owed =
      a.status === 'closed'
        ? 0
        : e4(
            (
              await db.query(
                `SELECT coalesce(sum(l.amount), 0) AS d FROM agency_ledger l LEFT JOIN agency_periods ap ON ap.period = l.period
                  WHERE l.agency_id = $1 AND l.payout_id IS NULL AND l.amount < 0 AND ap.period IS NULL AND l.penalty_id IS NULL`,
                [a.id],
              )
            ).rows[0].d,
          );
    const mine = (r) => a.owner_id === x.u.id || r.requested_by === x.u.id;
    // The form fills in the details of the last request that had them (mine to see), so they are typed once.
    const last = p.rows.find((r) => r.pay_method && mine(r));
    return {
      balances: await balances(db, a.id),
      policy: x.s.payout_policy,
      lastPayTo: last ? payToView(last) : null,
      // Hak edişi Jeton Noktası'na (payouts/bank, Dec 2026): whether this person may, and the least that goes. New
      // fields: an older app reads neither, and shows such a payout as a paid TRY one with its note.
      // Hak edişi kendi hesabına (payouts/self, 11 Dec 2026): whether this person may. An older app reads nothing.
      selfTransfer: { on: x.s.payout_policy.self_transfer !== false, owner: a.owner_id === x.u.id, debt: Math.abs(d4(owed / 1e4)) },
      bankSale: { on: x.s.payout_policy.bank_sale !== false, owner: a.owner_id === x.u.id, min: a.status === 'closed' ? 1 : sellMinDiamonds(live()), minUsd: a.status === 'closed' ? 0 : live().sellMinUsd, usdTry: live().payoutUsdTry, debt: Math.abs(d4(owed / 1e4)) },
      payouts: p.rows.map((r) => ({
        bank: r.bank_id ? { id: r.bank_id, name: r.bank_name } : null,
        valueTl: r.bank_id && r.pay_tl !== null ? Number(r.pay_tl) : null,
        self: r.self_transfer === true,
        id: Number(r.id),
        amount: d4(r.amount),
        usd: n(r.usd),
        currency: r.currency,
        status: r.status,
        statusLabel: STATUS_LABEL[r.status],
        requestedAt: r.requested_at,
        approvedAt: r.approved_at,
        paidAt: r.paid_at,
        paymentRef: r.payment_ref,
        note: r.note,
        // Ödeme bilgisi: only to the agency's owner and to whoever typed it (another team member sees none). New: an
        // older app reads nothing.
        payTo: mine(r) ? payToView(r) : null,
        history: h.rows.filter((y) => y.payout_id === r.id).map((y) => ({ from: y.from_status, to: y.to_status, note: y.note, at: y.created_at })),
      })),
    };
  },

  async 'POST /api/agency/payouts/request'(req) {
    const b = await readJson(req);
    // Checked before anything is looked up: a mistyped IBAN is told at once, whoever asks.
    const payTo = payToOf(b);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'), true);
      await payoutAgency(c, x, a, (a) => actIn(c, x, a, 'payouts.request'));
      const r0 = ref(b.ref);
      const same = await c.query('SELECT * FROM agency_payouts WHERE agency_id = $1 AND ref = $2', [a.id, r0]);
      if (same.rowCount) return { payout: { id: Number(same.rows[0].id), amount: d4(same.rows[0].amount), status: same.rows[0].status }, replay: true };
      if (await isCrew(c, a.owner_id)) throw crewCash();
      // A closed agency's owner may still ask for what it earned (its last payout): no minimum, the same approval and
      // payment by two people. A suspended one waits.
      const closed = a.status === 'closed';
      if (a.status !== 'approved' && !closed) throw new HttpError(403, 'Askıdaki ajans ödeme talep edemez');
      // Canlı ayarlar › Kimlik doğrulama: the owner's ID check first (streamer-rule.mjs).
      await assertOwnerId(c, a.owner_id);
      if (!x.s.payout_policy.currencies.includes(b.currency)) bad(`Para birimi: ${x.s.payout_policy.currencies.join(', ')}`);
      if (await playMoneyOn(c)) throw new HttpError(409, PLAY_PAYOUT);
      const open = await c.query("SELECT 1 FROM agency_payouts WHERE agency_id = $1 AND status IN ('pending', 'ready')", [a.id]);
      if (open.rowCount) throw new HttpError(409, 'Sonuçlanmamış bir ödeme talebin var');
      // Only earnings of closed periods that no payout has claimed, and every fine whatever its period (migration 215);
      // claimed in the same statement's lock. A closed agency
      // earns nothing more to pay back a debt from, so every unclaimed negative row (a reversal written into the open
      // period, agency-admin.mjs commissions/reverse, agency-levels.mjs correctSettledWeek) is netted into its claim now.
      const rows = await c.query(
        `SELECT l.id, l.amount, l.penalty_id FROM agency_ledger l LEFT JOIN agency_periods ap ON ap.period = l.period
          WHERE l.agency_id = $1 AND l.payout_id IS NULL AND (ap.period IS NOT NULL OR l.penalty_id IS NOT NULL OR ($2 AND l.amount < 0)) FOR UPDATE OF l`,
        [a.id, closed],
      );
      const total = d4(rows.rows.reduce((s, l) => s + Number(l.amount), 0));
      // A fine (agency-admin.mjs penalty) counts at once: while it is bigger than what can be paid, nothing is.
      if (total < 0 && rows.rows.some((l) => l.penalty_id !== null))
        throw Object.assign(new HttpError(409, `Ajansının ceza borcu var: ${Math.abs(total).toLocaleString('tr-TR')} elmas. Kazancın bu borcu kapatınca yeniden ödeme isteyebilirsin.`), {
          extra: { code: 'penalty_debt', debt: Math.abs(total) },
        });
      if (total <= 0 && closed) throw new HttpError(409, 'Ödenebilir kazanç yok: geri alınan kayıtlar düşülünce ödenecek bir şey kalmıyor');
      if (total <= 0) throw new HttpError(409, 'Ödenebilir kazanç yok (dönem kapanınca ödenebilir olur)');
      if (!closed && total < x.s.payout_policy.min_diamonds) throw new HttpError(409, `Ödeme alt limiti ${x.s.payout_policy.min_diamonds.toLocaleString('tr-TR')} elmas`);
      // The holder against the owner's verified ID (the money is the owner's, whoever on the team asks): for staff.
      const match = payTo ? holderMatches(payTo.holder, await idName(a.owner_id, c)) : null;
      const p = await c.query(
        'INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, requested_by, pay_method, pay_holder, pay_account, holder_matches_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
        [a.id, r0, total, usdOf(total), b.currency, x.u.id, payTo?.method ?? null, payTo?.holder ?? null, payTo?.account ?? null, match],
      );
      await c.query('UPDATE agency_ledger SET payout_id = $1 WHERE id = ANY($2::bigint[])', [p.rows[0].id, rows.rows.map((l) => l.id)]);
      await c.query("INSERT INTO agency_payout_history (payout_id, from_status, to_status, actor_id) VALUES ($1, NULL, 'pending', $2)", [p.rows[0].id, x.u.id]);
      await audit(c, x.u.id, 'payout.request', 'payout', p.rows[0].id, { after: { amount: total, currency: b.currency, ...(closed && { closedAgency: true }), ...(payTo && { method: payTo.method, holderMatchesId: match }) } });
      // Unusual (finance-guard.mjs agencyReviewOf: the agency's first payout, or many times its biggest): staff look first.
      const review = await agencyReviewOf(c, a.id, usdOf(total));
      if (review.length) {
        await c.query('UPDATE agency_payouts SET review = $2, review_at = now() WHERE id = $1', [p.rows[0].id, JSON.stringify(review)]);
        await financeLog(c, { actor: x.u.id, action: 'agency_payout.review', target: `agency_payout:${p.rows[0].id}`, after: { review }, detail: { agency: a.id, amount: total, usd: usdOf(total) } });
        notifyAdmins('Ajans ödemesi incelemeye alındı', `${a.name}: ${reviewText(review)}`.slice(0, 300), { payout: Number(p.rows[0].id) });
      }
      return { payout: { id: Number(p.rows[0].id), amount: total, usd: usdOf(total), status: 'pending', payTo: payToView(p.rows[0]) }, replay: false };
    });
  },

  /**
   * Ajans hak edişi → Jeton Noktası (owners, 6 Dec 2026: "yurt dışından ödeme yapacak durumda değiliz"): the owner
   * sends what the agency can be paid (closed periods, fines netted, as payouts/request claims it) to a Jeton Noktası
   * at once. Whole diamonds reach the bank as diamonds (no gift: it turns them into coins with Çevir, as a host's
   * sale, jeton.mjs sell-diamonds); the bank pays the agency their value in TL outside the app. Booked as a payout
   * paid at once (bank_id), so balances, the centre's lists and the money checks read it as any paid payout; a
   * fraction of a diamond left over stays payable (an 'adjustment' pair). Only the owner, not staff (owners' choice);
   * Ajans ayarları › payout_policy.bank_sale turns it off. The dollar/TL payout request stays as it was.
   */
  async 'POST /api/agency/payouts/bank'(req) {
    const b = await readJson(req);
    const r0 = ref(b.ref);
    const bankId = uuid(b.bank, 'Jeton Noktası');
    const agencyId = uuid(b.id, 'ajans');
    const ip = clientIp(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      // The bank's account before the agency's row (accounts before shared rows, as a gift locks them): a gift to the
      // bank writes an agency's ledger, whose key check waits on the agency row this route holds.
      const bank = (await c.query('SELECT id, name, role, deleted_at FROM users WHERE id = $1 FOR NO KEY UPDATE', [bankId])).rows[0];
      const a = await agencyRow(c, agencyId, true);
      if (a.owner_id !== x.u.id) throw await refusal(c, x.u.id, 'payouts.bank', 'agency', a.id, "Hak edişi Jeton Noktası'na yalnız ajansın sahibi aktarabilir");
      const same = await c.query('SELECT * FROM agency_payouts WHERE agency_id = $1 AND ref = $2', [a.id, r0]);
      if (same.rowCount) return { payout: bankPayoutView(same.rows[0], bank), replay: true };
      if (await isCrew(c, a.owner_id)) throw crewCash();
      if (x.s.payout_policy.bank_sale === false) throw new HttpError(403, "Ajans hak edişini Jeton Noktası'na aktarma şu an kapalı");
      const closed = a.status === 'closed';
      if (a.status !== 'approved' && !closed) throw new HttpError(403, 'Askıdaki ajans ödeme alamaz');
      if (!bank || bank.deleted_at || bank.role !== 'coins_bank') throw new HttpError(404, 'Jeton Noktası bulunamadı');
      if (bank.id === x.u.id) throw new HttpError(400, 'Kendi Jeton Noktası hesabına aktaramazsın');
      if (await blockedBetween(x.u.id, bank.id, c)) throw new HttpError(403, 'Bu Jeton Noktası ile işlem yapamazsın');
      await assertOwnerId(c, a.owner_id);
      // As a host's sale (jeton.mjs sell-diamonds): the owner may take money out, and the bank isn't banned (a banned
      // owner can't call at all: core.mjs auth).
      await assertCashOut(c, a.owner_id);
      if (await liveBan(c, bank.id)) throw new HttpError(403, 'Bu Jeton Noktası şu an işlem yapamıyor');
      if (await playMoneyOn(c)) throw new HttpError(409, "Bu sunucuda test jetonu var; ajans hak edişi Jeton Noktası'na aktarılamaz");
      // Ödeme güvenliği (finance-guard.mjs): this is money leaving at once, with nobody to look first.
      await assertPayoutsOpen(c, 'user');
      if ((await limitsOf(c, a.owner_id))?.blocked)
        throw Object.assign(new HttpError(403, "Hesabının nakde çevirme işlemleri güvenlik incelemesi için durduruldu. Hak edişin ajansında güvende; Destek'e yazabilirsin."), { extra: { code: 'payout_blocked' } });
      const open = await c.query("SELECT 1 FROM agency_payouts WHERE agency_id = $1 AND status IN ('pending', 'ready')", [a.id]);
      if (open.rowCount) throw new HttpError(409, 'Sonuçlanmamış bir ödeme talebin var: önce o sonuçlanmalı ya da iptal edilmeli');
      const { rows, exact } = await claimWhole(c, a, closed);
      const whole = Math.floor(exact / 1e4);
      if (whole <= 0) throw new HttpError(409, 'Aktarılabilir kazanç yok (dönem kapanınca aktarılabilir olur)');
      // At least Canlı ayarlar › sell_min_usd of diamonds, as a host's sale (catalog.mjs sellMinDiamonds; owners, 18 Dec
      // 2026); a closed agency sends what is left, any whole diamond.
      const s = live();
      if (!closed && whole < sellMinDiamonds(s)) throw new HttpError(409, sellMinText(s, 'aktarılabilir'));
      const valueTl = diamondValueTl(whole, s.payoutUsdTry, s.diamondsPerUsd);
      // Unusual (the agency's first payout, or many times its biggest): asked for as a payout instead, which staff look at.
      const review = [...((await limitsOf(c, a.owner_id))?.review ? [{ code: 'flagged', text: 'Ajans sahibinin hesabı incelemede' }] : []), ...(await agencyReviewOf(c, a.id, usdOf(whole)))];
      if (review.length)
        throw Object.assign(
          new HttpError(409, "Bu tutar güvenlik incelemesi gerektiriyor: hak edişi Jeton Noktası'na aktaramazsın. Ödeme talebi olarak iste; ekip inceleyip öder."),
          {
            extra: { code: 'under_review' },
            afterRollback: async (c2) => {
              await financeLog(c2, { actor: x.u.id, action: 'agency_payout.bank_refused', target: `agency:${a.id}`, detail: { amount: whole, bank: bank.id, review } });
              notifyAdmins("Ajans hak edişinin Jeton Noktası'na aktarımı durduruldu", `${a.name}: ${reviewText(review)}`.slice(0, 300), { agency: a.id });
            },
          },
        );
      const note = `Jeton Noktası'na aktarıldı: ${bank.name}`;
      const p = (
        await c.query(
          `INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, status, requested_by, paid_by, paid_at, pay_usd_try, pay_tl, note)
           VALUES ($1, $2, $3, $4, 'TRY', 'paid', $5, $5, now(), $6, $7, $8) RETURNING *`,
          [a.id, r0, whole, usdOf(whole), x.u.id, s.payoutUsdTry, valueTl, note],
        )
      ).rows[0];
      await c.query('UPDATE agency_ledger SET payout_id = $1 WHERE id = ANY($2::bigint[])', [p.id, rows.rows.map((l) => l.id)]);
      const rest = await keepFraction(c, a, rows, exact, whole, p.id, 'Jeton Noktası aktarımında küsurat: sonraki ödemeye kaldı');
      const saleRef = `agency-sale:${p.id}`;
      const transfer = Number(
        (
          await c.query(
            "INSERT INTO coin_transfers (kind, from_user, to_user, coins, diamonds, value_tl, actor, ip, ref, agency_id) VALUES ('diamond_sale', $1, $2, 0, $3, $4, $1, $5, $6, $7) RETURNING id",
            [x.u.id, bank.id, whole, valueTl, ip, saleRef, a.id],
          )
        ).rows[0].id,
      );
      await move(c, bank.id, 'diamond', whole, 'Ajans hak edişi: alınan elmas', `${saleRef}-in`, null, { channel: 'bozdurma', actor: x.u.id, detail: { transfer, agency: a.id, payout: Number(p.id), valueTl } });
      const paid = (await c.query('UPDATE agency_payouts SET bank_id = $2, transfer_id = $3 WHERE id = $1 RETURNING *', [p.id, bank.id, transfer])).rows[0];
      await c.query("INSERT INTO agency_payout_history (payout_id, from_status, to_status, actor_id, note) VALUES ($1, NULL, 'paid', $2, $3)", [p.id, x.u.id, note]);
      await audit(c, x.u.id, 'payout.bank', 'payout', p.id, { after: { amount: whole, bank: bank.id, transfer, valueTl, ...(rest > 0 && { rest: d4(rest / 1e4) }), ...(closed && { closedAgency: true }) } });
      await financeLog(c, { actor: x.u.id, action: 'agency_payout.bank', target: `agency_payout:${p.id}`, after: { status: 'paid', bank: bank.id, valueTl }, detail: { agency: a.id, amount: whole, payUsdTry: s.payoutUsdTry, diamondsPerUsd: s.diamondsPerUsd, transfer }, ip });
      await notice(c, a.id, 'payout', "Hak ediş Jeton Noktası'na aktarıldı", `${whole.toLocaleString('tr-TR')} elmas ${bank.name} hesabına geçti. Karşılığı ${tlText(valueTl)}; ödemeyi Jeton Noktası uygulama dışında yapar.`);
      // The bank hears of it too, once this is on record.
      afterCommit(c, () => diamondsArrivedNotice({ bank: bank.id, transfer, diamonds: whole, valueTl, agency: a.name }));
      return { payout: bankPayoutView(paid, bank), replay: false };
    });
  },

  /**
   * Ajans hak edişi → kendi hesabım (owners, 11 Dec 2026: "kendi hesabında elmas varsa tek çekim yapsın, 2 işlem
   * olmasın"): the owner moves what the agency can be paid (the claim payouts/bank takes) into their own diamonds at
   * once, then withdraws (or turns into coins: owners, "uygulama içerisinde kalır") with the rest of their diamonds.
   * Booked as a payout paid at once with no money sent (self_transfer), as a Jeton Noktası transfer: no panel payout
   * now; the withdrawal later goes to the panel as one. Only the owner; Ajans ayarları › payout_policy.self_transfer
   * turns it off. A fraction of a diamond stays payable.
   */
  async 'POST /api/agency/payouts/self'(req) {
    const b = await readJson(req);
    const r0 = ref(b.ref);
    const agencyId = uuid(b.id, 'ajans');
    return tx(async (c) => {
      const x = await ctx(c, req);
      // The owner's account before the agency's row (accounts before shared rows, as payouts/bank).
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [x.u.id]);
      const a = await agencyRow(c, agencyId, true);
      if (a.owner_id !== x.u.id) throw await refusal(c, x.u.id, 'payouts.self', 'agency', a.id, 'Hak edişi hesabına yalnız ajansın sahibi aktarabilir');
      const same = await c.query('SELECT * FROM agency_payouts WHERE agency_id = $1 AND ref = $2', [a.id, r0]);
      if (same.rowCount) return { payout: { id: Number(same.rows[0].id), amount: d4(same.rows[0].amount), status: same.rows[0].status }, replay: true };
      if (await isCrew(c, a.owner_id)) throw crewCash();
      if (x.s.payout_policy.self_transfer === false) throw new HttpError(403, 'Ajans hak edişini hesaba aktarma şu an kapalı');
      const closed = a.status === 'closed';
      if (a.status !== 'approved' && !closed) throw new HttpError(403, 'Askıdaki ajans ödeme alamaz');
      if (await playMoneyOn(c)) throw new HttpError(409, 'Bu sunucuda test jetonu var; ajans hak edişi hesaba aktarılamaz');
      const open = await c.query("SELECT 1 FROM agency_payouts WHERE agency_id = $1 AND status IN ('pending', 'ready')", [a.id]);
      if (open.rowCount) throw new HttpError(409, 'Sonuçlanmamış bir ödeme talebin var: önce o sonuçlanmalı ya da iptal edilmeli');
      const { rows, exact } = await claimWhole(c, a, closed);
      const whole = Math.floor(exact / 1e4);
      // No minimum: the withdrawal's own minimum applies when the money leaves.
      if (whole <= 0) throw new HttpError(409, 'Aktarılabilir kazanç yok (dönem kapanınca aktarılabilir olur)');
      const note = 'Ajans sahibinin hesabına aktarıldı';
      const p = (
        await c.query(
          `INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, status, requested_by, paid_by, paid_at, note, self_transfer)
           VALUES ($1, $2, $3, $4, 'TRY', 'paid', $5, $5, now(), $6, true) RETURNING *`,
          [a.id, r0, whole, usdOf(whole), x.u.id, note],
        )
      ).rows[0];
      await c.query('UPDATE agency_ledger SET payout_id = $1 WHERE id = ANY($2::bigint[])', [p.id, rows.rows.map((l) => l.id)]);
      const rest = await keepFraction(c, a, rows, exact, whole, p.id, 'Hesaba aktarımda küsurat: sonraki ödemeye kaldı');
      await move(c, x.u.id, 'diamond', whole, `Ajans hak edişi: ${a.name}`, `agency-self:${p.id}`, null, { actor: x.u.id, detail: { agency: a.id, payout: Number(p.id) } });
      await c.query("INSERT INTO agency_payout_history (payout_id, from_status, to_status, actor_id, note) VALUES ($1, NULL, 'paid', $2, $3)", [p.id, x.u.id, note]);
      await audit(c, x.u.id, 'payout.self', 'payout', p.id, { after: { amount: whole, ...(rest > 0 && { rest: d4(rest / 1e4) }), ...(closed && { closedAgency: true }) } });
      await financeLog(c, { actor: x.u.id, action: 'agency_payout.self', target: `agency_payout:${p.id}`, after: { status: 'paid', self: true }, detail: { agency: a.id, amount: whole } });
      await notice(c, a.id, 'payout', 'Hak ediş hesabına aktarıldı', `${whole.toLocaleString('tr-TR')} elmas ajans sahibinin hesabına geçti; Gelir'den çekilebilir ya da jetona çevrilebilir.`);
      return { payout: { id: Number(p.id), amount: whole, status: 'paid', self: true }, replay: false };
    });
  },

  async 'POST /api/agency/payouts/cancel'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'));
      await payoutAgency(c, x, a, (a) => actIn(c, x, a, 'payouts.request'));
      const p = await c.query("SELECT * FROM agency_payouts WHERE id = $1 AND agency_id = $2 AND status = 'pending' FOR UPDATE", [b.payoutId, a.id]);
      if (!p.rowCount) throw new HttpError(404, 'İptal edilebilir talep bulunamadı');
      await payoutStep(c, p.rows[0], 'cancelled', x.u.id, 'Ajans iptal etti');
      return { status: 'cancelled' };
    });
  },

  // --- Transfers ---
  async 'GET /api/agency/transfers'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'), 'streamers.view');
    // Streamer moves only: an old request about the agency itself would show a referrer what is inside another agency.
    const r = await db.query("SELECT * FROM agency_transfers WHERE kind IN ('streamer_move', 'streamer_leave') AND $1 IN (from_agency_id, to_agency_id) ORDER BY status = 'pending' DESC, id DESC LIMIT 100", [a.id]);
    const names = await namesFor(db, r.rows);
    return { transfers: r.rows.map((t) => ({ ...transferView(t, names), myParty: t.needs.filter((p) => (p === 'from' && t.from_agency_id === a.id) || (p === 'to' && t.to_agency_id === a.id)) })), names };
  },

  async 'POST /api/agency/transfers/approve'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'));
      await actIn(c, x, a, 'transfers.manage');
      const t = (await c.query('SELECT * FROM agency_transfers WHERE id = $1 FOR UPDATE', [b.transferId])).rows[0];
      if (!t) throw new HttpError(404, 'Talep bulunamadı');
      const party = t.from_agency_id === a.id && t.needs.includes('from') ? 'from' : t.to_agency_id === a.id && t.needs.includes('to') ? 'to' : null;
      if (!party) throw new HttpError(403, 'Bu talep ajansının kararını beklemiyor');
      if (b.approve !== true) {
        await rejectTransfer(c, t, x.u.id, await said(opt(b.note, 300, 'Not'), x, 'agency.transfer_decide'));
        return { transfer: transferView(t, await namesFor(c, [t])) };
      }
      const extra = {};
      if (party === 'from' && t.kind === 'streamer_move') {
        const paid = Number(t.fee) > 0;
        const mode = b.mode ?? (paid ? 'paid' : 'free');
        if (!['free', 'paid'].includes(mode)) bad('Geçersiz transfer türü');
        if (mode === 'paid' && !paid) bad('Bu transfer kurala göre ücretsiz');
        if (mode === 'free' && paid && !x.s.transfer_policy.owner_choice) throw new HttpError(403, 'Ücretsiz bırakma kapalı');
        extra.mode = mode;
        if (mode === 'free') extra.fee = 0;
      }
      await approveTransfer(c, t, party, x.u.id, extra);
      return { transfer: transferView(t, await namesFor(c, [t])) };
    });
  },

  async 'POST /api/agency/appeal'(req) {
    const b = await readJson(req);
    return tx(async (c) => {
      const x = await ctx(c, req);
      const a = await agencyRow(c, uuid(b.id, 'ajans'));
      if (!x.acc.agency.has(a.id)) throw new HttpError(403, 'Yalnızca kendi ajansın için itiraz edebilirsin');
      if (!['tier', 'commission', 'transfer', 'other'].includes(b.subject)) bad('Geçersiz konu');
      const r = await c.query('INSERT INTO agency_appeals (agency_id, subject, body, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [a.id, b.subject, text(b.body, 5, 1000, 'Açıklama'), x.u.id]);
      await audit(c, x.u.id, 'appeal.open', 'agency', a.id, { after: { appeal: Number(r.rows[0].id), subject: b.subject } });
      return { appeal: { id: Number(r.rows[0].id), status: 'open' } };
    });
  },

  async 'GET /api/agency/notices'(req, url) {
    const x = await ctx(db, req);
    const a = await agencyFor(db, x, url.searchParams.get('id'));
    if (!x.acc.agency.has(a.id)) throw new HttpError(403, 'Yalnızca kendi ajansının bildirimleri');
    const r = await db.query('SELECT id, kind, title, body, created_at FROM agency_notices WHERE agency_id = $1 ORDER BY id DESC LIMIT 100', [a.id]);
    return { notices: r.rows.map((x) => ({ id: Number(x.id), kind: x.kind, title: x.title, body: x.body, createdAt: x.created_at })) };
  },
};

/**
 * A new agency row (draft or pending) with a unique invite code. With `screen` (the applicant, for an
 * application from the app; staff tools pass none) the name, country and region, which other people see, are
 * checked for contact details (contact-filter.mjs). The contact fields and the description go to reviewers only.
 */
export async function insertAgency(c, b, { parent, owner, actor, status, pendingWith, bd = null, screen = null }) {
  const name = text(b.name, 2, 60, 'Ajans adı');
  const country = opt(b.country, 60, 'Ülke');
  const region = opt(b.region, 60, 'Bölge');
  if (screen) for (const [v, field] of [[name, 'name'], [country, 'country'], [region, 'region']]) await assertClean(v, screen, `agency.${field}`, field);
  // An agency's owner can't be an assistant of another one named from outside it (owners, 15 Dec 2026).
  if (owner) {
    const asst = await c.query('SELECT g.name FROM agency_assistants x JOIN agencies g ON g.id = x.agency_id WHERE x.user_id = $1 AND x.outside AND x.accepted_at IS NOT NULL AND x.ended_at IS NULL', [owner]);
    if (asst.rowCount) throw new HttpError(409, `Bu hesap şu an ${asst.rows[0].name} ajansının asistanı. Ajans kurmak için önce asistanlığın bitmeli: ajans sahibinden çıkarma isteği iste ya da destekle görüş.`);
  }
  for (let i = 0; i < 5; i++) {
    try {
      await c.query('SAVEPOINT ins');
      const r = await c.query(
        `INSERT INTO agencies (code, name, parent_id, level, owner_id, status, pending_with, country, region, contact_name, contact_phone, contact_email, expected_streamers, description, acquired_by_bd, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
        [
          await freeJoinCode(c),
          name,
          parent?.id ?? null,
          parent ? 2 : 1, // 2 = referred, however long the chain behind the referrer
          owner,
          status,
          pendingWith,
          country,
          region,
          opt(b.contactName, 60, 'Yetkili'),
          opt(b.contactPhone, 30, 'Telefon'),
          opt(b.contactEmail, 120, 'E-posta'),
          Number.isSafeInteger(b.expectedStreamers) && b.expectedStreamers >= 0 && b.expectedStreamers <= 100000 ? b.expectedStreamers : 0,
          opt(b.description, 1000, 'Açıklama'),
          bd,
          actor,
        ],
      );
      await c.query('RELEASE SAVEPOINT ins');
      await c.query('INSERT INTO agency_status_history (agency_id, from_status, to_status, actor_id, note) VALUES ($1, NULL, $2, $3, $4)', [r.rows[0].id, status, actor, 'Başvuru']);
      await audit(c, actor, 'agency.create', 'agency', r.rows[0].id, { after: { name, parent: parent?.id ?? null, owner, status } });
      return r.rows[0];
    } catch (e) {
      await c.query('ROLLBACK TO SAVEPOINT ins');
      if (e.code === '23503') throw new HttpError(404, 'Yönetici bulunamadı');
      if (e.code !== '23505') throw e;
      if (e.constraint === 'agencies_open_name') throw new HttpError(409, 'Bu adla açık bir ajans var');
      if (e.constraint === 'agencies_open_owner') throw new HttpError(409, 'Bu kişi zaten bir ajansın yöneticisi');
    }
  }
  throw new HttpError(500, 'Ajans kodu üretilemedi');
}
