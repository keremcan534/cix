// Diamond withdrawals (para çekme): a host asks to be paid for unlocked diamonds; the owner pays outside the
// app and marks the request paid.
//
//   POST /api/wallet/withdraw            { diamonds, method, details: { holder, account }, ref } → { user, replay, withdrawal }
//   GET  /api/wallet/withdrawals                                       → { withdrawals, withdrawable, locked, rules, cashOut }
//   GET  /api/wallet/cash-out                                          → { allowed, code, why }   may I take money out (streamer-rule.mjs)
//   POST /api/wallet/withdrawals/cancel  { id }                        → { user, withdrawal }   (pending, not processing)
//   GET  /api/admin/withdrawals?status=pending|paid|rejected|cancelled|all&cursor&limit
//                                                              (admin) → { playMoney, payUsdTry, twoPerson, rows, total, nextCursor }
//   GET  /api/admin/withdrawals/summary?from=YYYY-MM-DD&to=YYYY-MM-DD   (admin) → { from, to, real, play, … }  Turkey days
//   POST /api/admin/withdrawals/start    { id, force?, note? }         (admin) → { withdrawal }   Ödemeye başla
//   POST /api/admin/withdrawals/decide   { id, approve, note, force?, payUsdTry? } (admin) → { withdrawal }
//
// Paying (audit Dec 2026): staff first lock the request (start: processing_at/by), then send the bank transfer, then
// mark it paid. Once locked the host can't cancel it (the diamonds would come back while the money is on its way),
// another staffer can't start it too, and only its starter rejects it without force. The status stays 'pending'
// (an older APK knows four statuses); `processing` is added. Starting re-checks the person: a live account ban
// (account_banned) or no right to cash out now (not_eligible, streamer-rule.mjs) is refused unless staff send
// force with a note (a request opened before a rule changed stays payable, docs/YAYINCI_KURALLARI.md); audited.
// Starting also fixes the payout rate (processing_usd_try, migration 207): the TL shown to send and the TL written on
// Ödendi are at that rate, whatever Canlı ayarlar › Ödeme kuru says by then (money audit Dec 2026).
// Two people (Canlı ayarlar › withdraw_two_person, on by default; only a super admin turns it off, live-settings.mjs
// superOff): whoever started a request can't mark it paid (409 same_actor); another staffer confirms the transfer.
// Every new request is told to its owner (SimilarClub Sistem, category withdrawal), with the account's last digits
// and whether it was ever paid to before, so a stolen session can't cash out unseen.
//
// Only unlocked diamonds can be asked for (wallet.mjs spendDiamonds), between WITHDRAW.minDiamonds and
// maxDiamonds, at most weeklyDiamonds in 7 days, one open request per person. The largest request and the
// 7-day limit are Canlı ayarlar (live-settings.mjs withdrawMax, withdrawWeekly; they can only be lowered from
// the compiled WITHDRAW), read once per request: one already inside its locked transaction completes under
// the limit it read, the next one uses the new limit. GET /api/wallet/withdrawals returns the same rules.
// The diamonds leave the balance when the request is made (one ledger row, ref = the request's ref, so a
// retry is applied once and they can't be spent twice) and come back on a cancel or a rejection (ref
// wd:<id>:return, which no client ref can be).
// The account holder is compared with the name on the person's verified ID document (verify.mjs), when there is
// one: holder_matches_id (true / false / null), and the document's name, for finance staff before they pay.
// Payout details stay generic: an IBAN from any country (checked with its mod-97 digits) or another account
// written out, and the holder's name. They are kept in plain Latin letters and an IBAN without spaces (owners, 16 Dec
// 2026: payoutDetails), as staff copy them into the bank's or Payoneer's form.
//
// Ödeme güvenliği (finance-guard.mjs, Dec 2026): a request also fits the account's own block and limits and the daily
// limit of requests and Jeton Noktası sales together (withdraw_daily_diamonds); one that looks unusual (reviewOf) is
// made but waits for staff: Ödemeye başla refuses it (under_review) until a staffer reviews it, with a note (force)
// or POST /api/admin/withdrawals/release. Starting and paying refuse while the breaker is open (payouts_paused), past
// the platform's daily total (daily_cap, start only), and when the person's own books don't add up (verify_failed:
// their cash-outs are then blocked). Start, payment, rejection and review go into the finance log (finance_log).
// The USD is worked out exactly (money-math.mjs) and the diamond's value it was priced at kept (per_usd).
//
// Play money (wallet.mjs PLAY_MONEY, everHadPlayMoney): on a server with test top-ups or sandbox purchases, or
// on a database that ever held play coins, requests can be made, cancelled and rejected but never paid, so they
// never reach Finance Control. A request marked paid does: finance-sync.mjs withdrawalPayout queues it as a payout
// (TL at the rate written on it) in the same transaction, and the panel books it once.
import { HttpError, auth, claimRef, clientIp, db, int, liveBan, move, once, readJson, selfUser, text, tx } from './core.mjs';
import { notCrew } from './crew-rule.mjs';
import { WITHDRAW, diamondValueTl, diamondValueUsd, payoutTl } from './catalog.mjs';
import { queueEvent, withdrawalPayout } from './finance-sync.mjs';
import { istanbulDay, testIdsOf } from './live-registry.mjs';
import { live } from './live-settings.mjs';
import { notify } from './push.mjs';
import { ownAccounts, panelDetail } from './panel.mjs';
import { assertCashOut, cashOutOf, streamerSql } from './streamer-rule.mjs';
import { assertAccountVerified, assertCashOutLimits, assertDailyCap, assertPayoutsOpen, cashedOutToday, limitsOf, notifyAdmins, reviewOf, reviewText } from './finance-guard.mjs';
import { financeLog } from './finance-log.mjs';
import { systemNotice } from './system-notices.mjs';
import { assertNoOpenPayoneer, payoneerOfWithdrawals, payoneerState, readyPayee } from './payoneer.mjs';
import { idName } from './verify.mjs';
import { holderMatches } from './verify-rules.mjs';
import { PLAY_MONEY, diamondState, everHadPlayMoney, spendDiamonds } from './wallet.mjs';

const fmt = (n) => n.toLocaleString('tr-TR');
const STATUSES = ['pending', 'paid', 'rejected', 'cancelled'];
export const STATUS_LABEL = { pending: 'Beklemede', paid: 'Ödendi', rejected: 'Reddedildi', cancelled: 'İptal edildi' };

/** An IBAN of any country: 2 letters, 2 check digits, up to 30 letters or digits, and mod 97 = 1. */
export function validIban(v) {
  const s = String(v ?? '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

/**
 * Payout details as the owners want them sent (16 Dec 2026: "türkçe karakter yok ibanda boşluk yok"): Turkish letters
 * as their plain Latin ones (ı→i, ş→s, ğ→g, ü→u, ö→o, ç→c, İ→I…) and other accents dropped, so a bank's or Payoneer's
 * form takes them as they are copied from the panel.
 */
const TR_PLAIN = { ı: 'i', İ: 'I', ş: 's', Ş: 'S', ğ: 'g', Ğ: 'G', ü: 'u', Ü: 'U', ö: 'o', Ö: 'O', ç: 'c', Ç: 'C', â: 'a', Â: 'A', î: 'i', Î: 'I', û: 'u', Û: 'U' };
export const plainLatin = (s) =>
  String(s ?? '')
    .replace(/[ıİşŞğĞüÜöÖçÇâÂîÎûÛ]/g, (ch) => TR_PLAIN[ch])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');

/**
 * Method and details from input: trimmed, inner spaces folded, then in plain Latin letters (plainLatin); an IBAN
 * without spaces, in capitals (checked first, as given). Also an agency payout request's (agency.mjs payouts/request).
 */
export function payoutDetails(method, details) {
  if (method !== 'iban' && method !== 'other') throw new HttpError(400, 'Ödeme yöntemi iban veya other olmalı');
  const d = details && typeof details === 'object' ? details : {};
  const fold = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ') : v);
  const holder = plainLatin(text(fold(d.holder), 3, 80, 'Hesap sahibinin adı'));
  const account = text(fold(d.account), 5, 120, method === 'iban' ? 'IBAN' : 'Hesap bilgisi');
  if (method === 'iban' && !validIban(account)) throw new HttpError(400, 'IBAN geçersiz; ülke kodu ve rakamları kontrol et');
  return { method, holder, account: method === 'iban' ? ibanKey(account) : plainLatin(account) };
}

/**
 * One IBAN, one account (owners, 26 Nov 2026): an IBAN another account has asked a payout to (any request but one
 * staff rejected) is refused, compared without spaces and case. "other" details are not compared (free text).
 */
const IBAN_KEY = "upper(regexp_replace(account, '\\s', '', 'g'))";
export const ibanKey = (v) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
async function ibanOwner(c, userId, account) {
  const r = await c.query(
    `SELECT u.public_no::text AS no FROM withdrawals w JOIN users u ON u.id = w.user_id
      WHERE w.method = 'iban' AND ${IBAN_KEY} = $2 AND w.user_id <> $1 AND w.status <> 'rejected' LIMIT 1`,
    [userId, ibanKey(account)],
  );
  return r.rows[0] ?? null;
}

export const view = (w) => ({
  id: Number(w.id),
  diamonds: Number(w.diamonds),
  usd: Number(w.usd),
  // Paid: the payout rate and the TL written on it when it was marked paid (migration 120).
  payUsdTry: w.pay_usd_try === null || w.pay_usd_try === undefined ? null : Number(w.pay_usd_try),
  payTl: w.pay_tl === null || w.pay_tl === undefined ? null : Number(w.pay_tl),
  method: w.method,
  holder: w.holder,
  account: w.account,
  // The holder against the name on the verified ID document (verify-rules.mjs holderMatches): null without one.
  holderMatchesId: w.holder_matches_id ?? null,
  status: w.status,
  // Staff locked it to pay it (start): it can't be cancelled any more. Still 'pending' for an older APK.
  processing: w.status === 'pending' && !!w.processing_at,
  // Waits for a security review (finance-guard.mjs): the reasons are staff's, the person only sees that it is looked at.
  underReview: w.status === 'pending' && !!w.review && !w.released_at,
  statusLabel: STATUS_LABEL[w.status],
  note: w.note,
  createdAt: w.created_at,
  decidedAt: w.decided_at,
});

export async function admin(req) {
  const u = await auth(req);
  if (u.role !== 'admin') throw new HttpError(403, 'Yönetici hesabı gerekli');
  return u;
}
const audit = (c, actor, action, target, detail, ip) =>
  c.query('INSERT INTO audit_events (actor, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, JSON.stringify(detail), ip]);

/** The rules in effect now: the compiled minimum, the live largest request and weekly limit. */
const rulesNow = (s = live()) => ({ minDiamonds: WITHDRAW.minDiamonds, maxDiamonds: s.withdrawMax, weeklyDiamonds: s.withdrawWeekly });

/**
 * Diamonds in requests open or paid this week: the app's week (owners, 24 Nov 2026), Monday 00:00 to Sunday
 * 23:59:59, Turkey time. The limit starts again every Monday 00:00.
 */
const weekUsed = async (c, userId) =>
  Number(
    (await c.query(`SELECT coalesce(sum(diamonds), 0) AS n FROM withdrawals WHERE user_id = $1 AND status IN ('pending', 'paid') AND created_at >= (date_trunc('week', now() AT TIME ZONE 'Europe/Istanbul') AT TIME ZONE 'Europe/Istanbul')`, [userId])).rows[0].n,
  );

/** Locks the owner's account row, then the request, and returns the request (still pending or not). */
export async function lockRequest(c, id, owner = null) {
  const pre = (await c.query('SELECT user_id FROM withdrawals WHERE id = $1', [id])).rows[0];
  if (!pre || (owner && pre.user_id !== owner)) throw new HttpError(404, 'Talep bulunamadı');
  await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [pre.user_id]);
  return (await c.query('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', [id])).rows[0];
}

/** Whether this person was ever paid to this account before (requests older than `beforeId`). */
async function paidBefore(q, userId, method, account, beforeId) {
  const r = await q.query(`SELECT 1 FROM withdrawals WHERE user_id = $1 AND status = 'paid' AND method = $2 AND ${IBAN_KEY} = $3 AND id < $4 LIMIT 1`, [userId, method, ibanKey(account), beforeId]);
  return r.rowCount > 0;
}
/** The account's last 4 characters, for the owner's notice. */
const lastFour = (account) => `…${ibanKey(account).slice(-4)}`;

/** The ban that keeps this person out now, as staff see it, or null. */
export const banOf = (b) => (b ? { type: b.sanction_type, reason: b.reason_title, until: b.is_permanent ? null : b.expires_at, permanent: !!b.is_permanent } : null);
/** How long the ban lasts, as staff read it in a refusal. */
export const banUntilText = (ban) => (ban.until ? `${new Date(ban.until).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })} tarihine kadar` : 'süresiz');

/**
 * Nobody decides their own payout (panel#7): a request of one of the app accounts the panel says are this staff
 * member's own (X-Panel-User appUsers) is refused; another staff member decides it.
 */
export function notOwnRequest(a, w) {
  if (w.user_id === a.id) throw new HttpError(403, 'Kendi çekim talebine karar veremezsin');
  if (ownAccounts(a).includes(w.user_id))
    throw Object.assign(new HttpError(409, 'Bu çekim talebi panelde senin adına kayıtlı bir uygulama hesabının. Kendi talebine karar veremezsin; başka bir yetkili karar versin.'), {
      extra: { code: 'own_account' },
    });
}

/** The held diamonds go back to the account (cancel or rejection). */
const giveBack = (c, w, reason, actor) => move(c, w.user_id, 'diamond', Number(w.diamonds), reason, `wd:${w.id}:return`, null, { channel: 'cekim', actor, detail: { withdrawal: Number(w.id) } });

/** The rate a request is paid at: the one fixed when staff started it (migration 207), else the one in effect. */
export const rateOf = (w, now = live().payoutUsdTry) => (w.processing_usd_try === null || w.processing_usd_try === undefined ? now : Number(w.processing_usd_try));

/** The list's cashOut for staff: a request under review is shown as not payable now, with the review's reasons. */
const reviewCashOut = (w, cash) => {
  if (!(w.status === 'pending' && w.review && !w.released_at)) return cash;
  const why = `Güvenlik incelemesi: ${reviewText(w.review)}`;
  return { ...(cash ?? {}), allowed: false, code: cash && !cash.allowed ? cash.code : 'under_review', why: cash && !cash.allowed ? `${why} · ${cash.why}` : why };
};

/** Two people (Canlı ayarlar › withdraw_two_person): the one who started a request doesn't mark it paid. */
export const twoPersonOn = () => live().withdrawTwoPerson !== 0;
const SAME_ACTOR = 'Bu talebi sen ödemeye aldın; ödendi olarak başka bir yetkili işaretlesin (iki kişili onay). Parayı gönderdiysen dekontu ona ilet.';

/** A Turkey day (YYYY-MM-DD) from the query, or `fallback`; a malformed one is a 400. */
function dayParam(v, fallback, what) {
  if (v === null || v === '') return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v)
    throw new HttpError(400, `${what} tarihi YYYY-AA-GG biçiminde olmalı`);
  return v;
}
const SUMMARY_DAYS = 366;
/** One status bucket of the summary, from the aggregate row's `<k>_n`, `<k>_d`, `<k>_usd`, `<k>_tl`. */
const bucket = (r, k) => ({ count: Number(r?.[`${k}_n`] ?? 0), diamonds: Number(r?.[`${k}_d`] ?? 0), usd: Number(r?.[`${k}_usd`] ?? 0), tl: Number(r?.[`${k}_tl`] ?? 0) });

export const withdrawRoutes = {
  async 'POST /api/wallet/withdraw'(req) {
    const u = await auth(req);
    const rules = rulesNow();
    const b = await readJson(req);
    const range = `Tek seferde en az ${fmt(rules.minDiamonds)}, en çok ${fmt(rules.maxDiamonds)} elmas çekilebilir`;
    const n = int(b.diamonds, WITHDRAW.minDiamonds, WITHDRAW.maxDiamonds);
    if (!n) throw new HttpError(400, range);
    // Payoneer (payoneer.mjs): no details typed; the account is the person's linked Payoneer payee, set below once
    // the ref is claimed (a retry replays), with the name Payoneer pays to.
    const viaPayoneer = b.method === 'payoneer';
    let { method, holder, account } = viaPayoneer ? { method: 'payoneer', holder: '', account: '' } : payoutDetails(b.method, b.details);
    // At the diamond's value in effect (Canlı ayarlar › diamonds_per_usd); the request keeps it (usd, per_usd).
    const perUsd = live().diamondsPerUsd;
    const usd = diamondValueUsd(n, perUsd);
    const ip = clientIp(req);
    const out = await once(u.id, 'diamond', b.ref, async (c) => {
      // A second copy of the same request waits on the row, then finds the ref (a replay).
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u.id]);
      await claimRef(c, u.id, 'diamond', b.ref);
      // Who may take money out, and the live limits, after the ref check: a retry of a request that went through replays.
      await assertCashOut(c, u.id);
      if (n > rules.maxDiamonds) throw new HttpError(400, range);
      if (n > rules.weeklyDiamonds) throw new HttpError(400, `Haftada (Pazartesi–Pazar) en çok ${fmt(rules.weeklyDiamonds)} elmas çekilebilir`);
      if ((await c.query("SELECT 1 FROM withdrawals WHERE user_id = $1 AND status = 'pending'", [u.id])).rowCount) {
        throw new HttpError(409, 'Bekleyen bir çekim talebin var; sonuçlanınca yenisini açabilirsin');
      }
      // Two accounts sending one IBAN at the same moment (money audit Dec 2026): each holds only its own account row,
      // so the IBAN is locked too (after the account, never before it anywhere): the second waits, then sees the first.
      if (method === 'iban') await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`wd-iban:${ibanKey(account)}`]);
      if (method === 'iban' && (await ibanOwner(c, u.id, account)))
        throw Object.assign(new HttpError(409, 'Bu IBAN başka bir hesapta kullanılmış. Her IBAN yalnız bir hesaba bağlanabilir; kendi adına olan başka bir hesap kullan ya da destekle görüş.'), { extra: { code: 'iban_taken' } });
      const used = await weekUsed(c, u.id);
      if (used + n > rules.weeklyDiamonds)
        throw new HttpError(409, `Bu hafta en çok ${fmt(rules.weeklyDiamonds)} elmas çekilebilir; kalan ${fmt(Math.max(0, rules.weeklyDiamonds - used))} elmas. Sınır Pazartesi 00:00'da yenilenir`);
      // The account's own block and limits, and the daily limit with today's Jeton Noktası sales (finance-guard.mjs).
      const lim = await assertCashOutLimits(c, u.id, n);
      const docName = await idName(u.id, c);
      if (viaPayoneer) {
        // Payoneer on and this person's link active (409 payoneer_not_ready otherwise); Payoneer checked who they are.
        const payee = await readyPayee(c, u.id);
        const name = plainLatin(String(docName || u.name || '').replace(/\s+/g, ' ').trim()).slice(0, 80);
        holder = name.length >= 3 ? name : 'Payoneer hesabı';
        account = `Payoneer · ${payee.payee_id}`;
      }
      const match = viaPayoneer ? null : holderMatches(holder, docName);
      const w = await c.query(
        'INSERT INTO withdrawals (user_id, diamonds, usd, per_usd, method, holder, account, play, ref, ip, holder_matches_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
        [u.id, n, usd, perUsd, method, holder, account, PLAY_MONEY, b.ref, ip, match],
      );
      const id = Number(w.rows[0].id);
      await spendDiamonds(c, u.id, n, 'Para çekme talebi', b.ref, null, { channel: 'cekim', detail: { withdrawal: id, usd } });
      // Unusual (finance-guard.mjs reviewOf): the request stands, its diamonds are held, staff look before paying.
      const review = await reviewOf(c, u.id, n, { perUsd, lim });
      if (review.length) {
        await c.query('UPDATE withdrawals SET review = $2, review_at = now() WHERE id = $1', [id, JSON.stringify(review)]);
        await financeLog(c, { actor: u.id, action: 'withdrawal.review', target: `withdrawal:${id}`, after: { review }, detail: { diamonds: n, usd }, ip });
      }
    });
    const w = (await db.query('SELECT * FROM withdrawals WHERE user_id = $1 AND ref = $2', [u.id, b.ref])).rows[0];
    if (w && !out.replay && w.review)
      notifyAdmins('Çekim talebi incelemeye alındı', `${fmt(Number(w.diamonds))} elmas (${Number(w.usd).toLocaleString('tr-TR')} USD): ${reviewText(w.review)}`.slice(0, 300), { withdrawal: Number(w.id) });
    if (w && !out.replay) {
      // Told to the owner after the commit, once per request (ref): a stolen session can't cash out unseen.
      const fresh = !(await paidBefore(db, u.id, w.method, w.account, w.id));
      await systemNotice({
        target: u.id,
        category: 'withdrawal',
        ref: `withdraw:${w.id}`,
        title: 'Para çekme talebin alındı',
        body: `${fmt(Number(w.diamonds))} elmas için çekim talebi açıldı. Ödeme hesabı: ${w.method === 'payoneer' ? 'Payoneer hesabın' : `${w.holder}, ${w.method === 'iban' ? 'IBAN ' : ''}${lastFour(w.account)}`}.${fresh ? ' Bu hesaba ilk kez ödeme isteniyor.' : ''} Bu talebi sen açmadıysan hemen Para Çek ekranından iptal et ve Destek'e yaz.`,
        data: { withdrawal: Number(w.id) },
        link: '/yayinci/cek',
      });
    }
    return { ...out, withdrawal: w ? view(w) : null };
  },

  async 'GET /api/wallet/withdrawals'(req) {
    const u = await auth(req);
    const r = await db.query('SELECT * FROM withdrawals WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [u.id]);
    const s = await diamondState(db, u.id);
    return {
      withdrawals: r.rows.map(view),
      withdrawable: s.withdrawable,
      locked: s.locked,
      // dailyDiamonds / dayUsed (Ödeme güvenliği, new fields): today's limit of requests and Jeton Noktası sales together.
      rules: { ...rulesNow(), weekUsed: await weekUsed(db, u.id), dailyDiamonds: Math.min(live().withdrawDaily, (await limitsOf(db, u.id))?.daily ?? Number.MAX_SAFE_INTEGER), dayUsed: await cashedOutToday(db, u.id) },
      cashOut: await cashOutOf(db, u.id),
      // Payoneer ile ödeme (payoneer.mjs, new field): whether it is offered and this person's link; older apps ignore it.
      payoneer: await payoneerState(db, u.id),
    };
  },

  /** Whether I may take money out: the new app hides Para Çek and Anında bozdur when I may not. */
  async 'GET /api/wallet/cash-out'(req) {
    const u = await auth(req);
    return cashOutOf(db, u.id);
  },

  async 'POST /api/wallet/withdrawals/cancel'(req) {
    const u = await auth(req);
    const id = int((await readJson(req)).id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz talep');
    return tx(async (c) => {
      const w = await lockRequest(c, id, u.id);
      if (w.status !== 'pending') throw new HttpError(409, 'Bu talep artık iptal edilemez');
      if (w.processing_at)
        throw Object.assign(new HttpError(409, "Ödemen işleme alındı, para gönderiliyor; talep artık iptal edilemez. Bir sorun varsa Destek'e yaz."), { extra: { code: 'processing' } });
      const done = (await c.query("UPDATE withdrawals SET status = 'cancelled', decided_by = $2, decided_at = now() WHERE id = $1 RETURNING *", [id, u.id])).rows[0];
      await giveBack(c, w, 'Para çekme talebi iptal edildi', null);
      const me = (await c.query('SELECT * FROM users WHERE id = $1', [u.id])).rows[0];
      return { user: selfUser(me), withdrawal: view(done) };
    });
  },

  async 'GET /api/admin/withdrawals'(req, url) {
    const a = await admin(req);
    const status = url.searchParams.get('status') || 'pending';
    if (status !== 'all' && !STATUSES.includes(status)) throw new HttpError(400, 'Geçersiz durum');
    // Paging (Dec 2026): `cursor` is the last id of the page before (pending runs oldest first, the rest newest first),
    // `limit` 1–200 (200 as before). total: every request with this status; nextCursor: null on the last page.
    const asc = status === 'pending';
    const rawCursor = url.searchParams.get('cursor');
    const cursor = rawCursor === null || rawCursor === '' ? null : /^\d{1,16}$/.test(rawCursor) ? int(Number(rawCursor), 1, Number.MAX_SAFE_INTEGER) : null;
    if (rawCursor !== null && rawCursor !== '' && cursor === null) throw new HttpError(400, 'Geçersiz sayfa');
    const rawLimit = url.searchParams.get('limit');
    const pageSize = rawLimit === null || rawLimit === '' ? 200 : /^\d{1,3}$/.test(rawLimit) ? int(Number(rawLimit), 1, 200) : null;
    if (pageSize === null) throw new HttpError(400, 'Sayfa boyutu 1–200 olmalı');
    const total = Number((await db.query("SELECT count(*) AS n FROM withdrawals WHERE ($1 = 'all' OR status = $1)", [status])).rows[0].n);
    const r = await db.query(
      `SELECT w.*, u.name, u.phone, u.public_no, pb.name AS processing_name,
              (SELECT i.doc_name FROM identity_checks i WHERE i.user_id = w.user_id AND i.kind = 'id' AND i.status = 'approved' ORDER BY i.id DESC LIMIT 1) AS id_name,
              NOT EXISTS (SELECT 1 FROM withdrawals o WHERE o.user_id = w.user_id AND o.id < w.id AND o.status = 'paid' AND o.method = w.method
                            AND upper(regexp_replace(o.account, '\\s', '', 'g')) = upper(regexp_replace(w.account, '\\s', '', 'g'))) AS new_account
         FROM withdrawals w JOIN users u ON u.id = w.user_id LEFT JOIN users pb ON pb.id = w.processing_by
        WHERE ($1 = 'all' OR w.status = $1) AND ($2::bigint IS NULL OR w.id ${asc ? '>' : '<'} $2) ORDER BY w.id ${asc ? 'ASC' : 'DESC'} LIMIT $3`,
      [status, cursor, pageSize + 1],
    );
    const more = r.rows.length > pageSize;
    if (more) r.rows.length = pageSize;
    const playMoney = PLAY_MONEY || (await everHadPlayMoney(db));
    // Warnings for staff (owners, 26 Nov 2026): other accounts with this IBAN, and other accounts whose payout requests
    // came from the same internet address (a home Wi-Fi; mobile lines share addresses, so only a hint). Sign-ins are
    // not compared: sessions keep no address.
    const ids = r.rows.map((w) => Number(w.id));
    const same = ids.length
      ? (
          await db.query(
            `SELECT w.id,
                    (SELECT coalesce(json_agg(DISTINCT u2.public_no::text), '[]') FROM withdrawals o JOIN users u2 ON u2.id = o.user_id
                      WHERE o.method = 'iban' AND w.method = 'iban' AND upper(regexp_replace(o.account, '\\s', '', 'g')) = upper(regexp_replace(w.account, '\\s', '', 'g')) AND o.user_id <> w.user_id) AS iban,
                    (SELECT coalesce(json_agg(DISTINCT u3.public_no::text), '[]') FROM withdrawals o JOIN users u3 ON u3.id = o.user_id
                      WHERE w.ip <> '' AND o.ip = w.ip AND o.user_id <> w.user_id) AS ip
               FROM withdrawals w WHERE w.id = ANY($1::bigint[])`,
            [ids],
          )
        ).rows
      : [];
    const flags = new Map(same.map((x) => [Number(x.id), { sameIban: x.iban.filter(Boolean), sameNetwork: x.ip.filter(Boolean) }]));
    // For the open ones, what staff must see before paying (audit Dec 2026): a live ban, whether the person may cash
    // out now (and why not), and gift diamonds from store purchases refunded later: all of them (refunded) and those
    // the refund could not take back (unrecovered: already spent, sold or held in a request).
    const open = [...new Set(r.rows.filter((w) => w.status === 'pending').map((w) => w.user_id))];
    const checks = new Map();
    if (open.length) {
      const money = (
        await db.query(
          `SELECT x.id,
                  coalesce((SELECT -sum(e.diamonds) FROM income_events e WHERE e.streamer_id = x.id AND e.source_type = 'refund'), 0) AS refunded,
                  coalesce((SELECT -sum(l.amount) FROM ledger l WHERE l.user_id = x.id AND l.currency = 'diamond' AND l.ref LIKE 'refund:%:d%'), 0) AS recovered
             FROM unnest($1::uuid[]) AS x(id)`,
          [open],
        )
      ).rows;
      for (const m of money) {
        const refunded = Number(m.refunded);
        checks.set(m.id, { refundedDiamonds: refunded, unrecoveredDiamonds: Math.max(0, refunded - Number(m.recovered)), banned: banOf(await liveBan(db, m.id)), cashOut: await cashOutOf(db, m.id) });
      }
    }
    const check = (w) => (w.status === 'pending' ? (checks.get(w.user_id) ?? null) : null);
    // The TL to send now, at the payout rate in effect (Canlı ayarlar › payout_usd_try); the decision sends it back.
    // A started request keeps the rate fixed then (lockedUsdTry); its tlNow is at that rate, what staff send.
    const rate = live().payoutUsdTry;
    const twoPerson = twoPersonOn();
    // Payoneer (payoneer.mjs): for requests to a linked Payoneer account, the link, the transfer and whether it can be
    // sent now. While a transfer is on its way or done, Ödendi by hand is not offered (payable false; decide refuses it).
    const pz = await payoneerOfWithdrawals(db, r.rows.filter((w) => w.method === 'payoneer'), a.id);
    return {
      playMoney,
      payUsdTry: rate,
      twoPerson,
      total,
      nextCursor: more ? Number(r.rows[r.rows.length - 1].id) : null,
      rows: r.rows.map((w) => ({
        ...view(w),
        tlNow: payoutTl(Number(w.usd), rateOf(w, rate)),
        lockedUsdTry: w.status === 'pending' && w.processing_usd_try !== null && w.processing_usd_try !== undefined ? Number(w.processing_usd_try) : null,
        // publicNo: the person's ID in the app (8 digits), what staff read and type; id stays for the calls.
        user: { id: w.user_id, name: w.name, phone: w.phone ?? null, publicNo: w.public_no === null || w.public_no === undefined ? null : String(w.public_no) },
        play: w.play,
        // The name on the person's verified ID document (verify.mjs), null without one: compare it with the holder.
        idName: w.id_name ?? null,
        // Ödemeye başla first (startable), then the transfer, then Ödendi (payable). An older panel shows Ödendi only
        // on payable, so it never asks for a transfer of a request that isn't locked.
        startable: w.status === 'pending' && !w.processing_at && !w.play && !playMoney,
        // payable is for the one asking: with the two-person rule, not the one who started it (otherStaff: why not).
        payable: w.status === 'pending' && !!w.processing_at && !w.play && !playMoney && !(twoPerson && w.processing_by === a.id) && !pz.get(Number(w.id))?.busy,
        otherStaff: w.status === 'pending' && !!w.processing_at && twoPerson && w.processing_by === a.id,
        processingAt: w.processing_at ?? null,
        // Güvenlik incelemesi (finance-guard.mjs): why the server held it, and who reviewed it. Start refuses one still
        // under review without force and a note (an older panel shows the refusal's message and its force prompt).
        review: w.review ?? null,
        reviewAt: w.review_at ?? null,
        underReview: w.status === 'pending' && !!w.review && !w.released_at,
        releasedAt: w.released_at ?? null,
        releasedBy: w.released_by ?? null,
        releaseNote: w.release_note ?? null,
        processingBy: w.processing_by ? { id: w.processing_by, name: w.processing_name ?? null } : null,
        // This account (IBAN or other) was never paid to for this person before.
        newPayoutAccount: !!w.new_account,
        // Open requests only (null otherwise): a live ban, the right to cash out now, refunded gift diamonds.
        banned: check(w)?.banned ?? null,
        // A request under review reads as "can't cash out now" with the reasons, so a panel that knows nothing of
        // reviews (Finance Control before Dec 2026) still asks for a written reason and sends force: the review's way through.
        cashOut: reviewCashOut(w, check(w)?.cashOut ?? null),
        refundedDiamonds: check(w)?.refundedDiamonds ?? null,
        unrecoveredDiamonds: check(w)?.unrecoveredDiamonds ?? null,
        decidedBy: w.decided_by,
        // Other accounts (8-digit IDs) with this IBAN, and from the same internet address.
        sameIban: flags.get(Number(w.id))?.sameIban ?? [],
        sameNetwork: flags.get(Number(w.id))?.sameNetwork ?? [],
        // Only on requests to Payoneer: { payee, payout, sendable, why, deneme } (an older panel ignores it).
        ...(w.method === 'payoneer' && { payoneer: pz.get(Number(w.id))?.view ?? null }),
      })),
    };
  },

  /**
   * Para çekme in numbers (owners, Dec 2026: "finansta istatistikler görünüyor mu?"), real and play money apart:
   * open requests now (pending: not started; processing: started, the money is leaving), and those requested, paid,
   * rejected and cancelled from `from` to `to` (Turkey days, both included; this month by default). TL: paid at the
   * rate written on each, started at the rate fixed then, the others at the payout rate in effect.
   * On a play-money server (playMoney) nothing can be paid (start and decide refuse it), so every request not already
   * paid counts as play there, even one stored play = false: `real` never shows money the server won't let staff send.
   * balance (now, whatever the dates): the diamonds of everyone who may cash out (streamerSql: agency streamers and
   * owners, family owners, the women the centre holds; owners, 18 Dec 2026) not yet asked for, at the payout rate; the
   * finance panel's Ana panel › Bekleyen yayıncı hakedişleri is this plus the open requests.
   */
  async 'GET /api/admin/withdrawals/summary'(req, url) {
    await admin(req);
    const today = istanbulDay();
    const to = dayParam(url.searchParams.get('to'), today, 'Bitiş');
    const from = dayParam(url.searchParams.get('from'), `${to.slice(0, 8)}01`, 'Başlangıç');
    if (from > to) throw new HttpError(400, 'Başlangıç tarihi bitişten sonra olamaz');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= SUMMARY_DAYS) throw new HttpError(400, `En çok ${SUMMARY_DAYS} günlük dönem seçilebilir`);
    const rate = live().payoutUsdTry;
    const playMoney = PLAY_MONEY || (await everHadPlayMoney(db));
    const sums = (k, cond, tl) =>
      `count(*) FILTER (WHERE ${cond}) AS ${k}_n, coalesce(sum(diamonds) FILTER (WHERE ${cond}), 0) AS ${k}_d, coalesce(sum(usd) FILTER (WHERE ${cond}), 0) AS ${k}_usd, coalesce(sum(${tl}) FILTER (WHERE ${cond}), 0) AS ${k}_tl`;
    const tlNow = 'round(usd * $3::numeric, 2)';
    const inPeriod = (col) => `${col} >= (($1::date)::timestamp AT TIME ZONE 'Europe/Istanbul') AND ${col} < ((($2::date) + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')`;
    const r = await db.query(
      `SELECT (play OR ($4::boolean AND status <> 'paid')) AS play,
              ${sums('pending', "status = 'pending' AND processing_at IS NULL", tlNow)},
              ${sums('processing', "status = 'pending' AND processing_at IS NOT NULL", 'round(usd * coalesce(processing_usd_try, $3::numeric), 2)')},
              ${sums('requested', inPeriod('created_at'), tlNow)},
              ${sums('paid', `status = 'paid' AND ${inPeriod('decided_at')}`, 'coalesce(pay_tl, 0)')},
              ${sums('rejected', `status = 'rejected' AND ${inPeriod('decided_at')}`, tlNow)},
              ${sums('cancelled', `status = 'cancelled' AND ${inPeriod('decided_at')}`, tlNow)}
         FROM withdrawals GROUP BY 1`,
      [from, to, rate, playMoney],
    );
    const [bal] = (
      await db.query(
        `SELECT count(*)::int AS people, coalesce(sum(u.diamonds), 0)::bigint AS diamonds FROM users u
          WHERE u.diamonds > 0 AND u.deleted_at IS NULL AND u.role IS DISTINCT FROM 'coins_bank' AND ${notCrew('u.id')} AND ${streamerSql('u.id')}`,
      )
    ).rows;
    const balDiamonds = Number(bal.diamonds);
    const balance = { people: bal.people, diamonds: balDiamonds, usd: diamondValueUsd(balDiamonds), tl: diamondValueTl(balDiamonds, rate) };
    // Owed by the company's own Coins Bank (Canlı ayarlar › kasa_bank_ids; owners, 18 Dec 2026): diamond sales and
    // agency earnings sent to it, not given back and not marked paid yet, at the TL each was sold for. Once marked paid
    // they reach the panel as payouts (jeton.mjs markSalePaid); a seller's diamonds left their balance at the sale.
    const kasaNos = testIdsOf(live().kasaBankIds) ?? [];
    const [ks] = (
      await db.query(
        `SELECT count(*)::int AS n, coalesce(sum(t.diamonds), 0)::bigint AS diamonds, coalesce(sum(t.value_tl), 0) AS tl,
                count(*) FILTER (WHERE t.agency_id IS NOT NULL)::int AS agency_n, coalesce(sum(t.value_tl) FILTER (WHERE t.agency_id IS NOT NULL), 0) AS agency_tl
           FROM coin_transfers t JOIN users b ON b.id = t.to_user
          WHERE t.kind = 'diamond_sale' AND b.public_no::text = ANY($1::text[])
            AND NOT EXISTS (SELECT 1 FROM coin_transfers x WHERE x.reverses = t.id)
            AND NOT EXISTS (SELECT 1 FROM diamond_sale_paid p WHERE p.transfer = t.id)
            AND NOT EXISTS (SELECT 1 FROM ledger m WHERE m.user_id = t.from_user AND m.currency = 'diamond' AND m.ref = 'manual-refund:diamond_sale:' || t.id)`,
        [kasaNos],
      )
    ).rows;
    const kasaSales = { banks: kasaNos, count: ks.n, diamonds: Number(ks.diamonds), tl: Number(ks.tl), agency: { count: ks.agency_n, tl: Number(ks.agency_tl) } };
    const of = (play) => {
      const row = r.rows.find((x) => x.play === play);
      return Object.fromEntries(['pending', 'processing', 'requested', 'paid', 'rejected', 'cancelled'].map((k) => [k, bucket(row, k)]));
    };
    return { from, to, asOf: new Date().toISOString(), payUsdTry: rate, playMoney, twoPerson: twoPersonOn(), real: of(false), play: of(true), balance, kasaSales };
  },

  /**
   * Ödemeye başla: staff lock the request before they send the bank transfer. Re-checks the person (live ban, the
   * right to cash out now); a refusal is overridden only with force and a note. The same staffer again is a replay;
   * another one gets 409 already_processing (nobody sends it twice).
   */
  async 'POST /api/admin/withdrawals/start'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz talep');
    const force = b.force === true;
    const note = b.note === undefined || b.note === null || b.note === '' ? '' : text(b.note, 1, 300, 'Not');
    if (force && !note) throw new HttpError(400, 'Yine de ödemeye almak için nedenini yaz');
    const ip = clientIp(req);
    const w = await tx(async (c) => {
      const w = await lockRequest(c, id);
      notOwnRequest(a, w);
      if (w.status !== 'pending') throw new HttpError(409, 'Bu talep zaten sonuçlandı');
      if (w.processing_at) {
        if (w.processing_by === a.id) return w;
        const by = (await c.query('SELECT name FROM users WHERE id = $1', [w.processing_by])).rows[0]?.name ?? 'Başka bir yönetici';
        throw Object.assign(new HttpError(409, `Bu talebi ${by} ödemeye aldı; para gönderilmiş olabilir. İkinci kez gönderme.`), { extra: { code: 'already_processing' } });
      }
      if (PLAY_MONEY || w.play || (await everHadPlayMoney(c))) throw new HttpError(409, 'Bu sunucuda test jetonu var; çekim ödenemez, yalnızca reddedilebilir');
      // Ödeme güvenliği (finance-guard.mjs): no force passes these.
      await assertPayoutsOpen(c);
      if ((await limitsOf(c, w.user_id))?.blocked)
        throw Object.assign(new HttpError(409, 'Bu hesabın nakde çevirmesi durduruldu (Ödeme güvenliği › Hesap limitleri). Para gönderme; önce inceleyip hesabı açın.'), { extra: { code: 'payout_blocked' } });
      const ban = banOf(await liveBan(c, w.user_id));
      const cash = await cashOutOf(c, w.user_id);
      if (ban && !force) {
        throw Object.assign(new HttpError(409, `Bu hesap banlı (${ban.reason}, ${banUntilText(ban)}). Parayı gönderme; ödenecekse nedenini yazıp yine de ödemeye al.`), { extra: { code: 'account_banned', ban } });
      }
      if (!cash.allowed && !force)
        throw Object.assign(new HttpError(409, `Bu kişi şu an para çekemez: ${cash.why} Parayı gönderme; ödenecekse (ör. kural değişmeden önce açılmış talep) nedenini yazıp yine de ödemeye al.`), {
          extra: { code: 'not_eligible', why: cash.why, cashOut: cash.code },
        });
      // Held for review (finance-guard.mjs reviewOf): started only by a staffer who looked, with a note; with the
      // two-person rule someone else then pays it (same_actor below, decide).
      const reviewing = !!w.review && !w.released_at;
      if (reviewing && !force)
        throw Object.assign(new HttpError(409, `Bu talep otomatik güvenlik incelemesinde: ${reviewText(w.review)}. İnceledinse nedenini yazıp yine de ödemeye al; parayı başka bir yetkili onaylar.`), {
          extra: { code: 'under_review', review: w.review },
        });
      // The person's own books, checked again now (money-check.mjs checkAccount): nothing goes out for books that don't add up.
      await assertAccountVerified(c, w.user_id, `çekim talebi ${id}`);
      // The platform's daily total, last: it holds a lock until this commits.
      await assertDailyCap(c, Number(w.usd));
      // The payout rate is fixed now: the TL staff send next is the TL Ödendi writes (money audit Dec 2026).
      const rate = live().payoutUsdTry;
      const done = (
        await c.query(
          `UPDATE withdrawals SET processing_at = now(), processing_by = $2, processing_usd_try = $3,
                  released_at = CASE WHEN $4 THEN now() ELSE released_at END, released_by = CASE WHEN $4 THEN $2 ELSE released_by END,
                  release_note = CASE WHEN $4 THEN $5 ELSE release_note END
            WHERE id = $1 RETURNING *`,
          [id, a.id, rate, reviewing, note],
        )
      ).rows[0];
      const detail = { withdrawal: id, diamonds: Number(w.diamonds), usd: Number(w.usd), payUsdTry: rate, tl: payoutTl(Number(w.usd), rate), before: { processing: false }, after: { processing: true } };
      await audit(c, a.id, 'withdrawal.processing', w.user_id, { ...detail, forced: !!ban || !cash.allowed || reviewing, banned: !!ban, cashOut: cash.code, reviewed: reviewing ? w.review : undefined, note, ...panelDetail(a) }, ip);
      await financeLog(c, { actor: a.id, action: 'withdrawal.start', target: `withdrawal:${id}`, before: { processing: false }, after: { processing: true, payUsdTry: rate, tl: detail.tl }, detail: { user: w.user_id, diamonds: detail.diamonds, usd: detail.usd, reviewed: reviewing ? w.review : null, banned: !!ban, cashOut: cash.code, note, ...panelDetail(a) }, ip });
      return done;
    });
    return { withdrawal: { ...view(w), lockedUsdTry: rateOf(w), tlNow: payoutTl(Number(w.usd), rateOf(w)) } };
  },

  /**
   * approve = the owner paid it outside the app, after start (processing); a rejection gives the diamonds back.
   * Nobody decides their own; a request another staffer started is rejected only with force (they may be paying it).
   */
  async 'POST /api/admin/withdrawals/decide'(req) {
    const a = await admin(req);
    const b = await readJson(req);
    const id = int(b.id, 1, Number.MAX_SAFE_INTEGER);
    if (!id) throw new HttpError(400, 'Geçersiz talep');
    if (typeof b.approve !== 'boolean') throw new HttpError(400, 'approve true veya false olmalı');
    const note = b.note === undefined || b.note === null || b.note === '' ? '' : text(b.note, 1, 300, 'Not');
    if (!b.approve && !note) throw new HttpError(400, 'Ret nedeni gerekli');
    const ip = clientIp(req);
    const w = await tx(async (c) => {
      const w = await lockRequest(c, id);
      notOwnRequest(a, w);
      if (w.status !== 'pending') throw new HttpError(409, 'Bu talep zaten sonuçlandı');
      if (b.approve && (PLAY_MONEY || w.play || (await everHadPlayMoney(c)))) {
        throw new HttpError(409, 'Bu sunucuda test jetonu var; çekim ödenemez, yalnızca reddedilebilir');
      }
      if (b.approve && !w.processing_at)
        throw Object.assign(new HttpError(409, 'Önce talebi Ödemeye başla ile kilitle, parayı ondan sonra gönder; kilitli talebi kişi iptal edemez.'), { extra: { code: 'not_started' } });
      if (!b.approve && w.processing_at && w.processing_by !== a.id && b.force !== true)
        throw Object.assign(new HttpError(409, 'Bu talebi başka bir yönetici ödemeye aldı; para gönderilmiş olabilir. Önce onunla konuş; yine de reddedeceksen onayla.'), {
          extra: { code: 'processing_other' },
        });
      if (b.approve && twoPersonOn() && w.processing_by === a.id) throw Object.assign(new HttpError(409, SAME_ACTOR), { extra: { code: 'same_actor' } });
      // A Payoneer transfer on its way (or one Payoneer paid): its answer decides, not a hand (payoneer.mjs).
      await assertNoOpenPayoneer(c, 'withdrawal', id);
      if (b.approve) {
        // Ödeme güvenliği (finance-guard.mjs), again at the moment the money is confirmed sent.
        await assertPayoutsOpen(c);
        if ((await limitsOf(c, w.user_id))?.blocked)
          throw Object.assign(new HttpError(409, 'Bu hesabın nakde çevirmesi durduruldu (Ödeme güvenliği › Hesap limitleri). Para gönderildiyse destekle görüşün; gönderilmediyse göndermeyin.'), { extra: { code: 'payout_blocked' } });
        await assertAccountVerified(c, w.user_id, `çekim talebi ${id}`);
      }
      const status = b.approve ? 'paid' : 'rejected';
      // Paid: at the rate fixed when it was started (rateOf; one started before migration 207: the rate in effect).
      // The panel sends the rate it showed (payUsdTry): the fixed one, or, from an older panel, the list's rate in
      // effect, whose row already showed the fixed TL; any other is refused and nothing changes.
      const now = live().payoutUsdTry;
      const rate = rateOf(w, now);
      const cents = (x) => Math.round(x * 100);
      const shown = (x) => typeof x === 'number' && (cents(x) === cents(rate) || (w.processing_usd_try !== null && w.processing_usd_try !== undefined && cents(x) === cents(now)));
      if (b.approve && b.payUsdTry !== undefined && b.payUsdTry !== null && !shown(b.payUsdTry)) {
        throw Object.assign(new HttpError(409, 'Ödeme kuru değişti; yeni TL tutarını kontrol et'), { extra: { code: 'rate_changed', payUsdTry: rate, tl: payoutTl(Number(w.usd), rate) } });
      }
      if (b.approve) return settleWithdrawal(c, w, { actor: a.id, panel: panelDetail(a), note, ip, rate });
      const done = (await c.query('UPDATE withdrawals SET status = $2, note = $3, decided_by = $4, decided_at = now(), pay_usd_try = NULL, pay_tl = NULL WHERE id = $1 RETURNING *', [id, status, note, a.id])).rows[0];
      await giveBack(c, w, 'Para çekme talebi reddedildi', a.id);
      await financeLog(c, {
        actor: a.id,
        action: 'withdrawal.reject',
        target: `withdrawal:${id}`,
        before: { status: w.status, processing: !!w.processing_at },
        after: { status },
        detail: { user: w.user_id, diamonds: Number(w.diamonds), usd: Number(w.usd), note, startedBy: w.processing_by ?? null, ...panelDetail(a) },
        ip,
      });
      await audit(
        c,
        a.id,
        'withdrawal.reject',
        w.user_id,
        {
          withdrawal: id,
          diamonds: Number(w.diamonds),
          usd: Number(w.usd),
          note,
          before: { status: w.status, processing: !!w.processing_at, processingBy: w.processing_by ?? null },
          after: { status },
          ...panelDetail(a),
        },
        ip,
      );
      return done;
    });
    if (b.approve) tellPaid(w);
    else notify([w.user_id], { title: 'Çekim talebin reddedildi', body: `${fmt(Number(w.diamonds))} elmas hesabına geri döndü${note ? `: ${note}` : ''}`, data: { type: 'withdrawal', id } });
    return { withdrawal: view(w) };
  },
};

/**
 * Marks a started request paid inside the caller's transaction (the request locked): at `rate` (the one fixed when it
 * was started), the TL written on it, the finance panel's payout queued, the finance log and the audit. Staff's Ödendi
 * (decide) and a transfer Payoneer reports paid (payoneer.mjs, the staffer who sent it as actor) both end here.
 * `extra` goes into both records. Returns the updated row; tell the owner (tellPaid) after the commit.
 */
export async function settleWithdrawal(c, w, { actor, panel = {}, note = '', ip = '', rate = rateOf(w), extra = {} }) {
  const id = Number(w.id);
  const done = (
    await c.query("UPDATE withdrawals SET status = 'paid', note = $2, decided_by = $3, decided_at = now(), pay_usd_try = $4, pay_tl = $5 WHERE id = $1 RETURNING *", [
      id,
      note,
      actor,
      rate,
      payoutTl(Number(w.usd), rate),
    ])
  ).rows[0];
  // The finance panel books it as paid out (finance-sync.mjs), only once this decision commits.
  if (Number(done.pay_tl) > 0) await queueEvent(c, withdrawalPayout(done));
  const payTl = Number(done.pay_tl);
  await financeLog(c, {
    actor,
    action: 'withdrawal.paid',
    target: `withdrawal:${id}`,
    before: { status: w.status, processing: !!w.processing_at },
    after: { status: 'paid', payUsdTry: rate, payTl },
    detail: { user: w.user_id, diamonds: Number(w.diamonds), usd: Number(w.usd), note, startedBy: w.processing_by ?? null, ...extra, ...panel },
    ip,
  });
  await audit(
    c,
    actor,
    'withdrawal.paid',
    w.user_id,
    {
      withdrawal: id,
      diamonds: Number(w.diamonds),
      usd: Number(w.usd),
      payUsdTry: rate,
      payTl,
      note,
      before: { status: w.status, processing: !!w.processing_at, processingBy: w.processing_by ?? null },
      after: { status: 'paid' },
      ...extra,
      ...panel,
    },
    ip,
  );
  return done;
}

/** Tells the owner their request was paid (after the commit). */
export function tellPaid(w) {
  notify([w.user_id], { title: 'Ödemen yapıldı', body: `${fmt(Number(w.diamonds))} elmaslık çekim talebin ödendi`, data: { type: 'withdrawal', id: Number(w.id) } });
}
