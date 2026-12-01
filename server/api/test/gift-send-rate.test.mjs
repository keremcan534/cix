// Fast gift combos (owners, 21 Nov 2026: "hızlı gönderim yapınca çok fazla istek diyor, atıcıyı durduruyor"): gift
// sends have their own per-session budget, apart from the room's reads.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

// A small general budget, so the test can use it up; gift sends keep the default wide one.
const h = startApi({ RATE_ALL: '40', RATE_SEND: undefined });
const { call, signUp } = h;

const topUp = async (s, amount) => {
  for (; amount >= 10000; amount -= 10000) assert.equal((await call('POST', '/api/wallet/test-topup', { amount: 10000, ref: rnd(6) }, s))[0], 200);
};
async function player(name) {
  const p = await signUp(name);
  await h.sql.query("UPDATE users SET birth_date = '1990-01-01' WHERE id = $1", [p.user.id]);
  await topUp(p.session, 50000);
  for (const [sku, price] of [['fr-silver', 800], ['en-sparkle', 200]]) {
    assert.equal((await call('POST', '/api/shop/buy', { sku, price, ref: rnd(6) }, p.session))[0], 200);
  }
  return p;
}

describe('Hızlı hediye gönderimi', () => {
  test('odanın okumaları kotayı doldursa da hediye gönderimi durmaz', async () => {
    const a = await player('Hızlı');
    const b = await signUp('Alıcı');
    // The room's reads use up the session's general budget…
    let refused = 0;
    for (let i = 0; i < 45; i++) if ((await call('GET', '/api/me', null, a.session))[0] === 429) refused++;
    assert.ok(refused > 0, 'the general budget is used up');
    // …and a fast combo still goes out.
    for (let i = 0; i < 80; i++) {
      const [st, j] = await call('POST', '/api/gifts/send', { to: b.user.id, giftId: 'g4', count: 1, ref: rnd(6) }, a.session);
      assert.equal(st, 200, j.error);
    }
  });
});
