// Money that leaves the system, raced: the same kind of random mix as money-fuzz.test.mjs on a server like production
// (no test coins, a local stand-in for Google Play: fake-stores.mjs), so Para Çek requests are really paid, agencies
// ask for and get their payouts and streamers sell diamonds to a Jeton Noktası, while store purchases and refunds,
// gifts, Çevir, bonds, the weekly bonus and staff corrections move the same accounts. A request answers only as its
// label says (LABELS), every label goes through, and the money checks after this file must find every coin and
// diamond. Beside them: a paid request never came back, each was started first and is told to the finance panel once.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { assertFuzz, runFuzz, seeded } from './fuzz-run.mjs';
import { rnd, startApi } from './harness.mjs';
import { weekStartOf } from '../host-bonus-rules.mjs';

const stores = await fakeStores();
const h = startApi({
  ...stores.env,
  ALLOW_DEV_AUTH: undefined,
  ALLOW_TEST_TOPUP: '0',
  // Locks of 0 days: gifted diamonds can leave at once, so a refund races the withdrawal that took them.
  LOCK_DAYS_STORE: '0',
  LOCK_DAYS_JETON: '0',
  GOOGLE_VOIDED_POLL_MIN: '0.01',
  BOND_SWEEP_MS: '200',
  HOLD_SWEEP_MS: '200',
  AGENCY_JOBS: '0',
  HOST_BONUS_JOBS: '0',
  HOST_BONUS_TEST_CLOCK: '1', HOST_BONUS_TEST_MIN: '100',
});
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const { start: startSeed, random, pick } = seeded();
const OPS = Number(process.env.MONEY_FUZZ_OPS ?? 600);
const ref = () => `p${rnd(8)}`;

/**
 * How each request may answer besides 200 (fuzz-run.mjs): anything else fails the run, and each must go through. `after`:
 * the requests it waits for, sent before it while it hasn't gone through.
 */
const LABELS = {
  // 429: at most 10 store checks a minute per account.
  'mağaza alımı': { refuse: [429] },
  'iade': { refuse: [409], after: ['mağaza alımı'] },
  'hediye': { refuse: [409] },
  'çevir': { refuse: [409] },
  'bağ isteği': { refuse: [409, 429] },
  'bağ cevabı': { refuse: [409, 410], after: ['bağ isteği'] },
  'bağ geri alma': { refuse: [409], after: ['bağ isteği'] },
  'elmas bozdurma': { refuse: [409] },
  'banka çevirmesi': { refuse: [409] },
  'jeton noktası satışı': { refuse: [409] },
  'yönetim yüklemesi': { refuse: [] },
  'yükleme geri alma': { refuse: [409], after: ['yönetim yüklemesi'] },
  'çekim talebi': { refuse: [409] },
  'çekim iptali': { refuse: [409], after: ['çekim talebi'] },
  'çekim ödemeye alma': { refuse: [409], after: ['çekim talebi'] },
  'çekim ödendi': { refuse: [409], after: ['çekim talebi', 'çekim ödemeye alma'] },
  'çekim reddi': { refuse: [409], after: ['çekim talebi'] },
  'banka çekimi': { refuse: [403], never: true },
  'ajans geliri': { refuse: [] },
  'ajans düzeltmesi': { refuse: [] },
  // 404: the commission has nothing left to reverse.
  'komisyon ters kaydı': { refuse: [404] },
  'ajans ödeme talebi': { refuse: [409] },
  // Hak edişi Jeton Noktası'na (payouts/bank): nothing payable, a payout request holds it, or so much that staff look at
  // it first. A request takes all that waits: once it is paid, one new earning is small enough again.
  'ajans jeton noktası': { refuse: [409], after: ['ajans ödeme talebi', 'ajans ödemesi onayı', 'ajans ödemesi ödendi', 'ajans geliri'] },
  // 404: no longer waiting (approved, or ended). An approved one is paid first: an agency has one request open at a time.
  'ajans ödeme iptali': { refuse: [404], after: ['ajans ödemesi ödendi', 'ajans ödeme talebi'] },
  'ajans ödemesi onayı': { refuse: [409], after: ['ajans ödeme talebi'] },
  // 403: the one who approved it can't also mark it paid.
  'ajans ödemesi ödendi': { refuse: [403, 409], after: ['ajans ödeme talebi', 'ajans ödemesi onayı'] },
  'ajans ödemesi reddi': { refuse: [409], after: ['ajans ödeme talebi', 'ajans ödemesi onayı'] },
  'bonus haftası': { refuse: [429] },
  'bonus ödeme': { refuse: [409, 429] },
  'bonus geri alma': { refuse: [409, 429] },
};

describe('Para: ödeme yapan sunucuda aynı anda rastgele işlemler', () => {
  // Elmas bozdurma alt sınırı (Canlı ayarlar › sell_min_usd, 10 USD) off for the whole file: the sales here are of
  // 1.000 diamonds or so and test other rules (the limit itself: sell-min.test.mjs).
  before(() => h.setLive({ sell_min_usd: 0 }));
  test(`${OPS} işlem, 8'er 8'er aynı anda: çekim ve ajans ödemesi gerçekten ödenir, her cevap beklenen, para yerinde kalır`, async () => {
    const admins = await Promise.all(['Yönetici Bir', 'Yönetici İki', 'Yönetici Üç'].map((n) => h.account(n, 'admin')));
    const people = await Promise.all(Array.from({ length: 8 }, (_, i) => h.account(`Kişi ${i}`)));
    const women = people.slice(0, 5); // streamers the centre holds (streamer-rule.mjs): they may take money out
    await q("UPDATE users SET gender = CASE WHEN id = ANY($1::uuid[]) THEN 'Kadın' ELSE 'Erkek' END, created_at = now() - interval '10 days' WHERE id = ANY($2::uuid[])", [women.map((x) => x.user.id), people.map((x) => x.user.id)]);
    const personOf = (id) => people.find((p) => p.user.id === id);
    const other = (u) => {
      for (;;) {
        const x = pick(people);
        if (x !== u) return x;
      }
    };
    for (const p of people) await h.credit(p.user.id, 60_000, { channel: 'google' });
    for (const w of women) await h.credit(w.user.id, 60_000, { currency: 'diamond' });
    const bank = await h.account('Jeton Noktası');
    await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admins[0].session), 'banka');
    await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 500_000, paymentRef: 'DEKONT-1', ref: ref() }, admins[0].session), 'toptan');
    const live0 = await ok(call('GET', '/api/admin/live-settings', null, admins[0].session), 'canlı ayarlar');
    const changes = { host_weekly_bonus: { on: true, tiers: [{ from: 100, bonus: 50 }, { from: 1000, bonus: 300 }, { from: 5000, bonus: 1500 }] } };
    await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Para testi', baseV: live0.v, confirm: true }, admins[0].session), 'bonus baremi');
    // The shelf's gifts anyone may send, without the profile marks (money-fuzz.test.mjs has those).
    const gifts = (await ok(call('GET', '/api/catalog?gifts=2'), 'katalog')).gifts.filter((g) => !g.minSvip && g.price >= 100 && g.price <= 3000 && !g.mark);
    assert.ok(gifts.length >= 1);

    // Two agencies with a streamer each and earnings of a closed period (the job that closes one after its end is off).
    const agencies = [];
    for (const i of [0, 1]) {
      const owner = await h.account(`Ajans Sahibi ${i}`);
      const a = (await ok(call('POST', '/api/admin/agency/create', { name: `Para Ajansı ${i ? 'Deniz' : 'Yıldız'}`, owner: owner.user.id }, admins[0].session), 'ajans')).agency;
      await q("UPDATE agencies SET status = 'approved' WHERE id = $1", [a.id]);
      await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [women[i].user.id, a.id]);
      agencies.push({ id: a.id, owner, streamer: women[i] });
    }
    const income = (a) => ['ajans geliri', 'POST', '/api/admin/agency/income', { streamer: a.streamer.user.id, type: 'gift', diamonds: pick([40_000, 60_000]), ref: ref() }, pick(admins).session];
    for (const a of agencies) await ok(call(...income(a).slice(1)), 'ilk gelir');
    for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
    const payoutIn = async (statuses) => (await q('SELECT id, agency_id FROM agency_payouts WHERE status = ANY($1::text[]) ORDER BY random() LIMIT 1', [statuses]))[0];
    const askPayout = (a) => ['ajans ödeme talebi', 'POST', '/api/agency/payouts/request', { id: a.id, currency: pick(['USD', 'TRY']), ref: ref() }, a.owner.session];
    const toBank = (a) => ['ajans jeton noktası', 'POST', '/api/agency/payouts/bank', { id: a.id, bank: bank.user.id, ref: ref() }, a.owner.session];
    const decidePayout = (label, p, body) => [label, 'POST', '/api/admin/agency/payouts/decide', { payoutId: Number(p.id), ...body }, pick(admins).session];
    const approvePayout = (p) => decidePayout('ajans ödemesi onayı', p, { action: 'approve' });
    /** A request on a payout waiting for it; none waits: the step before it. */
    const payoutStep = async (statuses, make) => {
      const p = await payoutIn(statuses);
      if (p) return make(p);
      const before = statuses.includes('pending') ? null : await payoutIn(['pending']);
      if (before) return approvePayout(before);
      return random() < 0.5 ? askPayout(pick(agencies)) : income(pick(agencies));
    };

    const askOut = () => {
      const w = pick(women);
      return ['çekim talebi', 'POST', '/api/wallet/withdraw', { diamonds: pick([10_000, 12_000, 20_000]), method: 'other', details: { holder: 'Ada Yılmaz', account: `hesap ${w.user.id.slice(0, 8)}` }, ref: ref() }, w.session];
    };
    const requestIn = async (processing) => (await q(`SELECT id, user_id, processing_by FROM withdrawals WHERE status = 'pending' AND (processing_at IS NOT NULL) = ANY($1::boolean[]) ORDER BY random() LIMIT 1`, [processing]))[0];
    const decide = (label, x, body, a = pick(admins)) => [label, 'POST', '/api/admin/withdrawals/decide', { id: Number(x.id), ...body }, a.session];
    const startPay = (x, a = pick(admins)) => ['çekim ödemeye alma', 'POST', '/api/admin/withdrawals/start', { id: Number(x.id) }, a.session];
    // Two people (withdraw_two_person): mostly someone other than the starter; now and then the starter (refused).
    const paid = (x) => decide('çekim ödendi', x, { approve: true, note: 'Havale yapıldı', ...(random() < 0.2 && { payUsdTry: 48 }) }, random() < 0.15 ? pick(admins) : pick(admins.filter((a) => a.user.id !== x.processing_by)));
    const reject = (x) => decide('çekim reddi', x, { approve: false, note: 'Bilgiler eksik', force: random() < 0.5 });
    const cancel = (x) => ['çekim iptali', 'POST', '/api/wallet/withdrawals/cancel', { id: Number(x.id) }, personOf(x.user_id).session];

    const week = weekStartOf();
    const closeWeek = (days) => ['bonus haftası', 'POST', '/api/admin/host-bonus/run', { at: new Date(Date.now() + days * 86_400_000).toISOString() }, pick(admins).session];
    const pendingBond = async () => (await q("SELECT id, a, b FROM bonds WHERE status = 'pending' ORDER BY random() LIMIT 1"))[0];

    const MIX = [
      [6, ['mağaza alımı'], async (u) => ['mağaza alımı', 'POST', '/api/wallet/purchase', { platform: 'android', productId: pick(['coins_1000', 'coins_5000']), token: `paid${rnd(12)}` }, u.session]],
      // A purchase refunded by staff, or read as voided from Google by the round that runs all along.
      [4, ['iade'], async () => {
        const [p] = await q("SELECT id, transaction_id FROM purchases WHERE status <> 'refunded' ORDER BY random() LIMIT 1");
        if (!p) return null;
        if (random() < 0.4) return void stores.voided.push({ orderId: p.transaction_id, voidedTimeMillis: String(Date.now()), voidedReason: pick([1, 7]) });
        return ['iade', 'POST', '/api/admin/purchases/refund', { purchase: Number(p.id) }, pick(admins).session];
      }],
      [14, ['hediye'], async (u) => {
        const g = pick(gifts);
        return ['hediye', 'POST', '/api/gifts/send', { to: other(u).user.id, giftId: g.id, count: 1, price: g.price, place: 'profile', ref: ref() }, u.session];
      }],
      [6, ['çevir'], async (u) => ['çevir', 'POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: pick([100, 1000, 5000]), ref: ref() }, u.session]],
      [4, ['bağ isteği'], async (u) => ['bağ isteği', 'POST', '/api/bonds/request', { to: other(u).user.id, kind: pick(['kardes', 'kanka']), ref: ref() }, u.session]],
      [4, ['bağ cevabı'], async () => {
        const x = await pendingBond();
        return x ? ['bağ cevabı', 'POST', '/api/bonds/respond', { id: Number(x.id), accept: random() < 0.5 }, personOf(x.b).session] : null;
      }],
      [2, ['bağ geri alma'], async () => {
        const x = await pendingBond();
        return x ? ['bağ geri alma', 'POST', '/api/bonds/withdraw', { id: Number(x.id) }, personOf(x.a).session] : null;
      }],
      [5, ['elmas bozdurma'], async () => ['elmas bozdurma', 'POST', '/api/jeton/sell-diamonds', { bank: bank.user.id, diamonds: pick([500, 1000, 4000]), ref: ref() }, pick(women).session]],
      [3, ['banka çevirmesi'], async () => ['banka çevirmesi', 'POST', '/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: pick([100, 500]), ref: ref() }, bank.session]],
      // A Jeton Noktası's bought diamonds never leave as money.
      [1, ['banka çekimi'], async () => ['banka çekimi', 'POST', '/api/wallet/withdraw', { diamonds: 10_000, method: 'other', details: { holder: 'Banka Sahibi', account: 'hesap 12345' }, ref: ref() }, bank.session]],
      [3, ['jeton noktası satışı'], async (u) => ['jeton noktası satışı', 'POST', '/api/jeton/transfer', { to: u.user.id, coins: pick([500, 1500]), paymentRef: 'HAVALE-1', ref: ref() }, bank.session]],
      [2, ['yönetim yüklemesi'], async (u) => ['yönetim yüklemesi', 'POST', '/api/admin/jeton/load', { bank: bank.user.id, to: u.user.id, coins: pick([500, 1500]), valueTl: 25, ref: ref() }, pick(admins).session]],
      [2, ['yükleme geri alma'], async () => {
        const [t] = await q("SELECT id FROM coin_transfers WHERE kind = 'admin_load' ORDER BY random() LIMIT 1");
        return t ? ['yükleme geri alma', 'POST', '/api/admin/jeton/reverse', { transfer: Number(t.id) }, pick(admins).session] : null;
      }],

      // Para Çek: asked; cancelled by the person, locked for paying by staff (two at once), refused or marked paid, the
      // steps that mustn't both win sent at the same moment.
      [6, ['çekim talebi'], async () => askOut()],
      [4, ['çekim iptali', 'çekim ödemeye alma'], async () => {
        const x = await requestIn([false]);
        return x ? pick([[cancel(x), startPay(x)], [startPay(x), cancel(x)], [cancel(x), cancel(x)]]) : askOut();
      }],
      [4, ['çekim ödemeye alma', 'çekim reddi'], async () => {
        const x = await requestIn([false]);
        return x ? pick([[startPay(x), startPay(x)], [startPay(x), reject(x)], [reject(x), cancel(x)]]) : askOut();
      }],
      [6, ['çekim ödendi', 'çekim reddi'], async () => {
        // Nearly always one already locked; now and then one that isn't (refused: not started).
        const x = (await requestIn([random() < 0.9])) ?? (await requestIn([true, false]));
        return x ? pick([[paid(x)], [paid(x), paid(x)], [paid(x), reject(x)], [paid(x), cancel(x)], [reject(x)]]) : askOut();
      }],

      // Agencies: earnings and staff corrections (both ways) come in while a payout claims them, is cancelled by the
      // agency or decided by staff.
      [4, ['ajans geliri'], async () => income(pick(agencies))],
      [2, ['ajans düzeltmesi'], async () => ['ajans düzeltmesi', 'POST', '/api/admin/agency/adjust', { agencyId: pick(agencies).id, amount: pick([250, -100, 12.5]), reason: 'Kampanya farkı', ref: ref() }, pick(admins).session]],
      [2, ['komisyon ters kaydı'], async () => {
        const [k] = await q('SELECT commission_id FROM agency_ledger WHERE commission_id IS NOT NULL ORDER BY random() LIMIT 1');
        return k ? ['komisyon ters kaydı', 'POST', '/api/admin/agency/commissions/reverse', { commissionId: Number(k.commission_id), reason: 'Hatalı gelir' }, pick(admins).session] : null;
      }],
      [4, ['ajans ödeme talebi'], async () => {
        const a = pick(agencies);
        return random() < 0.4 ? [askPayout(a), askPayout(a), income(a)] : askPayout(a);
      }],
      // The same earnings to a Jeton Noktası, at once: raced with a payout request and new earnings.
      [4, ['ajans jeton noktası'], async () => {
        const a = pick(agencies);
        // Now and then a period closes (the job is off here), so new earnings become payable.
        if (random() < 0.5) for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
        return random() < 0.4 ? pick([[toBank(a), askPayout(a)], [toBank(a), toBank(a)], [toBank(a), income(a)]]) : toBank(a);
      }],
      [3, ['ajans ödeme iptali', 'ajans ödemesi onayı'], () =>
        payoutStep(['pending'], (p) => {
          const cancelled = ['ajans ödeme iptali', 'POST', '/api/agency/payouts/cancel', { id: p.agency_id, payoutId: Number(p.id) }, agencies.find((a) => a.id === p.agency_id).owner.session];
          return pick([[cancelled, approvePayout(p)], [approvePayout(p), cancelled], [cancelled, cancelled]]);
        })],
      [3, ['ajans ödemesi onayı'], () => payoutStep(['pending'], approvePayout)],
      [4, ['ajans ödemesi ödendi', 'ajans ödemesi reddi'], () =>
        payoutStep(['ready'], (p) => {
          const pay = () => decidePayout('ajans ödemesi ödendi', p, { action: 'pay', paymentRef: `BANKA-${rnd(4)}`, ...(random() < 0.2 && { payUsdTry: 48 }) });
          const refuse = () => decidePayout('ajans ödemesi reddi', p, { action: pick(['reject', 'cancel']), note: 'Bilgiler eksik' });
          return pick([[pay()], [pay(), pay()], [pay(), refuse()], [refuse(), approvePayout(p)]]);
        })],

      [2, ['bonus haftası'], async () => closeWeek(pick([7, 7, 14]))],
      [2, ['bonus ödeme'], async () => {
        if (!(await q('UPDATE host_bonus_runs SET is_on = false WHERE week_start = $1 AND done_at IS NOT NULL RETURNING 1', [week])).length) return closeWeek(7);
        return ['bonus ödeme', 'POST', '/api/admin/host-bonus/pay', { week, reason: 'Ayar kapalı kalmıştı' }, pick(admins).session];
      }],
      [2, ['bonus geri alma'], async () => {
        const [x] = await q('SELECT id FROM host_bonuses WHERE reversed_at IS NULL ORDER BY random() LIMIT 1');
        return x ? ['bonus geri alma', 'POST', '/api/admin/host-bonus/reverse', { id: Number(x.id), reason: 'Hileli hediye' }, pick(admins).session] : closeWeek(7);
      }],
    ].map(([w, labels, build]) => ({ w, labels, build }));

    for (let i = 0; i < people.length; i++) await ok(call('POST', '/api/gifts/send', { to: people[(i + 1) % people.length].user.id, giftId: gifts[0].id, count: 1, price: gifts[0].price, place: 'profile', ref: ref() }, people[i].session), 'ilk hediye');
    const result = await runFuzz({ call, people, mix: MIX, labels: LABELS, ops: OPS, random, pick });

    // Every refund Google has told of is taken in, and the bonds still waiting end.
    await q("UPDATE bonds SET expires_at = now() - interval '1 second' WHERE status = 'pending'");
    const told = stores.voided.map((v) => v.orderId);
    for (let i = 0; i < 100; i++) {
      const [w] = await q("SELECT (SELECT count(*) FROM bonds WHERE status = 'pending')::int + (SELECT count(*) FROM purchases WHERE transaction_id = ANY($1::text[]) AND status <> 'refunded')::int AS n", [told]);
      if (w.n === 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assertFuzz(result, startSeed);
    const [left] = await q("SELECT count(*)::int AS n FROM purchases WHERE transaction_id = ANY($1::text[]) AND status <> 'refunded'", [told]);
    assert.equal(left.n, 0, 'Google iadeleri işlendi');

    // Real money: nothing here was play money, so paid means paid. Each paid request was locked before (Ödemeye başla)
    // and decided once; its diamonds never came back; the finance panel is told of each payout exactly once.
    const [w] = await q(
      `SELECT count(*) FILTER (WHERE status = 'paid')::int AS paid, count(*) FILTER (WHERE status = 'paid' AND (processing_at IS NULL OR decided_by IS NULL OR pay_tl IS NULL))::int AS bad,
              count(*) FILTER (WHERE play)::int AS play FROM withdrawals`,
    );
    assert.ok(w.paid > 0, 'ödenen çekim var');
    assert.deepEqual([w.bad, w.play], [0, 0]);
    const audits = await q("SELECT detail->>'withdrawal' AS id, count(*)::int AS n FROM audit_events WHERE action IN ('withdrawal.paid', 'withdrawal.reject') GROUP BY 1 HAVING count(*) > 1");
    assert.deepEqual(audits, [], 'bir talebe iki karar verilmez');
    const events = (await q("SELECT key FROM finance_outbox WHERE key LIKE 'withdrawal-%' OR key LIKE 'agency-payout-%' ORDER BY key")).map((x) => x.key);
    const due = (await q("SELECT 'withdrawal-' || id AS key FROM withdrawals WHERE status = 'paid' UNION ALL SELECT 'agency-payout-' || id FROM agency_payouts WHERE status = 'paid' AND bank_id IS NULL")).map((x) => x.key).sort();
    // A payout to a Jeton Noktası is no money out of the company (the bank pays): it isn't sent as one.
    assert.deepEqual([...events].sort(), due, 'her ödeme finans paneline bir kez gider');
    const [bs] = await q("SELECT count(*)::int AS n, coalesce(sum(p.amount), 0)::bigint AS d, (SELECT coalesce(sum(diamonds), 0) FROM coin_transfers WHERE agency_id IS NOT NULL)::bigint AS t FROM agency_payouts p WHERE bank_id IS NOT NULL");
    assert.ok(bs.n > 0, "Jeton Noktası'na aktarılan hak ediş var");
    assert.equal(bs.d, bs.t, 'aktarılan her elmas bankaya gitti');
    assert.ok(due.some((k) => k.startsWith('agency-payout-')), 'ödenen ajans ödemesi var');
    // No earning is paid twice: each agency's payouts (open or paid) never exceed what it earned.
    const over = await q(
      `SELECT a.id, (SELECT coalesce(sum(amount), 0) FROM agency_payouts p WHERE p.agency_id = a.id AND p.status IN ('pending', 'ready', 'paid')) AS claimed,
              (SELECT coalesce(sum(amount), 0) FROM agency_ledger l WHERE l.agency_id = a.id AND l.payout_id IS NOT NULL) AS earned FROM agencies a`,
    );
    for (const x of over) assert.equal(x.claimed, x.earned, JSON.stringify(x));
    console.log(`para karıştırma (ödeme yapan sunucu): tohum ${startSeed}; ${result.summary}; ödenen çekim ${w.paid}; ödenen ajans ödemesi ${due.length - w.paid}; Jeton Noktası'na aktarılan ${bs.n}; Google iadesi ${told.length}`);
  });
});
