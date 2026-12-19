// Coins Bank satış değeri (jeton.mjs queueSale; owners, 16–17 Dec 2026: "satılan jeton × 0,95 × 0,22"): every coin a
// Jeton Noktası sells to a person goes to the finance panel as money when the bank sells it, at the Coins Bank sale
// value less the fire (Canlı ayarlar › jeton_wholesale_tl, jeton_fire_pct), wherever the bank got it. Stock made for a
// bank (üretim) is never a sale: it has no price. A management load books what the person paid; taking it back gives
// back the share that came back. GET /api/admin/jeton/sales lists the sales with their TL. Migration 295 brings the
// books before this to that.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const outbox = async (key) => (await q('SELECT event FROM finance_outbox WHERE key = $1', [key])).rows[0]?.event ?? null;

async function setup() {
  const admin = await signUp('Süper Yönetici');
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  const bank = await signUp('Coins Bank');
  await ok(call('POST', '/api/admin/jeton/bank', { user: bank.user.id, enabled: true }, admin.session), 'banka');
  const make = (coins) => ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins, paymentRef: `U-${rnd(4)}`, ref: rnd(6) }, admin.session), 'üretim');
  const sell = async (coins) => {
    const buyer = await signUp('Alıcı');
    const r = await ok(call('POST', '/api/jeton/transfer', { to: buyer.user.id, coins, ref: rnd(8) }, bank.session), 'satış');
    return { buyer, transfer: r.transfer.id };
  };
  return { admin, bank, make, sell };
}

describe('Coins Bank satış değeri', () => {
  test('satış: satış değerinden %5 fire düşülerek, bankadan, jetonsuz bir satın alma', async () => {
    const { bank, make, sell } = await setup();
    await make(50_000);
    const { transfer } = await sell(12_345);
    const e = await outbox(`jeton-satis-${transfer}`);
    // 12.345 × 220 / 1.000 = 2.715,90 TL; %5 fire: 2.580,105 → 2.580,11 TL.
    assert.deepEqual(
      { type: e.type, user_ref: e.user_ref, channel: e.channel, amount: e.amount, currency: e.currency, product_ref: e.product_ref, coins: e.coins },
      { type: 'purchase', user_ref: bank.user.id, channel: 'jeton_noktasi', amount: '2580.11', currency: 'TRY', product_ref: 'stok_satisi', coins: undefined },
    );
    assert.ok(!Number.isNaN(Date.parse(e.occurred_at)));
  });

  test('üretim fiyatsız: fiyat verilirse reddedilir, 0 TL kabul edilir', async () => {
    const { admin, bank } = await setup();
    const [st, j] = await call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 1000, paymentRef: 'U-F', priceTl: 220, ref: rnd(6) }, admin.session);
    assert.equal(st, 400);
    assert.match(j.error, /fiyatsız/);
    const made = await ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins: 1000, paymentRef: 'U-0', priceTl: 0, ref: rnd(6) }, admin.session), 'üretim');
    assert.equal(made.transfer.valueTl, 0);
  });

  test('bankanın jetonu nereden gelirse gelsin her jeton sayılır; değer ve fire Canlı ayarlardan', async () => {
    const { bank, make, sell } = await setup();
    await make(3000);
    // Coins the bank got some other way (here a test top-up): sold the same.
    await h.credit(bank.user.id, 10_000);
    await h.setLive({ jeton_fire_pct: 10, jeton_wholesale_tl: 200 });
    try {
      const { transfer } = await sell(8000);
      // 8.000 × 200 / 1.000 = 1.600 TL; %10 fire: 1.440 TL.
      assert.equal((await outbox(`jeton-satis-${transfer}`)).amount, '1440.00');
    } finally {
      await h.setLive({ jeton_fire_pct: 5, jeton_wholesale_tl: 220 });
    }
  });

  test('yönetim yüklemesi: kişinin ödediği yazılır; geri alınınca dönen pay iade olur', async () => {
    const { admin, bank, make } = await setup();
    await make(40_000);
    const person = await signUp('Yüklenen');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: 10_000, valueTl: 2100, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const sale = await outbox(`jeton-yukleme-${load.id}`);
    assert.equal(sale.amount, '2100.00');
    assert.equal(sale.user_ref, bank.user.id);
    // Part of it spent on a gift first: what comes back gives back its share of the 2.100 TL.
    const friend = await signUp('Arkadaş');
    await ok(call('POST', '/api/gifts/send', { to: friend.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, person.session), 'hediye');
    const back = await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'geri al');
    assert.ok(back.coins > 0 && back.coins < 10_000, `dönen: ${back.coins}`);
    const refund = await outbox(`jeton-yukleme-geri-${load.id}`);
    assert.deepEqual(
      { type: refund.type, original_key: refund.original_key, amount: refund.amount },
      { type: 'refund', original_key: `jeton-yukleme-${load.id}`, amount: (Math.round((210_000 * back.coins) / 10_000) / 100).toFixed(2) },
    );
  });

  test('geri alınan yüklemenin jetonları tekrar satılınca yine gelir', async () => {
    const { admin, bank, make, sell } = await setup();
    await make(5000);
    const person = await signUp('Yanlış');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: 5000, valueTl: 1000, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'geri al');
    assert.equal((await outbox(`jeton-yukleme-geri-${load.id}`)).amount, '1000.00');
    const { transfer } = await sell(5000);
    // 5.000 × 220 / 1.000 = 1.100 TL; %5 fire: 1.045 TL.
    assert.equal((await outbox(`jeton-satis-${transfer}`)).amount, '1045.00');
  });

  test('satış listesi ve özet: her satış TL değeriyle; yalnız yönetici', async () => {
    const { admin, bank, make, sell } = await setup();
    await make(20_000);
    const a = await sell(1500);
    const b = await sell(500);
    const person = await signUp('Yüklenen 2');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: 2000, valueTl: 450, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    const list = await ok(call('GET', '/api/admin/jeton/sales', null, admin.session), 'liste');
    const mine = list.rows.filter((x) => x.bank.name === 'Coins Bank' && [a.transfer, b.transfer, load.id].includes(x.id));
    assert.deepEqual(
      mine.map((x) => [x.id, x.kind, x.coins, x.valueTl, x.to.name]),
      [
        [load.id, 'admin_load', 2000, 450, 'Yüklenen 2'],
        [b.transfer, 'bank_sale', 500, 104.5, 'Alıcı'],
        [a.transfer, 'bank_sale', 1500, 313.5, 'Alıcı'],
      ],
    );
    // People by their public number only (no server id in the rows).
    assert.ok(mine.every((x) => !Number.isNaN(Date.parse(x.at)) && Object.keys(x.bank).sort().join() === 'name,publicNo' && Object.keys(x.to).sort().join() === 'name,publicNo'));
    const s = await ok(call('GET', '/api/admin/jeton/summary', null, admin.session), 'özet');
    assert.deepEqual(s.banks.find((x) => x.id === bank.user.id).sold, { count: 2, coins: 2000, tl: 418 });
    const old = await ok(call('GET', '/api/admin/jeton/sales?from=2020-01-01&to=2020-01-31', null, admin.session), 'eski');
    assert.deepEqual(old.rows, []);
    assert.equal((await call('GET', '/api/admin/jeton/sales', null, bank.session))[0], 403);
  });

  test('migration 295: geçmiş satışları ve yüklemeleri bugünkü değere getirir, fiyatlı üretimin gelirini iade eder; iki kez yazmaz', async () => {
    const { admin, bank, make, sell } = await setup();
    await make(30_000);
    // As migration 284 left them: one sale booked for part of its coins (the rest came from a priced üretim), one not
    // booked at all, one booked above today's value; a load booked for a share of what was paid.
    const part = await sell(10_000);
    const none = await sell(2000);
    const more = await sell(1000);
    await q("UPDATE finance_outbox SET event = jsonb_set(event::jsonb, '{amount}', '\"1000.00\"')::json WHERE key = $1", [`jeton-satis-${part.transfer}`]);
    await q('DELETE FROM finance_outbox WHERE key = $1', [`jeton-satis-${none.transfer}`]);
    await q("UPDATE finance_outbox SET event = jsonb_set(event::jsonb, '{amount}', '\"300.00\"')::json WHERE key = $1", [`jeton-satis-${more.transfer}`]);
    const person = await signUp('Eski Yüklenen');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: 4000, valueTl: 800, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    await q("UPDATE finance_outbox SET event = jsonb_set(event::jsonb, '{amount}', '\"200.00\"')::json WHERE key = $1", [`jeton-yukleme-${load.id}`]);
    // A priced üretim from before (its purchase `ledger-<id>`, 2.200 TL), taken back in part (a refund of 1.320 TL).
    const ref = `eski-uretim-${rnd(6)}`;
    const w = Number((await q("INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, payment_ref, actor, ip, ref) VALUES ('wholesale', NULL, $1, 10000, 2200, 'ESKI', $2, '', $3) RETURNING id", [bank.user.id, admin.user.id, ref])).rows[0].id);
    await h.credit(bank.user.id, 10_000, { channel: 'toptan', ref, detail: { transfer: w, paymentRef: 'ESKI', priceTl: 2200 } });
    const led = Number((await q("SELECT id FROM ledger WHERE user_id = $1 AND ref = $2", [bank.user.id, ref])).rows[0].id);
    await h.debit(bank.user.id, 6000, { reason: 'Toptan üretim geri alındı', ref: `${ref}-geri`, detail: { wholesaleLedger: led, priceTl: 1320, wholesalePriceTl: 2200 } });
    // A priced üretim all of whose price went back already: nothing for it.
    const ref2 = `eski-uretim-${rnd(6)}`;
    const w2 = Number((await q("INSERT INTO coin_transfers (kind, from_user, to_user, coins, value_tl, payment_ref, actor, ip, ref) VALUES ('wholesale', NULL, $1, 1000, 220, 'ESKI2', $2, '', $3) RETURNING id", [bank.user.id, admin.user.id, ref2])).rows[0].id);
    await h.credit(bank.user.id, 1000, { channel: 'toptan', ref: ref2, detail: { transfer: w2, paymentRef: 'ESKI2', priceTl: 220 } });
    const led2 = Number((await q("SELECT id FROM ledger WHERE user_id = $1 AND ref = $2", [bank.user.id, ref2])).rows[0].id);
    await h.debit(bank.user.id, 1000, { reason: 'Toptan üretim geri alındı', ref: `${ref2}-geri`, detail: { wholesaleLedger: led2, priceTl: 220, wholesalePriceTl: 220 } });

    const sql = readFileSync(new URL('../migrations/295_coins_bank_satis_degeri.sql', import.meta.url), 'utf8');
    await q(sql);
    // 10.000 × 0,22 × 0,95 = 2.090 TL: 1.000 booked, 1.090 more.
    assert.deepEqual(await outbox(`jeton-satis-${part.transfer}-ek`), {
      type: 'purchase', idempotency_key: `jeton-satis-${part.transfer}-ek`, occurred_at: (await outbox(`jeton-satis-${part.transfer}-ek`)).occurred_at,
      user_ref: bank.user.id, channel: 'jeton_noktasi', amount: '1090.00', currency: 'TRY', product_ref: 'stok_satisi',
    });
    // 2.000 × 0,22 × 0,95 = 418 TL, at the sale's own time.
    const fresh = await outbox(`jeton-satis-${none.transfer}`);
    const at = (await q('SELECT created_at FROM coin_transfers WHERE id = $1', [none.transfer])).rows[0].created_at;
    assert.deepEqual([fresh.type, fresh.amount, Date.parse(fresh.occurred_at)], ['purchase', '418.00', Math.floor(at.getTime())]);
    // 1.000 × 0,22 × 0,95 = 209 TL: 300 booked, 91 back.
    const fark = await outbox(`jeton-satis-${more.transfer}-fark`);
    assert.deepEqual([fark.type, fark.original_key, fark.amount, fark.coins_recovered], ['refund', `jeton-satis-${more.transfer}`, '91.00', 0]);
    assert.equal((await outbox(`jeton-yukleme-${load.id}-ek`)).amount, '600.00');
    // The priced üretim: what is left of its price (2.200 − 1.320) goes back; the panel refunds what is left, no coins.
    const stock = await outbox(`jeton-uretim-stok-${w}`);
    assert.deepEqual([stock.type, stock.original_key, stock.amount, stock.coins_recovered], ['refund', `ledger-${led}`, undefined, 0]);
    assert.equal(await outbox(`jeton-uretim-stok-${w2}`), null);
    // Each sale now reads at its value.
    const list = await ok(call('GET', '/api/admin/jeton/sales', null, admin.session), 'liste');
    const value = (id) => list.rows.find((x) => x.id === id).valueTl;
    assert.deepEqual([value(part.transfer), value(none.transfer), value(more.transfer), value(load.id)], [2090, 418, 209, 800]);

    const count = async () => Number((await q("SELECT count(*) AS n FROM finance_outbox WHERE key LIKE 'jeton-%'")).rows[0].n);
    const before = await count();
    await q(sql);
    assert.equal(await count(), before);
  });

  test('migration 300: 19 Aralık öncesi satışları %2 fireye getirir, yönetime ikramı gelirden çıkarır; iki kez yazmaz', async () => {
    const { bank, make, sell } = await setup();
    await make(20_000);
    const old = await sell(5000);
    const treat = await sell(3000);
    const fan = await sell(1000);
    const after = await sell(1000);
    // Transfers are never changed (a trigger refuses it); the test sets the clock and the notes back without it.
    const alter = (set, ids) => q(`SET session_replication_role = replica; UPDATE coin_transfers SET ${set} WHERE id IN (${ids.map(Number).join()}); RESET session_replication_role`);
    await alter("created_at = '2026-12-15T10:00:00Z'", [old.transfer, treat.transfer, fan.transfer]);
    // Only a treat to the staff was unpaid: the same note on a sale to a person is still a sale.
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [treat.buyer.user.id]);
    await alter("note = 'İkram için jeton'", [treat.transfer, fan.transfer]);
    const sql = readFileSync(new URL('../migrations/300_coins_bank_fire2.sql', import.meta.url), 'utf8');
    await q(sql);
    // 5.000 × 0,22 = 1.100 TL: 1.045 booked (5 %), 1.078 at 2 %, 33 more, at the sale's own time and from the bank.
    assert.deepEqual(await outbox(`jeton-satis-${old.transfer}-fire`), {
      type: 'purchase', idempotency_key: `jeton-satis-${old.transfer}-fire`, occurred_at: '2026-12-15T10:00:00.000Z',
      user_ref: bank.user.id, channel: 'jeton_noktasi', amount: '33.00', currency: 'TRY', product_ref: 'stok_satisi',
    });
    assert.deepEqual(await outbox(`jeton-satis-${treat.transfer}-ikram`), {
      type: 'refund', idempotency_key: `jeton-satis-${treat.transfer}-ikram`, occurred_at: '2026-12-15T10:00:00.000Z',
      original_key: `jeton-satis-${treat.transfer}`, amount: '627.00', coins_recovered: 0, reason: 'İkram jetonu: bedeli alınmadı',
    });
    assert.equal(await outbox(`jeton-satis-${treat.transfer}-fire`), null);
    assert.equal((await outbox(`jeton-satis-${fan.transfer}-fire`)).amount, '6.60');
    assert.equal(await outbox(`jeton-satis-${fan.transfer}-ikram`), null);
    const list = await q("SELECT count(*)::int AS n FROM finance_outbox WHERE key ~ '-(fire|ikram)$'");
    await q(sql);
    assert.deepEqual((await q("SELECT count(*)::int AS n FROM finance_outbox WHERE key ~ '-(fire|ikram)$'")).rows, list.rows);
    // A sale made after the setting changed is left as it was booked (whatever its fire).
    await alter("created_at = '2026-12-19T00:00:16Z'", [after.transfer]);
    await q('DELETE FROM finance_outbox WHERE key = $1', [`jeton-satis-${after.transfer}-fire`]);
    await q(sql);
    assert.equal(await outbox(`jeton-satis-${after.transfer}-fire`), null);
  });
});
