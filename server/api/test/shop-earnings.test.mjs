// Ana panel › Çarşı kazancı (shop-earnings.mjs): every coin spent in Çarşı since the opening, by item and by kind, what was
// given back taken off, and whether the coins were paid for; never a gift, a game, a bond or a test account's.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

// The rows are written straight in, as spendCoins and refundSpend leave them, not through the wallet: no money check.
const h = startApi({ TEST_TOPUP_DAILY: '10000000' }, { moneyCheck: false });
const { call } = h;
const sql = (q, p) => h.sql.query(q, p);
const ok = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 200, JSON.stringify(j));
  return j;
};
const row = (user, amount, reason, channel, detail, at = 'now()') =>
  sql(`INSERT INTO ledger (user_id, currency, amount, balance, reason, ref, channel, detail, created_at) VALUES ($1, 'coin', $2, 0, $3, $4, $5, $6, ${at})`, [user, amount, reason, `t${rnd(10)}`, channel, JSON.stringify(detail)]);
const lots = (o) => ({ lots: Object.entries(o).map(([channel, amount], i) => ({ lot: i + 1, channel, amount, lockHours: 0 })) });

describe('Çarşı kazancı', () => {
  test('açılıştan beri: eşya, tür, hediye, iade, paranın kaynağı; hediye, oyun, bağ ve test hesabı sayılmaz', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/shop/earnings'));
    const admin = await h.account('Çarşı Yöneticisi', 'admin');
    const ask = (qs = '') => call('GET', `/api/admin/shop/earnings${qs}`, null, admin.session);
    const empty = await ok(ask());
    assert.deepEqual([empty.period, empty.totals.net, empty.items.length, empty.kinds.length, empty.top.length], ['all', 0, 0, 0, 0]);

    const a = await h.signUp('Alan Bir');
    const b = await h.signUp('Alan İki');
    const tester = await h.signUp('Deneme');
    const old = "now() - interval '40 days'";
    await row(a.user.id, 500, 'Hoş geldin hediyesi', 'hosgeldin', {}, old);
    await row(a.user.id, -2100, 'Mağaza: Mühür (7 gün)', 'mixed', { sku: 'se11', kind: 'entry', days: 7, ...lots({ cevir: 100, jeton_noktasi: 2000 }) }, old);
    await row(b.user.id, -2100, 'Mağaza: Yeni Mühür (7 gün)', 'web', { sku: 'se11', kind: 'entry', days: 7, ...lots({ web: 2100 }) });
    await row(a.user.id, -300, 'Mağaza hediyesi: Çita (30 gün)', 'google', { sku: 'sf12', kind: 'frame', days: 30, giftTo: b.user.id, ...lots({ google: 300 }) });
    await row(a.user.id, -250, 'Koltuk rengi: Turkuaz', 'odul', { room: 'x', seatColor: 'seat-t', ...lots({ odul: 250 }) });
    await row(b.user.id, -300, 'Oda süslemesi: özel görsel (30 gün)', 'apple', { room: 'x', decor: 'custom', days: 30, ...lots({ apple: 300 }) });
    await row(b.user.id, 100, 'İade: kaldırılan eşya (Yeni Mühür)', 'web', { sku: 'se11', kind: 'entry', refundOf: 'r1', ...lots({ web: 100 }) });
    // None of these is Çarşı.
    await row(a.user.id, -999, 'Hediye gönderildi: Gül', 'web', lots({ web: 999 }));
    await row(a.user.id, -50, 'Uygulama içi: Oyun · tur (50)', 'oyun', { game: 'api:x', ...lots({ oyun: 50 }) });
    await row(a.user.id, -4999, 'İlişki teklifi (Kalbim Seninle)', 'web', { bondKind: 'sevgili', ...lots({ web: 4999 }) });
    await row(tester.user.id, -7777, 'Mağaza: Çita (30 gün)', 'web', { sku: 'sf12', kind: 'frame', days: 30, ...lots({ web: 7777 }) });
    await sql('INSERT INTO crew_accounts (user_id, role, note, made_by) VALUES ($1, $2, $3, $4)', [tester.user.id, 'member', 'deneme', admin.user.id]);

    const d = await ok(ask());
    assert.deepEqual(d.totals, { spent: 5050, refunded: 100, net: 4950, count: 5, people: 2, gifts: { count: 1, coins: 300 }, sources: { paid: 4600, converted: 100, free: 250 } });
    // The opening: the ledger's first row, not the first sale.
    assert.ok(Date.now() - Date.parse(d.from) > 39 * 864e5);
    assert.deepEqual(d.items.map((x) => [x.kindName, x.name, x.count, x.coins, x.people]), [
      ['Giriş efekti', 'Yeni Mühür', 2, 4200, 2],
      ['Çerçeve', 'Çita', 1, 300, 1],
      ['Oda süslemesi', 'özel görsel', 1, 300, 1],
      ['Koltuk rengi', 'Turkuaz', 1, 250, 1],
    ].sort((x, y) => y[3] - x[3] || x[1].localeCompare(y[1], 'tr')));
    assert.deepEqual(d.kinds.map((x) => [x.name, x.count, x.coins]).slice(0, 1), [['Giriş efekti', 2, 4200]]);
    assert.equal(d.kinds.reduce((s, x) => s + x.coins, 0), d.totals.spent, 'türler toplamı tutar');
    assert.equal(d.days.reduce((s, x) => s + x.net, 0), d.totals.net, 'günler toplamı tutar');
    assert.deepEqual(d.top.map((x) => [x.publicNo, x.coins, x.count]), [[String((await sql('SELECT public_no FROM users WHERE id = $1', [a.user.id])).rows[0].public_no), 2650, 3], [String((await sql('SELECT public_no FROM users WHERE id = $1', [b.user.id])).rows[0].public_no), 2400, 2]]);
    // On the shelf for coins and not bought: never a sold one or a free one.
    assert.ok(d.unsold.some((x) => x.id === 'frame:fr-rose' && x.price === 1200 && x.kindName === 'Çerçeve'));
    assert.ok(d.unsold.every((x) => x.price > 0 && !d.items.some((i) => i.id === x.id)));
    assert.ok(!JSON.stringify(d).includes(a.user.id), 'sunucu kimliği yok');

    const today = await ok(ask('?period=today'));
    assert.deepEqual([today.totals.spent, today.totals.net], [2950, 2850]);
    for (const bad of ['?period=year', '?period=constructor']) assert.equal((await ask(bad))[0], 400, bad);
    assert.equal((await call('GET', '/api/admin/shop/earnings', null, a.session))[0], 403);
  });

  test('gerçek satın alma ve eşya hediyesi kendiliğinden sayılır', async () => {
    const admin = await h.account('Çarşı Yöneticisi 2', 'admin');
    const a = await h.signUp('Gerçek Alan');
    const b = await h.signUp('Gerçek Hediye');
    await h.credit(a.user.id, 5000, { channel: 'web' });
    const was = (await ok(call('GET', '/api/admin/shop/earnings', null, admin.session))).totals;
    await ok(call('POST', '/api/shop/buy', { sku: 'fr-rose', price: 1200, days: 30, ref: rnd(8) }, a.session));
    await ok(call('POST', '/api/shop/gift', { sku: 'fr-rose', to: b.user.id, price: 1200, days: 30, ref: rnd(8) }, a.session));
    const now = (await ok(call('GET', '/api/admin/shop/earnings', null, admin.session))).totals;
    assert.ok(!(await ok(call('GET', '/api/admin/shop/earnings', null, admin.session))).unsold.some((x) => x.id === 'frame:fr-rose'), 'satılan eşya satılmayanlarda değil');
    assert.deepEqual([now.net - was.net, now.count - was.count, now.gifts.coins - was.gifts.coins, now.sources.paid - was.sources.paid], [2400, 2, 1200, 2400]);
  });
});
