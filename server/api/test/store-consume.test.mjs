// Google Play's consume after a coin purchase is credited (purchases.mjs): it lets the buyer buy the pack again, and the
// coins are already theirs by then. A consume that fails or is slow neither fails nor holds up the purchase's answer:
// the app consumes too, and a retry (the purchase's replay) asks Google again. Against a real Postgres (harness.mjs)
// and a local stand-in for Google Play (fake-stores.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { fakeStores } from './fake-stores.mjs';
import { rnd, startApi } from './harness.mjs';

const stores = await fakeStores();
const h = startApi({ ...stores.env, ALLOW_TEST_TOPUP: '0', GOOGLE_VOIDED_POLL_MIN: '0' });
const buy = (s, token) => h.call('POST', '/api/wallet/purchase', { platform: 'android', productId: 'coins_1000', token }, s);
const until = async (fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await fn()) return true;
  return false;
};

describe('Google Play tüketme', () => {
  test('tüketme isteği koparsa alım yine yüklenmiş olarak döner; yeniden gönderilince tekrar olarak döner ve tüketilir', async () => {
    const buyer = await h.account('Alıcı');
    const token = `drop${rnd(12)}`;
    stores.consume = 'drop';
    let first;
    try {
      const [st, j] = await buy(buyer.session, token);
      assert.equal(st, 200, `jeton yüklendi, cevap da başarılı olmalı: ${j.error}`);
      first = j;
    } finally {
      stores.consume = 'ok';
    }
    assert.equal(first.replay, false);
    assert.equal(first.user.coins, first.coins + first.bonus);
    assert.ok(!stores.consumed.includes(token));
    const [st, again] = await buy(buyer.session, token);
    assert.equal(st, 200, again.error);
    assert.equal(again.replay, true);
    assert.equal(again.user.coins, first.user.coins, 'bir kez yüklenir');
    assert.ok(await until(() => stores.consumed.includes(token)), 'tekrarında tüketildi');
  });

  test('Google yavaş tüketirse alımın cevabı onu beklemez', async () => {
    const buyer = await h.account('Bekleyemeyen');
    const token = `slow${rnd(12)}`;
    stores.consume = 5000;
    try {
      const t0 = Date.now();
      const [st, j] = await buy(buyer.session, token);
      const took = Date.now() - t0;
      assert.equal(st, 200, j.error);
      assert.equal(j.user.coins, j.coins + j.bonus);
      assert.ok(took < 4000, `cevap ${took} ms sürdü`);
    } finally {
      stores.consume = 'ok';
    }
  });
});
