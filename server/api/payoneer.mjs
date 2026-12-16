// Payoneer ile ödeme (owners 16 Dec 2026, docs/PAYONEER.md): a person links a Payoneer account once; staff send a
// started withdrawal, or an approved agency payout, to it through Payoneer Mass Payout; Payoneer's answer marks it paid.
//
//   GET  /api/payoneer                  → { on, sandbox, payee: null | { status, linkedAt, checkedAt } }
//   POST /api/payoneer/link  { existing? } → { url, payee }   Payoneer's registration (or "connect my account") page
//   POST /api/payoneer/refresh          → like GET, after asking Payoneer about a link not active yet
//   GET  /api/payoneer/return           (index.mjs) the page Payoneer sends the person back to
//   GET|POST /api/payoneer/notify?k=…   Payoneer's notifications: only a nudge, every status is asked again
//   GET  /api/admin/payoneer                                          (admin) → the link, the balance, recent transfers
//   POST /api/admin/withdrawals/payoneer      { id, action }          (admin) send | check | cancel
//   POST /api/admin/agency/payouts/payoneer   { payoutId, action }    (agencies.payouts.pay) send | check | cancel
//
// Who and when, as by hand (withdraw.mjs, agency-admin.mjs): a withdrawal is sent only once started (Ödemeye başla:
// the rate fixed, the person checked), an agency payout only once approved; with the two-person rule its starter
// (approver) doesn't send it. Every guard of Ödendi runs again (finance-guard.mjs: breaker, account block, own books)
// and the sender's name goes into the finance log. The request's USD goes, from the program's Payoneer balance.
//
// Never twice: a transfer row is written and committed (status sending) before Payoneer is asked; one request has at
// most one transfer on its way or paid (a unique index); Payoneer knows it by our client_ref and refuses a second
// payout with the same one. No answer (a timeout) leaves it sending: its status is asked later, and only a transfer
// Payoneer has never heard of after LOST_MS turns failed, which lets staff send it again (a new client_ref).
// Only Payoneer's own status of the transfer marks a request paid (applyState), never a notification's body.
// Failed or cancelled: no money left, the request stays started; staff send it again or reject it.
//
// Test and real money apart: PAYONEER_ENV=sandbox (Payoneer's test environment) only on a server with test coins,
// live only on a real-money one. On the test server a withdrawal can be sent without being started (it can't be:
// test coins are never paid); its "paid" is a trial (deneme): the request is not marked paid, staff reject it.
import crypto from 'node:crypto';

import { HttpError, auth, clientIp, db, env, int, limit, ownUrl, publicNoOf, readJson, readRaw, same, tx } from './core.mjs';
// agency-admin.mjs and agency.mjs are loaded when an agency payout is touched, not with this module: withdraw.mjs imports
// this one, and a static import would pull the room and LiveKit modules into whatever imports withdraw.mjs (tests import
// validIban, and live.mjs refuses to load without LiveKit keys).
const agencyAdmin = () => import('./agency-admin.mjs');
/** agency.mjs's refusal for a payout of test-coin earnings, loaded the same way (agency.mjs pulls the room modules). */
const playPayout = async () => (await import('./agency.mjs')).PLAY_PAYOUT;
import { needPlatform, settingsAt } from './agency-lib.mjs';
import { assertAccountVerified, assertAgencyPayoutVerified, assertPayoutsOpen, limitsOf, notifyAdmins } from './finance-guard.mjs';
import { financeLog } from './finance-log.mjs';
import { live } from './live-settings.mjs';
import { ownAccounts, panelDetail } from './panel.mjs';
import { PAYOUT_CURRENCY, PayoneerError, cancelPayout, payeeStatus, payoneerConfig, payoutStatus, programBalance, registrationLink, submitPayout } from './payoneer-api.mjs';
import { systemNotice } from './system-notices.mjs';
import { PLAY_MONEY, everHadPlayMoney } from './wallet.mjs';
import { admin, lockRequest, notOwnRequest, settleWithdrawal, tellPaid, twoPersonOn, view as withdrawalView } from './withdraw.mjs';

const CFG = payoneerConfig();
/** A transfer still "sending" that Payoneer has never heard of after this long was never made. */
const LOST_MS = /^\d{1,9}$/.test(env.PAYONEER_LOST_MS ?? '') ? Number(env.PAYONEER_LOST_MS) : 15 * 60_000;
/** A person's link is asked about at most this often from the app. */
const REFRESH_MS = 20_000;
export const RETURN_PATH = '/api/payoneer/return';
const OPEN = ['sending', 'pending'];
const PAYEE_ID = /^[A-Za-z0-9]{8,40}$/;
const CLIENT_REF = /^[A-Za-z0-9-]{6,50}$/;

/** Our payee id at Payoneer: random, never the account's id. */
const newPayeeId = () => `sc${crypto.randomBytes(12).toString('hex')}`;
/** A transfer's reference at Payoneer: the request, the attempt and a random part (ids start again after a wipe). */
const clientRef = (kind, id, attempt) => `sc-${kind === 'withdrawal' ? 'wd' : 'ap'}${id}-${attempt}-${crypto.randomBytes(5).toString('hex')}`;

const fail = (status, message, code, extra = {}) => Object.assign(new HttpError(status, message), { extra: { code, ...extra } });

// Whether the database ever held test coins only changes once (never back): read at most once a minute.
let play = { at: 0, value: false };
async function playMoney(q) {
  if (PLAY_MONEY) return true;
  if (play.value || Date.now() - play.at < 60_000) return play.value;
  play = { at: Date.now(), value: await everHadPlayMoney(q) };
  return play.value;
}

/**
 * Why Payoneer can't be used now, in staff's words, or null: keys missing, switched off, or the environment not the
 * server's money (sandbox keys need test coins, live keys real money).
 */
async function blocker(q) {
  if (!CFG) return 'Payoneer anahtarları girilmemiş (PAYONEER_PROGRAM_ID, PAYONEER_CLIENT_ID, PAYONEER_CLIENT_SECRET).';
  if (!live().payoneerOn) return 'Canlı ayarlar › Payoneer ile ödeme kapalı.';
  const test = await playMoney(q);
  if (CFG.sandbox && !test) return 'Payoneer deneme anahtarları (PAYONEER_ENV=sandbox) gerçek paralı sunucuda kullanılmaz; gerçek anahtarlar ve PAYONEER_ENV=live gerekli.';
  if (!CFG.sandbox && test) return 'Bu sunucuda test jetonu var; gerçek Payoneer anahtarlarıyla ödeme yapılmaz. Denemek için PAYONEER_ENV=sandbox kullanın.';
  return null;
}
const offCode = () => (CFG && live().payoneerOn ? 'payoneer_env' : 'payoneer_off');

const payeeView = (p) => (p ? { status: p.status, linkedAt: p.link_at ?? null, checkedAt: p.checked_at ?? null } : null);
const payeeOf = async (q, userId) => (CFG ? ((await q.query('SELECT * FROM payoneer_payees WHERE user_id = $1 AND env = $2', [userId, CFG.env])).rows[0] ?? null) : null);

/** What the app shows: whether Payoneer is offered and this person's link (GET /api/payoneer, wallet/withdrawals). */
export async function payoneerState(q, userId) {
  if (await blocker(q)) return { on: false, sandbox: false, payee: null };
  return { on: true, sandbox: CFG.sandbox, payee: payeeView(await payeeOf(q, userId)) };
}

/** A new Payoneer withdrawal's payee (withdraw.mjs): Payoneer on and the person's link active, else 409 payoneer_not_ready. */
export async function readyPayee(c, userId) {
  const why = await blocker(c);
  if (why) throw fail(409, 'Payoneer ile ödeme şu an kullanılamıyor; başka bir ödeme yöntemi seç.', 'payoneer_not_ready');
  const p = await payeeOf(c, userId);
  if (p?.status !== 'active') throw fail(409, 'Önce Payoneer hesabını bağla; Payoneer onayladıktan sonra Payoneer ile çekebilirsin.', 'payoneer_not_ready', { payee: payeeView(p) });
  return p;
}

/** Asks Payoneer about a person's link and writes what it said; a newly active one is told to its owner. */
async function refreshPayee(p) {
  const st = await payeeStatus(CFG, p.payee_id);
  const r = await db.query(
    `UPDATE payoneer_payees SET status = $3, status_text = $4, checked_at = now(), updated_at = CASE WHEN status = $3 THEN updated_at ELSE now() END
      WHERE user_id = $1 AND env = $2 AND payee_id = $5 RETURNING *`,
    [p.user_id, p.env, st.state, st.text ? String(st.text).slice(0, 200) : null, p.payee_id],
  );
  const now = r.rows[0];
  if (now && now.status === 'active' && p.status !== 'active')
    await systemNotice({
      target: p.user_id,
      category: 'withdrawal',
      ref: `payoneer-active:${p.payee_id}`,
      title: 'Payoneer hesabın bağlandı',
      body: 'Payoneer hesabın onaylandı. Para Çek ekranında Payoneer’i seçip çekim isteyebilirsin.',
      link: '/yayinci/cek',
    });
  return now ?? p;
}

/** The request's payee, from its account ("Payoneer · <payee id>"). */
const requestPayee = (w) => /^Payoneer · ([A-Za-z0-9]{8,40})$/.exec(String(w.account ?? ''))?.[1] ?? null;

/**
 * Refuses a decision by hand on a request whose Payoneer transfer is on its way, or was paid by Payoneer for real
 * (decide, agency decide): 409 payoneer_open. A trial's (sandbox) paid transfer doesn't stop a rejection.
 */
export async function assertNoOpenPayoneer(c, kind, id) {
  const col = kind === 'withdrawal' ? 'withdrawal_id' : 'agency_payout_id';
  const r = await c.query(`SELECT status FROM payoneer_payouts WHERE ${col} = $1 AND (status IN ('sending', 'pending') OR (status = 'paid' AND NOT sandbox)) LIMIT 1`, [id]);
  if (r.rowCount)
    throw fail(
      409,
      r.rows[0].status === 'paid'
        ? 'Payoneer bu ödemeyi yaptı; talep birazdan kendiliğinden ödendi olur. Elle işlem yapma.'
        : "Bu ödeme Payoneer ile gönderildi ve henüz sonuçlanmadı. Payoneer'in yanıtını bekle ya da Payoneer'de iptal et; elle işaretleme.",
      'payoneer_open',
    );
}

/** A transfer as the panel shows it (sentBy: the sender's name, when joined). */
export const payoutView = (p) =>
  p
    ? {
        id: Number(p.id),
        status: p.status,
        payoneerStatus: p.payoneer_status ?? null,
        reason: p.reason ?? null,
        sandbox: p.sandbox,
        attempt: p.attempt,
        clientRef: p.client_ref,
        amount: Number(p.amount),
        currency: p.currency,
        sentAt: p.sent_at,
        sentBy: p.sent_by_name ?? null,
        doneAt: p.done_at ?? null,
        cancellable: p.status === 'pending',
        checkable: OPEN.includes(p.status),
      }
    : null;

/** The newest transfer of each request (kind's column), with the sender's name. */
async function latestOf(q, col, ids) {
  if (!ids.length) return new Map();
  const r = await q.query(
    `SELECT DISTINCT ON (p.${col}) p.*, u.name AS sent_by_name FROM payoneer_payouts p LEFT JOIN users u ON u.id = p.sent_by
      WHERE p.${col} = ANY($1::bigint[]) ORDER BY p.${col}, p.attempt DESC`,
    [ids],
  );
  return new Map(r.rows.map((p) => [Number(p[col]), p]));
}
const busyOf = (p) => !!p && (OPEN.includes(p.status) || (p.status === 'paid' && !p.sandbox));

/**
 * The admin list's Payoneer part of requests to Payoneer (withdraw.mjs): id → { busy, view }. view: the link of the
 * payee the request names, the newest transfer, whether `adminId` can send it now (why not), a trial.
 */
export async function payoneerOfWithdrawals(q, rows, adminId) {
  const out = new Map();
  if (!rows.length) return out;
  const why = await blocker(q);
  const latest = await latestOf(q, 'withdrawal_id', rows.map((w) => Number(w.id)));
  const payees = new Map();
  const ids = [...new Set(rows.map(requestPayee).filter(Boolean))];
  if (ids.length) for (const p of (await q.query('SELECT payee_id, status, env, user_id FROM payoneer_payees WHERE payee_id = ANY($1::text[])', [ids])).rows) payees.set(p.payee_id, p);
  const test = await playMoney(q);
  const twoPerson = twoPersonOn();
  for (const w of rows) {
    const p = latest.get(Number(w.id)) ?? null;
    const payee = payees.get(requestPayee(w)) ?? null;
    const deneme = !!CFG?.sandbox;
    let not = null;
    if (w.status !== 'pending') not = 'Talep sonuçlandı.';
    else if (busyOf(p) || p?.status === 'paid') not = p.status === 'paid' ? (p.sandbox ? 'Deneme ödemesi tamamlandı; talep ödenmiş sayılmaz, Reddet ile elmasları geri ver.' : 'Payoneer ödedi.') : 'Payoneer ödemesi sürüyor.';
    else if (why) not = why;
    else if (!payee || payee.user_id !== w.user_id || payee.env !== CFG.env || payee.status !== 'active') not = 'Kişinin Payoneer bağlantısı etkin değil.';
    else if (!deneme && (w.play || test)) not = 'Bu sunucuda test jetonu var; çekim ödenemez.';
    else if (!deneme && !w.processing_at) not = 'Önce Ödemeye başla.';
    else if (!deneme && twoPerson && w.processing_by === adminId) not = 'İki kişili onay: talebi ödemeye alan değil, başka bir yetkili göndersin.';
    out.set(Number(w.id), {
      busy: busyOf(p),
      view: { payee: payee ? { status: payee.status } : null, payout: payoutView(p), sendable: !not, why: not, deneme },
    });
  }
  return out;
}

/** The agency payouts list's Payoneer part (agency-admin.mjs): id → { payee, payout, sendable, why }, none when unused. */
export async function agencyPayoneer(q, rows, x) {
  const out = new Map();
  const latest = await latestOf(q, 'agency_payout_id', rows.map((p) => Number(p.id)));
  if (!CFG && !latest.size) return out;
  const why = await blocker(q);
  const owners = new Map();
  const agencyIds = [...new Set(rows.filter((p) => p.status === 'ready').map((p) => p.agency_id))];
  if (CFG && agencyIds.length)
    for (const o of (
      await q.query('SELECT a.id, e.status FROM agencies a LEFT JOIN payoneer_payees e ON e.user_id = a.owner_id AND e.env = $2 WHERE a.id = ANY($1::uuid[])', [agencyIds, CFG.env])
    ).rows)
      owners.set(o.id, o.status ? { status: o.status } : null);
  for (const p of rows) {
    const t = latest.get(Number(p.id)) ?? null;
    if (p.status !== 'ready' && !t) continue;
    const payee = owners.get(p.agency_id) ?? null;
    let not = null;
    if (p.status !== 'ready') not = 'Ödeme onaylı (hazır) değil.';
    else if (busyOf(t)) not = 'Payoneer ödemesi sürüyor.';
    else if (p.bank_id || p.self_transfer) not = 'Bu ödeme Payoneer’e gönderilmez.';
    else if (why) not = why;
    else if (await playMoney(q)) not = await playPayout();
    else if (payee?.status !== 'active') not = 'Ajans sahibinin Payoneer bağlantısı etkin değil.';
    else if (x.s.payout_policy.two_person && p.approved_by === x.u.id) not = 'İki kişili onay: onaylayan değil, başka bir yetkili göndersin.';
    // deneme: always false here (agency payouts are never paid on a test server); the same shape as a withdrawal's.
    out.set(Number(p.id), { payee, payout: payoutView(t), sendable: !not, why: not, deneme: false });
  }
  return out;
}

/**
 * Asks Payoneer to pay a transfer row already committed as sending, and writes what it answered: taken (pending),
 * refused (failed, Payoneer's reason) or no answer (stays sending; its status is asked later). Returns the row.
 */
async function submit(row) {
  try {
    await submitPayout(CFG, { clientRef: row.client_ref, payeeId: row.payee_id, amount: row.amount, description: 'Similar Club payout' });
    await db.query("UPDATE payoneer_payouts SET status = 'pending', checked_at = now() WHERE id = $1 AND status = 'sending'", [row.id]);
  } catch (e) {
    if (!(e instanceof PayoneerError)) throw e;
    if (e.sure) return applyState(row.id, { state: 'failed', text: null, reason: e.message });
    await db.query("UPDATE payoneer_payouts SET reason = $2, checked_at = now() WHERE id = $1 AND status = 'sending'", [row.id, `${e.message}. Durumu birazdan kendiliğinden yenilenir; yeniden gönderme.`.slice(0, 300)]);
  }
  return rowOf(row.id);
}
const rowOf = async (id) => (await db.query('SELECT p.*, u.name AS sent_by_name FROM payoneer_payouts p LEFT JOIN users u ON u.id = p.sent_by WHERE p.id = $1', [id])).rows[0] ?? null;

const TARGET = { withdrawal: 'withdrawal', agency: 'agency_payout' };
const audit = (c, actor, action, target, detail, ip) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, JSON.stringify(detail), ip]);

/**
 * Writes Payoneer's status of a transfer (st: payoneer-api.mjs payoutStatus, or a refusal) in one transaction, the
 * request locked first (the same order as staff's decisions). Paid for real: the request is marked paid as by Ödendi,
 * by the staffer who sent it; a trial's paid is only recorded. Failed or cancelled: the request stays started. A
 * transfer no longer open is left as it is (a late or repeated answer changes nothing). Returns the row.
 */
export async function applyState(id, st) {
  const pre = (await db.query('SELECT kind, withdrawal_id, agency_payout_id, status FROM payoneer_payouts WHERE id = $1', [id])).rows[0];
  if (!pre) return null;
  if (!OPEN.includes(pre.status)) return rowOf(id);
  const after = {};
  await tx(async (c) => {
    const w = pre.kind === 'withdrawal' ? await lockRequest(c, pre.withdrawal_id) : null;
    const ap = pre.kind === 'agency' ? (await c.query('SELECT * FROM agency_payouts WHERE id = $1 FOR UPDATE', [pre.agency_payout_id])).rows[0] : null;
    const p = (await c.query('SELECT * FROM payoneer_payouts WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!OPEN.includes(p.status)) return;
    let next = st.state;
    // Never heard of: only a sending one past LOST_MS was never made; a pending one Payoneer took stays (it is asked again).
    if (next === 'missing') next = p.status === 'sending' && Date.now() - new Date(p.sent_at).getTime() >= LOST_MS ? 'failed' : null;
    const text = st.text ? String(st.text).slice(0, 200) : p.payoneer_status;
    if (next === null || next === 'pending') {
      await c.query('UPDATE payoneer_payouts SET status = $2, payoneer_status = $3, checked_at = now() WHERE id = $1', [id, next === 'pending' ? 'pending' : p.status, text]);
      return;
    }
    const reason = (st.reason || (st.state === 'missing' ? "Payoneer'e ulaşmadı; para gönderilmedi, yeniden gönderilebilir." : next === 'paid' ? null : p.reason)) ?? null;
    await c.query('UPDATE payoneer_payouts SET status = $2, payoneer_status = $3, reason = $4, checked_at = now(), done_at = now() WHERE id = $1', [id, next, text, reason ? String(reason).slice(0, 300) : null]);
    const target = `${TARGET[p.kind]}:${p.kind === 'withdrawal' ? p.withdrawal_id : p.agency_payout_id}`;
    const panel = p.sent_panel ?? {};
    const extra = { payoneer: p.client_ref, sandbox: p.sandbox };
    if (next === 'paid' && !p.sandbox) {
      if (w?.status === 'pending') after.paid = await settleWithdrawal(c, w, { actor: p.sent_by, panel, note: `Payoneer ile ödendi (${p.client_ref})`.slice(0, 300), extra });
      else if (ap?.status === 'ready') await (await agencyAdmin()).settleAgencyPayout(c, ap, { actor: p.sent_by, panel, paymentRef: `Payoneer ${p.client_ref}`, note: 'Payoneer ile ödendi', extra });
      else after.alert = `Payoneer ${Number(p.amount)} ${p.currency} ödedi ama talep artık açık değil (${target}). Kayıtları kontrol edin.`;
    }
    if (next !== 'paid') after.alert = `${p.kind === 'withdrawal' ? 'Çekim talebi' : 'Ajans ödemesi'} ${p.kind === 'withdrawal' ? p.withdrawal_id : p.agency_payout_id}: Payoneer ödemesi ${next === 'cancelled' ? 'iptal edildi' : 'başarısız'}${reason ? ` (${reason})` : ''}. Para gönderilmedi; yeniden gönderin ya da reddedin.`;
    await financeLog(c, {
      actor: p.sent_by,
      action: `${TARGET[p.kind]}.payoneer_${next}`,
      target,
      before: { status: p.status },
      after: { status: next },
      detail: { clientRef: p.client_ref, amount: Number(p.amount), currency: p.currency, sandbox: p.sandbox, payoneerStatus: text ?? null, reason },
    });
  });
  if (after.paid) tellPaid(after.paid);
  if (after.alert) notifyAdmins('Payoneer ödemesi', after.alert.slice(0, 300), { payoneer: Number(id) });
  return rowOf(id);
}

/** Asks Payoneer for a transfer's status and writes it. */
async function check(p) {
  if (!OPEN.includes(p.status)) return rowOf(p.id);
  if (!CFG || CFG.sandbox !== p.sandbox) throw fail(409, `Bu ödeme Payoneer ${p.sandbox ? 'deneme' : 'gerçek'} ortamında; şimdiki anahtarlarla sorulamaz.`, 'payoneer_env');
  let st;
  try {
    st = await payoutStatus(CFG, p.client_ref);
  } catch (e) {
    if (e instanceof PayoneerError) throw fail(502, e.message, 'payoneer_error');
    throw e;
  }
  return applyState(p.id, st);
}

/** Asks Payoneer to cancel a transfer it hasn't paid; only Payoneer's status afterwards marks it cancelled. */
async function cancel(p, actor, ip) {
  if (p?.status !== 'pending') throw fail(409, 'İptal edilecek bir Payoneer ödemesi yok (yalnız Payoneer’de işlenmekte olan iptal edilir).', 'payoneer_not_cancellable');
  if (!CFG || CFG.sandbox !== p.sandbox) throw fail(409, `Bu ödeme Payoneer ${p.sandbox ? 'deneme' : 'gerçek'} ortamında; şimdiki anahtarlarla iptal edilemez.`, 'payoneer_env');
  try {
    await cancelPayout(CFG, p.client_ref);
  } catch (e) {
    if (e instanceof PayoneerError) throw fail(e.sure ? 409 : 502, e.message, 'payoneer_error');
    throw e;
  }
  await tx(async (c) => {
    await audit(c, actor.id, `${TARGET[p.kind]}.payoneer_cancel`, p.user_id, { clientRef: p.client_ref, amount: Number(p.amount), ...panelDetail(actor) }, ip);
  });
  return check(p).catch(() => rowOf(p.id));
}

/** The newest transfer of a request, or null. */
const latest = async (kind, id) => (await latestOf(db, kind === 'withdrawal' ? 'withdrawal_id' : 'agency_payout_id', [id])).get(id) ?? null;

/** Writes a new transfer (sending) for a request whose checks passed, in the caller's transaction. */
async function newTransfer(c, { kind, id, userId, payeeId, amount, actor }) {
  const col = kind === 'withdrawal' ? 'withdrawal_id' : 'agency_payout_id';
  const open = (await c.query(`SELECT status FROM payoneer_payouts WHERE ${col} = $1 AND status IN ('sending', 'pending', 'paid') LIMIT 1`, [id])).rows[0];
  if (open) throw fail(409, open.status === 'paid' ? 'Payoneer bu ödemeyi zaten yaptı.' : 'Bu ödeme Payoneer ile gönderildi ve henüz sonuçlanmadı; ikinci kez gönderme.', 'payoneer_open');
  const attempt = Number((await c.query(`SELECT coalesce(max(attempt), 0) + 1 AS n FROM payoneer_payouts WHERE ${col} = $1`, [id])).rows[0].n);
  const r = await c.query(
    `INSERT INTO payoneer_payouts (kind, ${col}, attempt, client_ref, user_id, payee_id, sandbox, amount, currency, status, sent_by, sent_panel)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'sending', $10, $11) RETURNING *`,
    [kind, id, attempt, clientRef(kind, id, attempt), userId, payeeId, CFG.sandbox, amount, PAYOUT_CURRENCY, actor.id, JSON.stringify(panelDetail(actor))],
  );
  return r.rows[0];
}

/** Staff send a withdrawal to Payoneer: the checks of Ödendi, then the transfer (committed), then Payoneer is asked. */
async function sendWithdrawal(a, id, ip) {
  const row = await tx(async (c) => {
    const w = await lockRequest(c, id);
    notOwnRequest(a, w);
    if (w.status !== 'pending') throw new HttpError(409, 'Bu talep zaten sonuçlandı');
    if (w.method !== 'payoneer') throw fail(409, 'Bu talep Payoneer’e istenmedi; kişinin yazdığı hesaba elle ödenir.', 'not_payoneer');
    const why = await blocker(c);
    if (why) throw fail(409, why, offCode());
    // On the test server (sandbox) a trial: the request can't be started (test coins), nothing real moves.
    if (!CFG.sandbox) {
      if (PLAY_MONEY || w.play || (await everHadPlayMoney(c))) throw fail(409, 'Bu sunucuda test jetonu var; çekim ödenemez, yalnızca reddedilebilir', 'play_money');
      if (!w.processing_at) throw fail(409, 'Önce talebi Ödemeye başla ile kilitle; Payoneer ile ondan sonra gönderilir.', 'not_started');
      if (twoPersonOn() && w.processing_by === a.id) throw fail(409, 'Bu talebi sen ödemeye aldın; Payoneer ile başka bir yetkili göndersin (iki kişili onay).', 'same_actor');
      await assertPayoutsOpen(c);
      if ((await limitsOf(c, w.user_id))?.blocked) throw fail(409, 'Bu hesabın nakde çevirmesi durduruldu (Ödeme güvenliği › Hesap limitleri). Para gönderme; önce inceleyip hesabı açın.', 'payout_blocked');
      await assertAccountVerified(c, w.user_id, `çekim talebi ${id}`);
    }
    const payeeId = requestPayee(w);
    const payee = payeeId ? (await c.query('SELECT * FROM payoneer_payees WHERE payee_id = $1', [payeeId])).rows[0] : null;
    if (!payee || payee.user_id !== w.user_id || payee.env !== CFG.env || payee.status !== 'active')
      throw fail(409, 'Kişinin Payoneer bağlantısı etkin değil (ya da talepten sonra değişti). Talebi reddet; kişi bağlantısını yenileyip yeniden istesin.', 'payoneer_not_ready');
    const t = await newTransfer(c, { kind: 'withdrawal', id, userId: w.user_id, payeeId, amount: Number(w.usd), actor: a });
    const detail = { clientRef: t.client_ref, attempt: t.attempt, amount: Number(t.amount), currency: t.currency, sandbox: t.sandbox, startedBy: w.processing_by ?? null, ...panelDetail(a) };
    await financeLog(c, { actor: a.id, action: 'withdrawal.payoneer_send', target: `withdrawal:${id}`, after: { status: 'sending' }, detail: { user: w.user_id, ...detail }, ip });
    await audit(c, a.id, 'withdrawal.payoneer_send', w.user_id, { withdrawal: id, ...detail }, ip);
    return t;
  });
  return submit(row);
}

/** Staff send an approved agency payout to its owner's Payoneer: the checks of decide › pay, then as a withdrawal. */
async function sendAgency(req, pid, ip) {
  const { center, closedDebtOf, notOwnAgency, ownerBan } = await agencyAdmin();
  const row = await tx(async (c) => {
    const x = await center(c, req);
    await needPlatform(c, x.acc, 'agencies.payouts.pay', String(pid));
    const p = (await c.query('SELECT * FROM agency_payouts WHERE id = $1 FOR UPDATE', [pid])).rows[0];
    if (!p) throw new HttpError(404, 'Ödeme talebi bulunamadı');
    if (x.acc.agency.has(p.agency_id) || p.requested_by === x.u.id) throw new HttpError(403, 'Kendi ajansının veya kendi talebinin ödemesine karar veremezsin');
    if (ownAccounts(x.u).includes(p.requested_by))
      throw fail(409, 'Bu ödeme talebini panelde senin adına kayıtlı bir uygulama hesabı açtı. Kendi talebine karar veremezsin; başka bir yetkili karar versin.', 'own_account');
    await notOwnAgency(c, x.u, p.agency_id);
    if (p.status !== 'ready') throw fail(409, 'Önce onaylanmalı', 'not_ready');
    if (p.bank_id || p.self_transfer) throw fail(409, 'Bu ödeme Payoneer’e gönderilmez.', 'not_payoneer');
    const why = await blocker(c);
    if (why) throw fail(409, why, offCode());
    if (PLAY_MONEY || (await everHadPlayMoney(c))) throw fail(409, await playPayout(), 'play_money');
    const twoPerson = x.s.payout_policy.two_person || (p.approved_at !== null && (await settingsAt(c, p.approved_at)).values.payout_policy.two_person);
    if (twoPerson && p.approved_by === x.u.id) throw new HttpError(403, 'Onaylayan kişi Payoneer ile gönderemez (iki kişili onay)');
    await assertPayoutsOpen(c);
    await closedDebtOf(c, p);
    const ban = await ownerBan(c, p.agency_id);
    if (ban) throw fail(409, `Bu ajansın sahibinin hesabı banlı (${ban.reason}); Payoneer ile gönderilmez. Ödenecekse nedenini yazıp Ödendi ile elle öde.`, 'account_banned', { ban });
    await assertAgencyPayoutVerified(c, p);
    const owner = (await c.query('SELECT owner_id FROM agencies WHERE id = $1', [p.agency_id])).rows[0]?.owner_id;
    const payee = owner ? await payeeOf(c, owner) : null;
    if (payee?.status !== 'active') throw fail(409, 'Ajans sahibinin Payoneer bağlantısı etkin değil; uygulamada Gelir › Ajans komisyonu’ndan bağlasın.', 'payoneer_not_ready');
    if (!(Number(p.usd) > 0)) throw fail(409, 'Bu ödemenin USD tutarı yok.', 'no_amount');
    const t = await newTransfer(c, { kind: 'agency', id: Number(p.id), userId: owner, payeeId: payee.payee_id, amount: Number(p.usd), actor: x.u });
    const detail = { clientRef: t.client_ref, attempt: t.attempt, amount: Number(t.amount), currency: t.currency, approvedBy: p.approved_by ?? null, ...panelDetail(x.u) };
    await financeLog(c, { actor: x.u.id, action: 'agency_payout.payoneer_send', target: `agency_payout:${p.id}`, after: { status: 'sending' }, detail: { agency: p.agency_id, ...detail }, ip });
    await audit(c, x.u.id, 'agency_payout.payoneer_send', owner, { payout: Number(p.id), agency: p.agency_id, ...detail }, ip);
    return t;
  });
  return submit(row);
}

// --- Background: open transfers and links not active yet ------------------------------------------------------
let running = null;
/** Asks Payoneer about open transfers and pending links (oldest asked first); one run at a time. */
export function runPayoneer() {
  if (!CFG) return Promise.resolve({ checked: 0 });
  running ??= (async () => {
    let checked = 0;
    try {
      const open = await db.query("SELECT * FROM payoneer_payouts WHERE status IN ('sending', 'pending') AND sandbox = $1 ORDER BY checked_at NULLS FIRST, id LIMIT 50", [CFG.sandbox]);
      for (const p of open.rows) {
        try {
          await applyState(p.id, await payoutStatus(CFG, p.client_ref));
          checked++;
        } catch (e) {
          console.error('payoneer payout', p.id, e?.message ?? e);
          await db.query('UPDATE payoneer_payouts SET checked_at = now() WHERE id = $1', [p.id]).catch(() => {});
        }
      }
      const payees = await db.query("SELECT * FROM payoneer_payees WHERE env = $1 AND status = 'pending' AND link_at > now() - interval '30 days' ORDER BY checked_at NULLS FIRST LIMIT 50", [CFG.env]);
      for (const p of payees.rows) {
        try {
          await refreshPayee(p);
          checked++;
        } catch (e) {
          console.error('payoneer payee', e?.message ?? e);
          await db.query('UPDATE payoneer_payees SET checked_at = now() WHERE user_id = $1 AND env = $2', [p.user_id, p.env]).catch(() => {});
        }
      }
    } finally {
      running = null;
    }
    return { checked };
  })();
  return running;
}

/** Every PAYONEER_JOBS_MS (5 minutes), when the keys are there; PAYONEER_JOBS=0 turns it off (tests). */
export function startPayoneerJobs() {
  if (!CFG || env.PAYONEER_JOBS === '0') return;
  const ms = Number(env.PAYONEER_JOBS_MS) >= 1000 ? Number(env.PAYONEER_JOBS_MS) : 5 * 60_000;
  setTimeout(() => void runPayoneer().catch((e) => console.error('payoneer', e?.message ?? e)), Math.min(ms, 30_000)).unref();
  setInterval(() => void runPayoneer().catch((e) => console.error('payoneer', e?.message ?? e)), ms).unref();
}

// --- Payoneer's notifications -------------------------------------------------------------------------------
/** The first id-like value under one of `keys` (any case), from the query or the body. */
function pick(params, keys, re) {
  const want = new Set(keys.map((k) => k.toLowerCase()));
  for (const [k, v] of Object.entries(params)) if (want.has(k.toLowerCase()) && typeof v === 'string' && re.test(v.trim())) return v.trim();
  return null;
}
async function notifyHook(req, url) {
  const key = String(env.PAYONEER_NOTIFY_KEY ?? '').trim();
  if (!CFG || key.length < 16 || !same(url.searchParams.get('k') ?? '', key)) throw new HttpError(404, 'Bulunamadı');
  const params = Object.fromEntries(url.searchParams);
  if (req.method === 'POST') {
    const raw = await readRaw(req, 20_000);
    let body = null;
    try {
      body = JSON.parse(raw);
    } catch {
      body = Object.fromEntries(new URLSearchParams(raw));
    }
    const flat = (o, depth = 0) => {
      if (!o || typeof o !== 'object' || depth > 3) return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string') params[k] ??= v;
        else flat(v, depth + 1);
      }
    };
    flat(body);
  }
  const payeeId = pick(params, ['PayeeID', 'payee_id', 'payeeId', 'apuid'], PAYEE_ID);
  const ref = pick(params, ['client_reference_id', 'ClientReferenceId', 'clientReferenceId', 'IntPaymentId', 'PaymentId', 'payment_id'], CLIENT_REF);
  let done = false;
  if (payeeId) {
    const p = (await db.query('SELECT * FROM payoneer_payees WHERE payee_id = $1 AND env = $2', [payeeId, CFG.env])).rows[0];
    if (p) await refreshPayee(p).catch((e) => console.error('payoneer notify payee', e?.message ?? e));
    done = !!p;
  }
  if (ref) {
    const p = (await db.query('SELECT * FROM payoneer_payouts WHERE client_ref = $1', [ref])).rows[0];
    if (p) await check(p).catch((e) => console.error('payoneer notify payout', e?.message ?? e));
    done ||= !!p;
  }
  // Nothing we know named: everything open is asked about (at most a few times a minute).
  if (!done) {
    limit('payoneer-notify-run', 6);
    void runPayoneer().catch((e) => console.error('payoneer', e?.message ?? e));
  }
  return { ok: true };
}

/** The page Payoneer sends the person back to after registering (index.mjs serves it as HTML). */
export const RETURN_HTML = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payoneer</title>
<style>body{font-family:system-ui,sans-serif;background:#111;color:#eee;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}main{max-width:420px;padding:24px;text-align:center}h1{font-size:20px}p{color:#bbb;line-height:1.5}</style></head>
<body><main><h1>Payoneer kaydın alındı</h1><p>Uygulamaya dönebilirsin. Payoneer onayladığında Para Çek ekranında Payoneer ile çekebilirsin; onay birkaç dakika ile birkaç gün sürebilir.</p><p><a href="similarclub://yayinci/cek" style="color:#f5c542">Uygulamaya dön</a></p></main></body></html>`;

/** The program's balance, kept a minute (the panel page asks it on every open). */
let balance = { at: 0, value: null, error: null };
async function balanceNow() {
  if (Date.now() - balance.at < 60_000) return balance;
  try {
    balance = { at: Date.now(), value: await programBalance(CFG), error: null };
  } catch (e) {
    balance = { at: Date.now(), value: null, error: e instanceof PayoneerError ? e.message : 'Bakiye okunamadı' };
  }
  return balance;
}

const ACTIONS = ['send', 'check', 'cancel'];

export const payoneerRoutes = {
  async 'GET /api/payoneer'(req) {
    const u = await auth(req);
    return payoneerState(db, u.id);
  },

  async 'POST /api/payoneer/link'(req) {
    const u = await auth(req);
    const b = await readJson(req);
    limit(`payoneer-link:${u.id}`, 3, 'Çok sık denedin; bir dakika sonra yeniden dene');
    if (await blocker(db)) throw fail(409, 'Payoneer ile ödeme şu an açık değil.', 'payoneer_off');
    const p = await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u.id]);
      const had = await payeeOf(c, u.id);
      if (had?.status === 'active') throw fail(409, 'Payoneer hesabın zaten bağlı.', 'payoneer_linked');
      // A refused or closed registration starts again under a new payee id (Payoneer keeps the old one's answer).
      if (!had || had.status === 'declined' || had.status === 'inactive') {
        const r = await c.query(
          `INSERT INTO payoneer_payees (user_id, env, payee_id, status, links, link_at) VALUES ($1, $2, $3, 'pending', 1, now())
           ON CONFLICT (user_id, env) DO UPDATE SET payee_id = EXCLUDED.payee_id, status = 'pending', status_text = NULL, links = payoneer_payees.links + 1, link_at = now(), checked_at = NULL, updated_at = now()
           RETURNING *`,
          [u.id, CFG.env, newPayeeId()],
        );
        return r.rows[0];
      }
      return (await c.query('UPDATE payoneer_payees SET links = links + 1, link_at = now() WHERE user_id = $1 AND env = $2 RETURNING *', [u.id, CFG.env])).rows[0];
    });
    let url;
    try {
      url = await registrationLink(CFG, { payeeId: p.payee_id, redirectUrl: ownUrl() ? `${ownUrl()}${RETURN_PATH}` : null, existing: b.existing === true });
    } catch (e) {
      if (!(e instanceof PayoneerError)) throw e;
      console.error('payoneer link', e.message);
      throw fail(502, 'Payoneer şu an yanıt vermiyor; biraz sonra yeniden dene.', 'payoneer_error');
    }
    return { url, payee: payeeView(p) };
  },

  async 'POST /api/payoneer/refresh'(req) {
    const u = await auth(req);
    const p = (await blocker(db)) ? null : await payeeOf(db, u.id);
    if (p && p.status !== 'active' && (!p.checked_at || Date.now() - new Date(p.checked_at).getTime() >= REFRESH_MS))
      await refreshPayee(p).catch((e) => console.error('payoneer refresh', e?.message ?? e));
    return payoneerState(db, u.id);
  },

  'GET /api/payoneer/notify': notifyHook,
  'POST /api/payoneer/notify': notifyHook,

  async 'GET /api/admin/payoneer'(req) {
    await admin(req);
    const why = await blocker(db);
    const b = CFG ? await balanceNow() : { value: null, error: null };
    const key = String(env.PAYONEER_NOTIFY_KEY ?? '').trim();
    const counts = CFG ? (await db.query('SELECT status, count(*)::int AS n FROM payoneer_payees WHERE env = $1 GROUP BY status', [CFG.env])).rows : [];
    const r = await db.query(
      `SELECT p.*, s.name AS sent_by_name, u.name AS person_name, u.public_no
         FROM payoneer_payouts p LEFT JOIN users s ON s.id = p.sent_by JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 100`,
    );
    return {
      configured: !!CFG,
      on: live().payoneerOn === 1,
      env: CFG?.env ?? null,
      sandbox: !!CFG?.sandbox,
      notifyUrl: CFG && key.length >= 16 && ownUrl() ? `${ownUrl()}/api/payoneer/notify?k=${key}` : null,
      canSend: !why,
      why,
      balance: b.value,
      balanceError: b.error,
      payees: Object.fromEntries(['pending', 'active', 'inactive', 'declined'].map((s) => [s, counts.find((x) => x.status === s)?.n ?? 0])),
      payouts: r.rows.map((p) => ({
        ...payoutView(p),
        kind: p.kind,
        target: Number(p.kind === 'withdrawal' ? p.withdrawal_id : p.agency_payout_id),
        person: { name: p.person_name, publicNo: publicNoOf(p) },
      })),
    };
  },

  async 'POST /api/admin/withdrawals/payoneer'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz talep');
    if (!ACTIONS.includes(b.action)) throw new HttpError(400, 'İşlem: send, check, cancel');
    const ip = clientIp(req);
    let p;
    if (b.action === 'send') p = await sendWithdrawal(a, id, ip);
    else {
      const w = (await db.query('SELECT * FROM withdrawals WHERE id = $1', [id])).rows[0];
      if (!w) throw new HttpError(404, 'Talep bulunamadı');
      if (b.action === 'cancel') notOwnRequest(a, w);
      const last = await latest('withdrawal', id);
      if (!last) throw fail(409, 'Bu talep Payoneer ile gönderilmedi.', 'no_payoneer');
      p = b.action === 'check' ? await check(last) : await cancel(last, a, ip);
    }
    const w = (await db.query('SELECT * FROM withdrawals WHERE id = $1', [id])).rows[0];
    return { withdrawal: withdrawalView(w), payoneer: payoutView(p) };
  },

  async 'POST /api/admin/agency/payouts/payoneer'(req) {
    // Who asks comes first (401 / 403 before any 400): send checks again inside its transaction.
    const { center, notOwnAgency } = await agencyAdmin();
    const x = await center(db, req);
    const b = await readJson(req);
    // The permission before anything about the payout is learned, as in decide.
    await needPlatform(db, x.acc, 'agencies.payouts.pay', String(b.payoutId ?? ''));
    const pid = int(b.payoutId, 1, Number.MAX_SAFE_INTEGER);
    if (!pid) throw new HttpError(400, 'Geçersiz ödeme');
    if (!ACTIONS.includes(b.action)) throw new HttpError(400, 'İşlem: send, check, cancel');
    const ip = clientIp(req);
    let p;
    if (b.action === 'send') p = await sendAgency(req, pid, ip);
    else {
      const ap = (await db.query('SELECT agency_id, requested_by FROM agency_payouts WHERE id = $1', [pid])).rows[0];
      if (!ap) throw new HttpError(404, 'Ödeme talebi bulunamadı');
      if (b.action === 'cancel') await notOwnAgency(db, x.u, ap.agency_id);
      const last = await latest('agency', pid);
      if (!last) throw fail(409, 'Bu ödeme Payoneer ile gönderilmedi.', 'no_payoneer');
      p = b.action === 'check' ? await check(last) : await cancel(last, x.u, ip);
    }
    const status = (await db.query('SELECT status FROM agency_payouts WHERE id = $1', [pid])).rows[0]?.status ?? null;
    return { status, payoneer: payoutView(p) };
  },
};
