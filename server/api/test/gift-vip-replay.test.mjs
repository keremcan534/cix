// Members-only gifts (gifts.mjs checkVipGift) against a real Postgres: the VIP check runs after the ref claim, inside the
// money transaction. A retry of a gift that went through before the sender's VIP level
// fell gets its replay and is not charged again; a new send below the level is 403 `vip_required` with the Turkish
// sentence in `error` (older apps read only that), and nothing moves.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SVIP_XP } from '../catalog.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const me = async (u) => (await ok(call('GET', '/api/me', null, u.session), 'ben')).user;
/** VIP points straight on the account (not money: purchases.mjs adds them with a store top-up), as levels.test.mjs. */
const setSvip = (u, xp) => q('UPDATE users SET svip_xp = $2 WHERE id = $1', [u.user.id, xp]);

/** The cheapest members-only gift on sale, from the catalog a newer app reads. */
async function vipGift() {
  const cat = await ok(call('GET', '/api/catalog?gifts=2'), 'katalog');
  const gift = cat.gifts.filter((g) => g.minSvip > 0 && !g.custom).sort((x, y) => x.price - y.price)[0];
  assert.ok(gift && gift.minSvip <= SVIP_XP.length, 'satışta bir VIP hediyesi');
  return gift;
}
const ledgerRows = async (u, ref) => (await q("SELECT count(*)::int AS n FROM ledger WHERE user_id = $1 AND currency = 'coin' AND ref = $2", [u.user.id, ref])).rows[0].n;

describe('Üyelere özel hediye: VIP kontrolü istek kimliğinden sonra', () => {
  test('gitmiş hediyenin tekrarı, VIP seviyesi düştükten sonra da tekrarını alır; yeni gönderim 403 vip_required, jeton düşmez', async () => {
    const gift = await vipGift();
    const s = await signUp('VIP Gönderen');
    const r = await signUp('Hediye Alıcısı');
    await setSvip(s, SVIP_XP[gift.minSvip - 1]);
    await h.credit(s.user.id, gift.price * 3);
    const ref = rnd(8);
    const send = (key) => call('POST', '/api/gifts/send', { to: r.user.id, giftId: gift.id, count: 1, price: gift.price, ref: key }, s.session);

    const first = await ok(send(ref), `VIP ${gift.minSvip} gönderir`);
    assert.deepEqual([first.replay, first.total], [false, gift.price]);
    const coins = (await me(s)).coins;
    const diamonds = (await me(r)).diamonds;

    // The sender's VIP level falls (the level drop, a refund): the phone's retry of the same send is that send's replay.
    await setSvip(s, 0);
    const again = await ok(send(ref), 'tekrar');
    assert.deepEqual([again.replay, again.total], [true, gift.price], 'tekrar, ilk gönderimi anlatır');
    assert.equal((await me(s)).coins, coins, 'tekrarda jeton düşmedi');
    assert.equal((await me(r)).diamonds, diamonds, 'tekrarda elmas eklenmedi');
    assert.equal((await q('SELECT count(*)::int AS n FROM gift_events WHERE sender = $1 AND ref = $2', [s.user.id, ref])).rows[0].n, 1);
    assert.equal(await ledgerRows(s, ref), 1, 'tek harcama satırı');

    // A new send below the level is refused, with the shop's code and the sentence older apps show.
    const fresh = rnd(8);
    const [st, j] = await send(fresh);
    assert.equal(st, 403);
    assert.equal(j.code, 'vip_required');
    assert.equal(j.error, `${gift.name} VIP ${gift.minSvip} ve üstü için`);
    assert.equal((await me(s)).coins, coins, 'reddedilende jeton düşmedi');
    assert.equal((await me(r)).diamonds, diamonds, 'reddedilende elmas yok');
    assert.equal((await q('SELECT count(*)::int AS n FROM gift_events WHERE sender = $1 AND ref = $2', [s.user.id, fresh])).rows[0].n, 0);
    assert.equal(await ledgerRows(s, fresh), 0, 'istek kimliği boşa harcanmadı');

    // The level back: the refused ref is still free and sends now (the refusal claimed nothing).
    await setSvip(s, SVIP_XP[gift.minSvip - 1]);
    const later = await ok(send(fresh), 'seviye geri gelince');
    assert.deepEqual([later.replay, later.total], [false, gift.price]);
    assert.equal((await me(s)).coins, coins - gift.price);
  });
});
