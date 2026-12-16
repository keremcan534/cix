// Coins Bank satışı gelir (jeton.mjs queueStockSale; owners, 16 Dec 2026): stock made for a Jeton Noktası at 0 TL is
// management's own, so each sale of it goes to the finance panel as money when the bank makes it: the toptan price less
// the fire (Canlı ayarlar › jeton_wholesale_tl, jeton_fire_pct). Stock made with a price was booked when it was made and
// brings nothing more. A management load of such stock books what the person paid; taking the load back gives back the
// share that came back. Migration 284 queues the sales made before in the same shape.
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
  const make = (coins, priceTl) => ok(call('POST', '/api/admin/jeton/wholesale', { bank: bank.user.id, coins, priceTl, paymentRef: `U-${rnd(4)}`, ref: rnd(6) }, admin.session), 'üretim');
  const sell = async (coins) => {
    const buyer = await signUp('Alıcı');
    const r = await ok(call('POST', '/api/jeton/transfer', { to: buyer.user.id, coins, ref: rnd(8) }, bank.session), 'satış');
    return { buyer, transfer: r.transfer.id };
  };
  return { admin, bank, make, sell };
}

describe('Coins Bank satışı gelir', () => {
  test('0 TL stoktan satış: toptan fiyattan %5 fire düşülerek, bankadan, jetonsuz bir satın alma', async () => {
    const { bank, make, sell } = await setup();
    await make(50_000, 0);
    const { transfer } = await sell(12_345);
    const e = await outbox(`jeton-satis-${transfer}`);
    // 12.345 × 220 / 1.000 = 2.715,90 TL; %5 fire: 2.580,105 → 2.580,11 TL.
    assert.deepEqual(
      { type: e.type, user_ref: e.user_ref, channel: e.channel, amount: e.amount, currency: e.currency, product_ref: e.product_ref, coins: e.coins },
      { type: 'purchase', user_ref: bank.user.id, channel: 'jeton_noktasi', amount: '2580.11', currency: 'TRY', product_ref: 'stok_satisi', coins: undefined },
    );
    assert.ok(!Number.isNaN(Date.parse(e.occurred_at)));
  });

  test('parası ödenmiş stoktan satış gelir yazmaz (üretimde yazıldı)', async () => {
    const { make, sell } = await setup();
    await make(20_000, 4400);
    const { transfer } = await sell(5000);
    assert.equal(await outbox(`jeton-satis-${transfer}`), null);
  });

  test('karışık stok: yalnız 0 TL stoktan çıkan jetonlar sayılır; fire ve toptan fiyat Canlı ayarlardan', async () => {
    const { make, sell } = await setup();
    await make(3000, 660);
    await make(10_000, 0);
    await h.setLive({ jeton_fire_pct: 10, jeton_wholesale_tl: 200 });
    try {
      const { buyer, transfer } = await sell(8000);
      // The buyer's lots point at the bank's lots they came from; those of the 0 TL üretim are the unpaid part.
      const unpaid = Number(
        (
          await q(
            `SELECT coalesce(sum(b.amount), 0) AS n FROM coin_lots b JOIN coin_lots s ON s.id = b.source_lot JOIN coin_transfers w ON w.id = s.transfer_id
              WHERE b.user_id = $1 AND b.transfer_id = $2 AND w.kind = 'wholesale' AND w.value_tl = 0`,
            [buyer.user.id, transfer],
          )
        ).rows[0].n,
      );
      assert.ok(unpaid > 0 && unpaid <= 8000, `ödenmemiş kısım: ${unpaid}`);
      const e = await outbox(`jeton-satis-${transfer}`);
      assert.equal(e.amount, (Math.round(unpaid * 200 * 0.9) / 1000).toFixed(2));
    } finally {
      await h.setLive({ jeton_fire_pct: 5, jeton_wholesale_tl: 220 });
    }
  });

  test('yönetim yüklemesi 0 TL stoktan: kişinin ödediği yazılır; geri alınınca dönen pay iade olur', async () => {
    const { admin, bank, make } = await setup();
    await make(40_000, 0);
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

  test('geri alınan yüklemenin jetonları bankanın 0 TL stoku sayılır: tekrar satılınca yine gelir', async () => {
    const { admin, bank, make, sell } = await setup();
    await make(5000, 0);
    const person = await signUp('Yanlış');
    const load = (await ok(call('POST', '/api/admin/jeton/load', { bank: bank.user.id, to: person.user.id, coins: 5000, valueTl: 1000, ref: rnd(8) }, admin.session), 'yükleme')).transfer;
    await ok(call('POST', '/api/admin/jeton/reverse', { transfer: load.id, reason: 'Yanlış kişi' }, admin.session), 'geri al');
    assert.equal((await outbox(`jeton-yukleme-geri-${load.id}`)).amount, '1000.00');
    const { transfer } = await sell(5000);
    // 5.000 × 220 / 1.000 = 1.100 TL; %5 fire: 1.045 TL.
    assert.equal((await outbox(`jeton-satis-${transfer}`)).amount, '1045.00');
  });

  test('migration 284: daha önce yapılmış satışları aynı biçimde sıraya koyar, iki kez koymaz', async () => {
    const { make, sell } = await setup();
    await make(30_000, 0);
    const { transfer } = await sell(7777);
    const key = `jeton-satis-${transfer}`;
    const live = await outbox(key);
    await q('DELETE FROM finance_outbox WHERE key = $1', [key]);
    const sql = readFileSync(new URL('../migrations/284_jeton_stok_satisi.sql', import.meta.url), 'utf8');
    await q(sql);
    const again = await outbox(key);
    assert.deepEqual({ ...again, occurred_at: null }, { ...live, occurred_at: null });
    await q(sql);
    assert.equal((await q('SELECT count(*)::int AS n FROM finance_outbox WHERE key = $1', [key])).rows[0].n, 1);
  });
});
