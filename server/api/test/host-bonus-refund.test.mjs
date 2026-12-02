// Yayıncı haftalık bonusu and store refunds (host-bonus.mjs, jeton.mjs refundPurchase) against a real Postgres: the
// part of a week's bonus that gifts still under their refund lock paid for is locked with them, and a store refund of
// one of those gifts after the week closed takes back what the week no longer reaches, out of that lock. A refund
// counts in the week of the gift it takes back, never in the week it came.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { weekBounds, weekStartOf } from '../host-bonus-rules.mjs';
import { earnedOf } from '../host-bonus.mjs';

const h = startApi({ AGENCY_JOBS: '0', HOST_BONUS_JOBS: '0', HOST_BONUS_TEST_CLOCK: '1' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  await q("UPDATE users SET gender = $2, created_at = now() - interval '5 days' WHERE id = $1", [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const diamonds = async (who) => Number((await q('SELECT diamonds FROM users WHERE id = $1', [who.id]))[0].diamonds);
// `coins` in Taç (500 each), in the allowed counts.
async function gift(from, to, coins) {
  let count = coins / 500;
  for (const n of [50, 10, 5, 1]) for (; count >= n; count -= n) ok(await from.post('/api/gifts/send', { to: to.id, giftId: 'g5', count: n, ref: `t${rnd(8)}` }), 'hediye');
}
async function buy(who, coins) {
  ok(await who.post('/api/wallet/purchase', { platform: 'test', productId: `coins_${coins}`, transactionId: rnd(10) }), 'satın alma');
  return Number((await q('SELECT id FROM purchases WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [who.id]))[0].id);
}

const week = weekStartOf();
let admin;

describe('Haftalık bonus ve mağaza iadesi', () => {
  let host, part, buyer, buyer2, cash, purchase, purchase2, mid;

  test('hazırlık: yönetim yayıncıları, mağazadan alınan jetonla hediye; hafta kapanır', async () => {
    admin = await account('Merkez', 'Erkek');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    // Yönetim yayıncıları: women in no agency, signed up 5 days ago.
    host = await account('Bonus Yayıncı');
    part = await account('Yarı Kilitli Yayıncı');
    buyer = await account('Alıcı', 'Erkek');
    buyer2 = await account('İkinci Alıcı', 'Erkek');
    cash = await account('Kilitsiz Hediyeci', 'Erkek');
    // host: 20.000 from a store purchase (its diamonds locked for the store's refund window).
    purchase = await buy(buyer, 20_000);
    await gift(buyer, host, 20_000);
    // part: 25.000 from coins no refund can take back, 20.000 more from a store purchase: 45.000 → 20.000 bonus, of
    // which the 25.000 alone reach 10.000.
    await h.credit(cash.id, 26_000);
    await gift(cash, part, 25_000);
    purchase2 = await buy(buyer2, 20_000);
    await gift(buyer2, part, 20_000);
    await sleep(50);
    mid = new Date();
    await sleep(50);
    ok(await admin.post('/api/admin/host-bonus/run', { at: new Date(Date.now() + 7 * 86_400_000).toISOString() }), 'hafta kapanır');
    const rows = await q('SELECT user_id, earned, bonus FROM host_bonuses WHERE week_start = $1 ORDER BY bonus', [week]);
    assert.deepEqual(rows.map((r) => [r.user_id, Number(r.earned), Number(r.bonus)]), [[host.id, 20_000, 10_000], [part.id, 45_000, 20_000]]);
  });

  test('iadesi hâlâ mümkün hediyelerin ödediği bonus kilitli: çekilemez, çevrilemez', async () => {
    const e = ok(await host.get('/api/wallet/earnings'));
    assert.deepEqual([e.diamonds, e.locked, e.withdrawable], [30_000, 30_000, 0], 'hediye elması da bonus da kilitli');
    const lock = e.locks.find((k) => k.channel === 'yayinci_bonus');
    assert.ok(lock, 'bonusun kilidi kazançlarda görünür');
    assert.deepEqual([lock.amount, lock.channelLabel, lock.from], [10_000, 'Haftalık yayıncı bonusu', null]);
    const ex = ok(await host.get('/api/catalog')).exchange;
    refused(await host.post('/api/wallet/exchange', { diamonds: 1_000, ref: `t${rnd(8)}`, usdTry: ex.usdTry, coinValueTl: ex.coinValueTl, diamondsPerUsd: ex.diamondsPerUsd }), 409, 'kilitli bonus çevrilemez');
    // part: only the 10.000 that the purchase's gifts added is locked; the 10.000 the other gifts reach alone is free.
    const p = ok(await part.get('/api/wallet/earnings'));
    assert.deepEqual([p.diamonds, p.locked, p.withdrawable], [65_000, 30_000, 35_000]);
  });

  test('hafta kapandıktan sonra mağaza iadesi bonusu geri alır: kilitten, bir kez', async () => {
    ok(await admin.post('/api/admin/purchases/refund', { purchase }), 'iade');
    assert.equal(await diamonds(host), 0, 'hediye elması da, onun getirdiği bonus da geri alındı');
    const [b] = await q('SELECT id, refund_taken, reversed_at FROM host_bonuses WHERE user_id = $1', [host.id]);
    assert.deepEqual([Number(b.refund_taken), b.reversed_at], [10_000, null]);
    const [row] = await q('SELECT amount, channel, reason, counterparty, detail FROM ledger WHERE user_id = $1 AND ref = $2', [host.id, `hbonus:${b.id}:refund:${purchase}`]);
    assert.deepEqual([Number(row.amount), row.channel, row.counterparty, row.detail.purchase], [-10_000, 'yayinci_bonus', null, purchase]);
    assert.doesNotMatch(row.reason, /^İade/, 'finans paneline ikinci bir iade gitmez');
    assert.equal((await q("SELECT count(*)::int AS n FROM diamond_locks WHERE user_id = $1 AND status = 'active' AND unlock_at > now()", [host.id]))[0].n, 0);
    // A second call changes nothing (the purchase is refunded).
    refused(await admin.post('/api/admin/purchases/refund', { purchase }), 409, 'ikinci iade');
    assert.equal(await diamonds(host), 0);

    // part: back to 25.000 → the 10.000 tier; the locked 10.000 comes back, the free 10.000 stays.
    ok(await admin.post('/api/admin/purchases/refund', { purchase: purchase2 }), 'iade 2');
    assert.equal(await diamonds(part), 35_000);
    const p = ok(await part.get('/api/wallet/earnings'));
    assert.deepEqual([p.locked, p.withdrawable], [0, 35_000]);
    assert.equal(Number((await q('SELECT refund_taken FROM host_bonuses WHERE user_id = $1', [part.id]))[0].refund_taken), 10_000);
  });

  test('iade, geri aldığı hediyenin haftasında sayılır; geldiği haftada değil', async () => {
    // A later gift (after `mid`): the window [mid, …) stands for the next week, the refund came in it.
    await gift(cash, host, 1_000);
    const { from } = weekBounds(week);
    const before = await earnedOf(h.sql, [host.id], from, mid);
    const after = await earnedOf(h.sql, [host.id], mid, new Date(Date.now() + 86_400_000));
    assert.equal(before.get(host.id) ?? 0, 0, 'iade edilen hediye kendi haftasından düşer');
    assert.equal(after.get(host.id) ?? 0, 1_000, 'sonraki haftanın kazancı iadeyle azalmaz');
  });

  test('yönetim geri alması bonusun kendi kilidini de açar; hediye kilitleri yerinde kalır', async () => {
    const s3 = await account('Yönetim Geri Alma');
    const buyer3 = await account('Üçüncü Alıcı', 'Erkek');
    await buy(buyer3, 20_000);
    await gift(buyer3, s3, 20_000);
    // The week is closed already: the test marks it skipped again and staff pay it.
    await q('UPDATE host_bonus_runs SET is_on = false, done_at = now() WHERE week_start = $1', [week]);
    ok(await admin.post('/api/admin/host-bonus/pay', { week, reason: 'Üçüncü yayıncı' }));
    const [b] = await q('SELECT id, bonus FROM host_bonuses WHERE user_id = $1', [s3.id]);
    assert.equal(Number(b.bonus), 10_000);
    const r = ok(await admin.post('/api/admin/host-bonus/reverse', { id: Number(b.id), reason: 'Hileli hediye' }));
    assert.equal(r.taken, 10_000, 'kilitli bonus da geri alınır');
    const e = ok(await s3.get('/api/wallet/earnings'));
    assert.deepEqual([e.diamonds, e.locked, e.withdrawable], [20_000, 20_000, 0], 'hediye elması kilitli kalır');
  });
});
