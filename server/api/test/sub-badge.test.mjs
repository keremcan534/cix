// The Abonelik's badge as others see it (levels.mjs sub_badge, economy.mjs looksOf `sub`): on their look while the
// Abonelik runs and the panel gives the right, on nobody else's, and apart from the VIP level.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;

test('abone rozeti: abonelik sürerken herkese görünür, bitince kalkar, panelden kapanır', async () => {
  const [sub, plain, viewer, admin] = [await signUp('Abone'), await signUp('Düz'), await signUp('Bakan'), await signUp('Yönetici')];
  await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  const looks = async () => {
    const [st, j] = await call('GET', `/api/looks?ids=${sub.user.id},${plain.user.id}`, null, viewer.session);
    assert.equal(st, 200, j.error);
    return [j.looks[sub.user.id], j.looks[plain.user.id]];
  };
  assert.ok((await looks()).every((l) => !('sub' in l)), 'abone değilken alan yok');

  const [st, j] = await call('POST', '/api/vip/subscribe', { platform: 'test', productId: 'vip_30d', transactionId: `t${Date.now()}abone` }, sub.session);
  assert.equal(st, 200, j.error);
  const [a, b] = await looks();
  assert.equal(a.sub, true);
  assert.equal(a.vipLevel, 0, 'abonelik başkasına VIP seviyesi göstermez');
  assert.ok(!('sub' in b));

  const save = async (on) => {
    const v = (await call('GET', '/api/admin/levels', null, admin.session))[1].systems.find((x) => x.system === 'sub');
    assert.ok(v.doc.perks.some((p) => p.key === 'sub_badge'), 'panelde listelenir');
    const doc = { ...v.doc, perks: v.doc.perks.map((p) => (p.key === 'sub_badge' ? { ...p, on } : p)) };
    const [s, r] = await call('POST', '/api/admin/levels/save', { system: 'sub', doc, rev: v.rev, confirm: true }, admin.session);
    assert.equal(s, 200, r.error);
  };
  await save(false);
  assert.ok(!('sub' in (await looks())[0]), 'panelden kapatıldı');
  await save(true);
  assert.equal((await looks())[0].sub, true);

  await h.sql.query("UPDATE users SET vip_sub_until = now() - interval '1 minute' WHERE id = $1", [sub.user.id]);
  assert.ok(!('sub' in (await looks())[0]), 'süresi bitti');
});
