// Ödeme güvenliği (finance-guard.mjs, docs/PARA_DENETIMI.md › Ödeme güvenliği), on a server with real money (payouts
// can be paid) and Çift onay at its default (on; the harness starts it off for the other features' tests):
//   - a wrong rate is never saved; a critical finance change waits for a second staff member;
//   - a request beyond the balance or a limit (per request, per day with Jeton Noktası sales, per account) moves nothing;
//   - requests sent at once, or the same one again, take the diamonds once; a payout is started and paid once;
//   - an unusual request waits for a review, started only with a note and paid by someone else;
//   - the platform's daily total, and the breaker (open: nothing is paid or sold; closed only by a super admin);
//   - everything lands in the chained finance log, which can't be changed; the history audit changes nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const KEY = 'g'.repeat(64);
// ALERT_CACHE_S 0: the health answer reads the warnings fresh; the disk and 5xx warnings of a test machine stay out.
const h = startApi({ ...stores.env, PANEL_API_KEY: KEY, ALLOW_DEV_AUTH: undefined, ALLOW_TEST_TOPUP: '0', LOCK_DAYS_STORE: '0', AGENCY_JOBS: '0', FINANCE_TWO_PERSON: undefined, ALERT_CACHE_S: '0', ALERT_DISK_FREE_PCT: '0', ALERT_5XX_15M: '0' });
const { call } = h;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const ref = () => `g${rnd(8)}`;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const IBAN = () => {
  const bban = Array.from({ length: 18 }, () => Math.floor(Math.random() * 10)).join('');
  const digits = `${bban}DE00`.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return `DE${String(98 - rest).padStart(2, '0')}${bban}`;
};
const ask = (who, diamonds, r = ref(), account = who.iban) => call('POST', '/api/wallet/withdraw', { diamonds, method: 'iban', details: { holder: 'Ada Yılmaz', account }, ref: r }, who.session);
const start = (id, who, extra = {}) => call('POST', '/api/admin/withdrawals/start', { id, ...extra }, who.session);
const decide = (body, who) => call('POST', '/api/admin/withdrawals/decide', body, who.session);
const sell = (who, diamonds, r = ref()) => call('POST', '/api/jeton/sell-diamonds', { bank: bank.user.id, diamonds, ref: r }, who.session);
const me = async (who) => (await ok(call('GET', '/api/me', null, who.session))).user;
const row = async (id) => (await ok(call('GET', '/api/admin/withdrawals?status=all', null, admin.session))).rows.find((x) => x.id === id);
const health = async () => (await ok(call('GET', '/api/health'))).warnings;
const log = async (action) => (await q('SELECT * FROM finance_log WHERE action = $1 ORDER BY id', [action]));
/** A host who may cash out, with `diamonds` that came in just now. */
const host = async (name, diamonds = 2_000_000) => {
  const a = await h.account(name);
  await q("UPDATE users SET gender = 'Kadın', woman_verified_at = now() WHERE id = $1", [a.user.id]);
  await h.credit(a.user.id, diamonds, { currency: 'diamond' });
  return { ...a, iban: IBAN() };
};
/** A host whose account is two months old (no "new account" sign); their requests here stay under the review threshold. */
const oldHost = async (name, diamonds = 2_000_000) => {
  const a = await host(name, diamonds);
  await q("UPDATE users SET created_at = now() - interval '60 days' WHERE id = $1", [a.user.id]);
  return a;
};

/** A call from Finance Control as panel user `who` (panel.mjs). */
async function panel(method, path, body, who) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': Buffer.from(JSON.stringify(who)).toString('base64url') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const FINANCE = { id: 51, email: 'finans@panel.test', name: 'Finans Yöneticisi', role: 'finance_manager', perms: ['app.withdrawals', 'app.live_settings'] };
const SUPER = { id: 52, email: 'super@panel.test', name: 'Süper Yönetici', role: 'super_admin', perms: ['app.withdrawals', 'app.live_settings'] };

/** One save of live settings as `as` (an app session, or a panel user): [status, body]. */
async function save(changes, as, extra = {}) {
  const v = (await ok(call('GET', '/api/admin/live-settings', null, admin.session))).v;
  const body = { changes, reason: 'Ödeme güvenliği testi', baseV: v, confirm: true, ...extra };
  return as.email ? panel('POST', '/api/admin/live-settings', body, as) : call('POST', '/api/admin/live-settings', body, as.session);
}
const effective = async (key) => (await ok(call('GET', '/api/admin/live-settings', null, admin.session))).settings.find((x) => x.key === key).effective;

let admin, admin2, admin3, bank;

describe('Ödeme güvenliği', () => {
  test('hazırlık', async () => {
    [admin, admin2, admin3] = await Promise.all([h.account('Finans 1', 'admin'), h.account('Finans 2', 'admin'), h.account('Finans 3', 'admin')]);
    bank = await h.account('Jeton Noktası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
    // Para çek and sales start out open: nothing is open in the breaker, and no account has its own limits.
    const g = await ok(call('GET', '/api/admin/finance/guard', null, admin.session));
    assert.equal(g.breaker.open, false);
    assert.equal(g.limits.financeTwoPerson, true);
    assert.deepEqual(g.accounts, []);
  });

  test('hatalı kur ve mantıksız oran kaydedilmez (ikinci onaya bile gelmez)', async () => {
    for (const [changes, re] of [
      [{ payout_usd_try: 500 }, /30,00 ile 100,00/],
      [{ payout_usd_try: 60 }, /en çok %10/],
      [{ payout_usd_try: 49.123 }, /2 ondalık/],
      [{ diamonds_per_usd: 100 }, /en çok %25/],
      [{ exchange_usd_try: -5 }, /40,00 ile 75,00/],
      [{ coin_value_tl: 'yüz' }, /sayı/],
      // Settings that together make Çevir pay 0,9 coin or more per diamond: live-settings.test.mjs (Çevir settings together).
    ]) {
      const [st, j] = await save(changes, admin);
      assert.equal(st, 400, JSON.stringify(changes));
      assert.match(j.error, re, JSON.stringify(changes));
    }
    assert.equal(await effective('payout_usd_try'), 49);
    assert.equal((await q('SELECT count(*)::int AS n FROM live_settings_proposals'))[0].n, 0, 'reddedilen değişiklik öneri bile olmaz');
  });

  test('çift onay: kur değişikliği ikinci yöneticinin aynı kaydıyla geçerli olur; kimse kendi önerisini onaylamaz', async () => {
    const [st, j] = await save({ payout_usd_try: 50 }, admin);
    assert.equal(st, 409);
    assert.equal(j.code, 'approval_needed');
    assert.deepEqual(j.critical, ['payout_usd_try']);
    assert.equal(await effective('payout_usd_try'), 49, 'onaylanmadan geçerli olmaz');
    // The same staffer again: the same proposal, not a second one; deciding it is refused.
    const [st2, j2] = await save({ payout_usd_try: 50 }, admin);
    assert.equal(st2, 409);
    assert.equal(j2.proposal.id, j.proposal.id);
    const [st3, j3] = await call('POST', '/api/admin/live-settings/proposals/decide', { id: j.proposal.id, approve: true }, admin.session);
    assert.equal(st3, 403);
    assert.equal(j3.code, 'own_proposal');
    // A dry run tells the second staffer it needs approval.
    const [, dry] = await save({ payout_usd_try: 50 }, admin2, { dryRun: true });
    assert.equal(dry.needsApproval, true);
    const done = await ok(save({ payout_usd_try: 50 }, admin2), 'ikinci yönetici');
    assert.equal(done.approved, j.proposal.id);
    assert.equal(await effective('payout_usd_try'), 50);
    const p = (await q('SELECT * FROM live_settings_proposals WHERE id = $1', [j.proposal.id]))[0];
    assert.deepEqual([p.status, p.decided_by, p.proposed_by], ['approved', admin2.user.id, admin.user.id]);
    // Eski ve yeni değer, kim, ne zaman: in the chained finance log and the audit log.
    const [proposed] = await log('settings.proposed');
    const [approved] = await log('settings.approved');
    assert.deepEqual([proposed.actor, proposed.before, proposed.after], [admin.user.id, { payout_usd_try: 49 }, { payout_usd_try: 50 }]);
    assert.deepEqual([approved.actor, approved.before, approved.after, approved.detail.proposedBy], [admin2.user.id, { payout_usd_try: 49 }, { payout_usd_try: 50 }, admin.user.id]);
    assert.ok(approved.created_at instanceof Date);
  });

  test('çift onay: sınırı sıkılaştırmak hemen geçer, gevşetmek onay bekler; ret ve geçersiz kalan öneri', async () => {
    await ok(save({ withdraw_daily_diamonds: 1_000_000 }, admin), 'sıkılaştırma tek kişiyle');
    assert.equal(await effective('withdraw_daily_diamonds'), 1_000_000);
    const [st, j] = await save({ withdraw_daily_diamonds: 5_000_000 }, admin);
    assert.equal(st, 409);
    // Approved through the proposal list instead of saving it again.
    const list = await ok(call('GET', '/api/admin/live-settings/proposals', null, admin2.session));
    assert.ok(list.proposals.some((x) => x.id === j.proposal.id && x.changes[0].key === 'withdraw_daily_diamonds'));
    await ok(call('POST', '/api/admin/live-settings/proposals/decide', { id: j.proposal.id, approve: true, note: 'Kontrol ettim' }, admin2.session), 'onay');
    assert.equal(await effective('withdraw_daily_diamonds'), 5_000_000);

    // A rejection needs a reason and changes nothing.
    const [, r] = await save({ coin_value_tl: 230 }, admin);
    assert.equal((await call('POST', '/api/admin/live-settings/proposals/decide', { id: r.proposal.id, approve: false }, admin2.session))[0], 400);
    const rej = await ok(call('POST', '/api/admin/live-settings/proposals/decide', { id: r.proposal.id, approve: false, note: 'Yanlış değer' }, admin2.session));
    assert.equal(rej.proposal.status, 'rejected');
    assert.equal(await effective('coin_value_tl'), 220);

    // Two proposals for one key: once one is applied, the other was made on a value that is no longer there.
    const [, p1] = await save({ payout_usd_try: 51 }, admin);
    const [, p2] = await save({ payout_usd_try: 52 }, admin2);
    await ok(save({ payout_usd_try: 52 }, admin), 'p2 onayı');
    const [st3, j3] = await call('POST', '/api/admin/live-settings/proposals/decide', { id: p1.proposal.id, approve: true }, admin2.session);
    assert.equal(st3, 409);
    assert.equal(j3.code, 'stale_proposal');
    assert.equal(await effective('payout_usd_try'), 52);
    assert.equal((await q('SELECT status FROM live_settings_proposals WHERE id = $1', [p1.proposal.id]))[0].status, 'stale');
    assert.ok(p2.proposal.id);
  });

  test('çift onay: panelde aynı kişiye ait uygulama hesabı onaylayamaz; yalnız Süper yönetici kapatır', async () => {
    const mine = { ...FINANCE, appUsers: [admin3.user.id] };
    const [st, j] = await save({ jeton_wholesale_tl: 230 }, mine);
    assert.equal(st, 409, j.error);
    // The app account the panel says is theirs saves the same: still theirs, so still waiting.
    const [st2, j2] = await save({ jeton_wholesale_tl: 230 }, admin3);
    assert.equal(st2, 409);
    assert.equal(j2.proposal.id, j.proposal.id);
    assert.equal(await effective('jeton_wholesale_tl'), 220);
    // Turning the rule off: refused for a finance manager, done by a super admin, and then one person saves.
    const [st3, j3] = await save({ finance_two_person: 0 }, FINANCE);
    assert.equal(st3, 403);
    assert.equal(j3.code, 'super_only');
    await ok(save({ finance_two_person: 0 }, SUPER), 'süper kapatır');
    await ok(save({ payout_usd_try: 49 }, admin), 'kapalıyken tek kişi');
    assert.equal(await effective('payout_usd_try'), 49);
    // Back on: tightening, one person.
    await ok(save({ finance_two_person: 1 }, admin), 'yeniden aç');
    const offs = await log('settings.set');
    assert.ok(offs.some((x) => x.after.finance_two_person === 0 && x.detail.panelUser?.role === 'super_admin'));
  });

  test('aşırı tutar ödenmez: bakiyeden fazlası, alt sınırın altı, hesaba özel sınır ve engel', async () => {
    const ada = await oldHost('Ada', 300_000);
    let [st, j] = await ask(ada, 400_000);
    assert.equal(st, 409);
    assert.match(j.error, /Bakiye yetersiz|çekilebilir/);
    [st] = await ask(ada, 9_999);
    assert.equal(st, 400);
    assert.equal((await me(ada)).diamonds, 300_000, 'hiçbir şey düşmedi');
    // An account's own limits (staff, with a note); nobody sets their own.
    assert.equal((await call('POST', '/api/admin/finance/limits', { user: admin.user.id, perRequest: 0, note: 'Kendi hesabım' }, admin.session))[0], 403);
    await ok(call('POST', '/api/admin/finance/limits', { user: ada.user.id, perRequest: 20_000, note: 'Yeni yayıncı, düşük sınır' }, admin.session), 'sınır');
    [st, j] = await ask(ada, 30_000);
    assert.deepEqual([st, j.code], [400, 'limit_request']);
    await ok(call('POST', '/api/admin/finance/limits', { user: ada.user.id, blocked: true, note: 'Şüpheli hesap' }, admin.session), 'engel');
    [st, j] = await ask(ada, 10_000);
    assert.deepEqual([st, j.code], [403, 'payout_blocked']);
    [st, j] = await sell(ada, 10_000);
    assert.deepEqual([st, j.code], [403, 'payout_blocked']);
    const lim = await ok(call('GET', `/api/admin/finance/limits?user=${ada.user.id}`, null, admin2.session));
    assert.deepEqual([lim.limits.blocked, lim.limits.perRequest, lim.history.length], [true, 20_000, 2], 'engel önceki sınırı korur');
    await ok(call('POST', '/api/admin/finance/limits', { user: ada.user.id, blocked: false, perRequest: null, note: 'İncelendi' }, admin2.session), 'aç');
    await ok(ask(ada, 30_000), 'açıldıktan sonra');
    assert.equal((await me(ada)).diamonds, 270_000);
  });

  test('günlük sınır: çekim ve Jeton Noktası bozdurması birlikte sayılır', async () => {
    const bea = await oldHost('Bea', 1_000_000);
    await ok(save({ withdraw_daily_diamonds: 100_000 }, admin), 'sıkılaştır');
    await ok(sell(bea, 60_000), 'bozdurma');
    let [st, j] = await ask(bea, 50_000);
    assert.deepEqual([st, j.code, j.left], [409, 'daily_limit', 40_000]);
    [st, j] = await sell(bea, 50_000);
    assert.deepEqual([st, j.code], [409, 'daily_limit']);
    await ok(ask(bea, 40_000), 'kalan kadar');
    assert.equal((await me(bea)).diamonds, 900_000);
    await h.setLive({ withdraw_daily_diamonds: 5_000_000 });
  });

  test('aynı anda gönderilen çekimler elmasları bir kez alır; aynı istek tekrarı bir kez işlenir', async () => {
    const cem = await oldHost('Cem', 500_000);
    const answers = await Promise.all(Array.from({ length: 8 }, () => ask(cem, 100_000)));
    assert.equal(answers.filter(([st]) => st === 200).length, 1, JSON.stringify(answers.map(([st, j]) => [st, j.error])));
    assert.ok(answers.filter(([st]) => st !== 200).every(([st]) => st === 409));
    assert.equal((await me(cem)).diamonds, 400_000);
    const id = answers.find(([st]) => st === 200)[1].withdrawal.id;
    await ok(call('POST', '/api/wallet/withdrawals/cancel', { id }, cem.session), 'iptal');
    const same = ref();
    const again = await Promise.all(Array.from({ length: 8 }, () => ask(cem, 100_000, same)));
    assert.ok(again.every(([st]) => st === 200), JSON.stringify(again.map(([st, j]) => [st, j.error])));
    assert.equal(again.filter(([, j]) => !j.replay).length, 1);
    assert.equal((await me(cem)).diamonds, 400_000);
    assert.equal((await q("SELECT count(*)::int AS n FROM withdrawals WHERE user_id = $1 AND status = 'pending'", [cem.user.id]))[0].n, 1);
  });

  test('mükerrer ödeme yok: aynı anda ödemeye alma ve aynı anda ödendi işaretleme bir kez geçer; TL tam kuruş', async () => {
    const dila = await oldHost('Dila', 500_000);
    const w = (await ok(ask(dila, 100_030))).withdrawal;
    assert.equal(w.usd, 100.03, '100.030 elmas = 100,03 USD (eskiden 100,02)');
    const starts = await Promise.all([start(w.id, admin), start(w.id, admin2), start(w.id, admin3)]);
    const won = starts.filter(([st]) => st === 200);
    assert.ok(won.length >= 1);
    const starter = (await row(w.id)).processingBy.id;
    // Everyone but the one who got it is refused (already_processing); the starter again is a replay.
    assert.ok(starts.every(([st, j]) => st === 200 || j.code === 'already_processing'));
    const payers = [admin, admin2, admin3].filter((x) => x.user.id !== starter);
    const pays = await Promise.all([...payers, ...payers].map((x) => decide({ id: w.id, approve: true }, x)));
    assert.equal(pays.filter(([st]) => st === 200).length, 1, JSON.stringify(pays.map(([st, j]) => [st, j.error])));
    const paid = await row(w.id);
    // 100,03 USD × 49,00 = 4.901,47 TL, to the kuruş.
    assert.deepEqual([paid.status, paid.payTl, paid.payUsdTry], ['paid', 4901.47, 49]);
    assert.equal((await log('withdrawal.paid')).filter((x) => x.target === `withdrawal:${w.id}`).length, 1);
    assert.equal((await log('withdrawal.start')).filter((x) => x.target === `withdrawal:${w.id}`).length, 1);
  });

  test('olağan dışı talep incelemeye alınır: notla ödemeye alınır, başka yetkili öder; bozdurma reddedilir', async () => {
    // New, and every diamond came in the last minutes: two signs.
    const ece = await host('Ece', 1_000_000);
    const w = (await ok(ask(ece, 400_000))).withdrawal;
    assert.equal(w.underReview, true, 'kişi incelemede olduğunu görür');
    const r = await row(w.id);
    assert.deepEqual(r.review.map((x) => x.code).sort(), ['new_account', 'spike']);
    // A panel that knows nothing of reviews still asks for a written reason: the row reads as not payable now.
    assert.deepEqual([r.cashOut.allowed, r.cashOut.code, r.underReview], [false, 'under_review', true]);
    assert.match(r.cashOut.why, /Güvenlik incelemesi: .*yeni hesap/);
    assert.ok((await health()).includes('payout_review'));
    assert.equal((await log('withdrawal.review')).filter((x) => x.target === `withdrawal:${w.id}`).length, 1);
    let [st, j] = await start(w.id, admin);
    assert.deepEqual([st, j.code], [409, 'under_review']);
    assert.match(j.error, /yeni hesap/);
    [st] = await start(w.id, admin, { force: true });
    assert.equal(st, 400, 'not olmadan zorlanmaz');
    await ok(start(w.id, admin, { force: true, note: 'Yayıncıyla görüştüm, gelir gerçek' }), 'incelendi');
    const started = await row(w.id);
    assert.deepEqual([started.underReview, started.releasedBy, started.releaseNote], [false, admin.user.id, 'Yayıncıyla görüştüm, gelir gerçek']);
    [st, j] = await decide({ id: w.id, approve: true }, admin);
    assert.deepEqual([st, j.code], [409, 'same_actor']);
    await ok(decide({ id: w.id, approve: true }, admin2), 'ikinci kişi öder');
    assert.ok(!(await health()).includes('payout_review'));
    // A sale, where nobody looks first, is refused; Para Çek stays the way.
    [st, j] = await sell(ece, 400_000);
    assert.deepEqual([st, j.code], [409, 'under_review']);
    assert.equal((await me(ece)).diamonds, 600_000);
    assert.equal((await log('sale.refused')).length, 1);
    // A small one passes: the threshold (300 USD) keeps everyday cash-outs out of review.
    await ok(sell(ece, 50_000), 'küçük bozdurma');
  });

  test('platformun günlük ödeme tavanı: dolunca yeni talep ödemeye alınamaz', async () => {
    const g = await ok(call('GET', '/api/admin/finance/guard', null, admin.session));
    const used = g.today.withdrawalsUsd + g.today.agenciesUsd;
    const cap = Math.ceil((used + 100) / 100) * 100;
    await ok(save({ payout_daily_usd: cap }, admin), 'tavan');
    const [fio, gul] = await Promise.all([oldHost('Fio', 200_000), oldHost('Gül', 200_000)]);
    const a = (await ok(ask(fio, 100_000))).withdrawal;
    const b = (await ok(ask(gul, 100_000))).withdrawal;
    await ok(start(a.id, admin), 'sığan');
    const [st, j] = await start(b.id, admin);
    assert.deepEqual([st, j.code], [409, 'daily_cap']);
    assert.equal((await row(b.id)).processing, false);
    // Raising it back is a loosening: two staff members.
    await h.setLive({ payout_daily_usd: 25_000 });
    await ok(start(b.id, admin), 'tavan açılınca');
  });

  test('acil durdurma: açıkken ödeme ve bozdurma durur, talep ve ret sürer; yalnız Süper yönetici kaldırır', async () => {
    const hale = await oldHost('Hale', 500_000);
    const w1 = (await ok(ask(hale, 50_000))).withdrawal;
    await ok(start(w1.id, admin), 'önceden ödemeye alınan');
    const [st0, opened] = await panel('POST', '/api/admin/finance/breaker', { open: true, reason: 'Kur hatası şüphesi' }, FINANCE);
    assert.equal(st0, 200, opened.error);
    assert.equal(opened.breaker.open, true);
    assert.ok((await health()).includes('payouts_paused'));
    let [st, j] = await decide({ id: w1.id, approve: true }, admin2);
    assert.deepEqual([st, j.code], [409, 'payouts_paused']);
    [st, j] = await sell(hale, 20_000);
    assert.deepEqual([st, j.code], [409, 'payouts_paused']);
    assert.match(j.error, /güvende/);
    // Rejecting gives the diamonds back; a new request only holds them.
    await ok(decide({ id: w1.id, approve: false, note: 'Durdurma sırasında iptal', force: true }, admin), 'ret');
    const w2 = (await ok(ask(hale, 50_000))).withdrawal;
    [st, j] = await start(w2.id, admin);
    assert.deepEqual([st, j.code], [409, 'payouts_paused']);
    assert.equal((await me(hale)).diamonds, 450_000);
    // Lifting it: never a finance manager; a super admin once the money checks are clean.
    [st, j] = await panel('POST', '/api/admin/finance/breaker', { open: false, reason: 'Kontrol edildi' }, FINANCE);
    assert.deepEqual([st, j.code], [403, 'super_only']);
    const closed = (await panel('POST', '/api/admin/finance/breaker', { open: false, reason: 'Kur doğru, para denetimi temiz' }, SUPER))[1];
    assert.equal(closed.breaker.open, false, closed.error);
    await ok(start(w2.id, admin), 'yeniden açık');
    assert.deepEqual((await log('breaker.open')).map((x) => x.detail.panelUser?.id), [51]);
    assert.deepEqual((await log('breaker.close')).map((x) => x.detail.panelUser?.id), [52]);
  });

  test('finans kaydı değiştirilemez, zinciri tutar; geçmiş denetimi hiçbir kaydı değiştirmeden raporlar', async () => {
    const l = await ok(call('GET', '/api/admin/finance/log?limit=200', null, admin.session));
    assert.equal(l.chain.ok, true, JSON.stringify(l.chain.problems));
    assert.ok(l.rows.length >= 10);
    await assert.rejects(h.sql.query("UPDATE finance_log SET detail = '{}' WHERE id = (SELECT min(id) FROM finance_log)"), /değiştirilemez/);
    await assert.rejects(h.sql.query('DELETE FROM finance_log'), /değiştirilemez/);
    await assert.rejects(h.sql.query('UPDATE payout_breaker SET open = false'), /değiştirilemez/);
    await assert.rejects(h.sql.query("UPDATE live_settings_proposals SET changes = '[]' WHERE status <> 'pending'"), /değiştirilemez/);
    const before = (await q('SELECT count(*)::int AS n, coalesce(sum(amount), 0)::bigint AS s FROM ledger'))[0];
    const a = await ok(call('POST', '/api/admin/finance/audit', { wait: true }, admin.session));
    assert.deepEqual([a.audit.count, a.audit.problems, a.audit.error], [0, [], null]);
    assert.deepEqual((await q('SELECT count(*)::int AS n, coalesce(sum(amount), 0)::bigint AS s FROM ledger'))[0], before);
    assert.equal((await ok(call('GET', '/api/admin/finance/audits', null, admin2.session))).audits.length, 1);
  });
});
