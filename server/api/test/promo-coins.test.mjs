// Tanıtım jetonu (jeton.mjs POST /api/admin/jeton/promo): management's free coins straight to a person. No Coins Bank
// stock or sale moves and nothing is booked as money; the part still unspent is taken back once.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';
import { eventsOf } from '../finance-sync.mjs';
import { PANEL_ROUTES } from '../panel.mjs';

const h = startApi();
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, `beklenen ${code}, gelen ${st}: ${j.error}`);
  assert.match(j.error, re);
};
const coinsOf = async (u) => Number((await q('SELECT coins FROM users WHERE id = $1', [u.user.id])).rows[0].coins);

async function setup() {
  const admin = await signUp('Süper Yönetici');
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  const bank = await signUp('Coins Bank');
  await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
  await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 10_000, paymentRef: 'U', ref: rnd(6) }, admin.session), 'üretim');
  return { admin, bank };
}

describe('Tanıtım jetonu', () => {
  test('doğrudan kişiye gider: Coins Bank stoku, satışı ve kasa değişmez; ücretsiz coin raporunda kendi satırı var', async () => {
    assert.ok(PANEL_ROUTES.has('POST /api/admin/jeton/promo'));
    const { admin, bank } = await setup();
    const p = await signUp('Tanıtım');
    const outbox = async () => (await q("SELECT count(*)::int AS n FROM finance_outbox WHERE key LIKE 'jeton-%'")).rows[0].n;
    const before = await outbox();
    const ref = rnd(8);
    const send = () => call('POST', '/api/admin/jeton/promo', { to: p.user.id, coins: 1000, note: 'Tanıtım videosu', ref }, admin.session);
    const r = await ok(send(), 'tanıtım');
    assert.deepEqual([r.transfer.coins, r.transfer.unspent, r.transfer.note], [1000, 1000, 'Tanıtım videosu']);
    // A lost answer asked again: once.
    assert.equal((await ok(send(), 'tekrar')).replay, true);
    assert.equal(await coinsOf(p), 1000);
    assert.equal(await coinsOf(bank), 10_000);
    assert.equal(await outbox(), before);
    const list = await ok(call('GET', '/api/admin/jeton/loads', null, admin.session), 'liste');
    assert.equal(list.promos.length, 1);
    assert.deepEqual(list.promos[0].to, { id: p.user.id, name: 'Tanıtım', publicNo: String(p.user.publicNo) });
    assert.equal(list.loads.length, 0);
    const sum = await ok(call('GET', '/api/admin/jeton/summary', null, admin.session), 'özet');
    assert.deepEqual([sum.total.sold.coins, sum.total.loads.coins], [0, 0]);
    // Nobody paid for them: no VIP points.
    assert.equal((await q("SELECT count(*)::int AS n FROM vip_points_log WHERE user_id = $1", [p.user.id]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n, 0);
    const free = await ok(call('GET', '/api/admin/economy/free-coins?period=today', null, admin.session), 'ücretsiz');
    assert.equal(free.sources.find((x) => x.key === 'promo').coins, 1000);
    const row = (await q("SELECT id, user_id, currency, amount, channel, reason, counterparty, ref, detail, created_at FROM ledger WHERE user_id = $1 AND channel = 'tanitim'", [p.user.id])).rows[0];
    const [e] = eventsOf({ ...row, amount: Number(row.amount) });
    assert.deepEqual([e.type, e.coins, e.campaign_ref], ['bonus_grant', 1000, 'tanitim_jetonu']);
  });

  test('geri alma: harcanmamış kısım bir kez alınır, Coins Bank stokuna girmez', async () => {
    const { admin, bank } = await setup();
    const p = await signUp('Yanlış Kişi');
    const friend = await signUp('Arkadaş');
    const t = (await ok(call('POST', '/api/admin/jeton/promo', { to: p.user.id, coins: 3000, note: 'x', ref: rnd(8) }, admin.session), 'tanıtım')).transfer;
    await ok(call('POST', '/api/gifts/send', { to: friend.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, p.session), 'hediye');
    const left = await coinsOf(p);
    assert.ok(left > 0 && left < 3000);
    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: t.id, reason: 'yanlış kişi' }, admin.session), 'geri al');
    assert.deepEqual([back.coins, back.spent], [left, 3000 - left]);
    assert.equal(await coinsOf(p), 0);
    assert.equal(await coinsOf(bank), 10_000);
    await refused(call('POST', '/api/admin/jeton/reverse', { transfer: t.id }, admin.session), 409, /zaten geri alındı/);
    const shown = (await ok(call('GET', '/api/admin/jeton/loads', null, admin.session), 'liste')).promos.find((x) => x.id === t.id);
    assert.equal(shown.reversed.coins, left);
    const row = (await q("SELECT id, user_id, currency, amount, channel, reason, counterparty, ref, detail, created_at FROM ledger WHERE ref = $1", [`jeton-geri:${t.id}`])).rows[0];
    const [e] = eventsOf({ ...row, amount: Number(row.amount) });
    assert.deepEqual([e.type, e.coins, e.item_ref], ['coin_spend', left, 'tanitim_geri_alindi']);
  });

  test('maliyet kutusu: hediye edilen tanıtım jetonunun elması sayılır, geri alınan sayılmaz; eskiden Coins Bank ile verilen ikram da girer', async () => {
    const { admin, bank } = await setup();
    const promo = async () => (await ok(call('GET', '/api/admin/economy/free-coins?period=today', null, admin.session), 'ücretsiz')).sources.find((x) => x.key === 'promo');
    const before = await promo();
    const p = await signUp('Tanıtımcı');
    const host = await signUp('Yayıncı');
    const t = (await ok(call('POST', '/api/admin/jeton/promo', { to: p.user.id, coins: 3000, note: 'x', ref: rnd(8) }, admin.session), 'tanıtım')).transfer;
    await ok(call('POST', '/api/gifts/send', { to: host.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, p.session), 'hediye');
    const spent = 3000 - (await coinsOf(p));
    await ok(call('POST', '/api/admin/jeton/reverse', { transfer: t.id, reason: 'x' }, admin.session), 'geri al');
    const now = await promo();
    assert.deepEqual([now.coins - before.coins, now.spent - before.spent, now.left - before.left], [spent, spent, 0]);
    assert.ok(now.diamonds > before.diamonds && now.cost.tl > before.cost.tl);
    // A Coins Bank sale is somebody's money, until its booking was given back as a treat (migrations 300 and 326).
    const sale = (await ok(call('POST', '/api/jeton/transfer', { to: p.user.id, coins: 1000, ref: rnd(8) }, bank.session), 'satış')).transfer;
    assert.equal((await promo()).coins, now.coins);
    await q("INSERT INTO finance_outbox (key, event) SELECT key || '-ikram', json_build_object('type', 'refund', 'idempotency_key', key || '-ikram', 'original_key', key, 'amount', event->>'amount') FROM finance_outbox WHERE key = $1", [`jeton-satis-${sale.id}`]);
    assert.equal((await promo()).coins, now.coins + 1000);
    // …and it is listed there, not among the Coins Bank's sales; the bank's figures still say where the stock went.
    const listed = (await ok(call('GET', '/api/admin/jeton/loads', null, admin.session), 'liste')).promos.find((x) => x.id === sale.id);
    assert.deepEqual([listed.coins, listed.unspent, listed.viaBank, listed.reversed], [1000, 1000, true, null]);
    assert.ok(!(await ok(call('GET', '/api/admin/jeton/sales', null, admin.session), 'satışlar')).rows.some((x) => x.id === sale.id));
    const own = (await ok(call('GET', '/api/admin/jeton/summary', null, admin.session), 'özet')).banks.find((x) => x.id === bank.user.id);
    assert.deepEqual([own.sold, own.treats], [{ count: 0, coins: 0, tl: 0 }, { count: 1, coins: 1000 }]);
    // A real sale stays a sale.
    const real = (await ok(call('POST', '/api/jeton/transfer', { to: host.user.id, coins: 500, ref: rnd(8) }, bank.session), 'gerçek satış')).transfer;
    assert.ok((await ok(call('GET', '/api/admin/jeton/sales', null, admin.session), 'satışlar')).rows.some((x) => x.id === real.id));
  });

  test('yalnız yönetici; not zorunlu; Coins Bank hesabına verilmez', async () => {
    const { admin, bank } = await setup();
    const p = await signUp('Kişi');
    await refused(call('POST', '/api/admin/jeton/promo', { to: p.user.id, coins: 10, note: 'x', ref: rnd(8) }, p.session), 403, /Yönetici/);
    await refused(call('POST', '/api/admin/jeton/promo', { to: p.user.id, coins: 10, note: ' ', ref: rnd(8) }, admin.session), 400, /Ne için/);
    await refused(call('POST', '/api/admin/jeton/promo', { to: bank.user.id, coins: 10, note: 'x', ref: rnd(8) }, admin.session), 409, /Coins Bank/);
    await refused(call('POST', '/api/admin/jeton/promo', { to: p.user.id, coins: 0, note: 'x', ref: rnd(8) }, admin.session), 400, /miktar/);
  });
});
