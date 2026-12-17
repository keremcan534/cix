// Kademe eşyaları (the owners' decisions 2 and 10, 29 Nov 2026; rank-privileges.mjs rankItemsOf, rank-privileges-admin.mjs):
// staff link a Mağaza frame, mic effect or entry effect to a Rütbe tier; until one tier has one, the right is
// "Yakında". A tier without its own wears the nearest lower tier's; the person's own worn item comes first; turning
// the right off in Rütbe Ayrıcalıklarım takes it off; a suspended or ended Rütbe wears nothing of it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const PRICE = [15_000, 60_000, 150_000, 400_000, 1_000_000];
async function member(name, tier) {
  const u = await signUp(name);
  if (tier) {
    await h.credit(u.user.id, PRICE[tier - 1]);
    await ok(call('POST', '/api/shop/buy', { sku: `noble-${tier}`, price: PRICE[tier - 1], ref: rnd(8) }, u.session), 'rütbe al');
  }
  return u;
}
let admin;
const adminOf = async () => (admin ??= await h.account(`Eşya Yöneticisi ${rnd(3)}`, 'admin'));
const view = async () => ok(call('GET', '/api/admin/ranks/items', null, (await adminOf()).session), 'kademe eşyaları');
const link = async (key, tier, sku) => call('POST', '/api/admin/ranks/items/save', { key, tier, sku }, (await adminOf()).session);
const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];
const soon = async (u, key) => (await ok(call('GET', '/api/ranks/privilege-matrix', null, u.session), 'matris')).privileges.find((p) => p.key === key).soon;

describe('Kademe eşyaları', () => {
  test('her kademe kendi çerçevesini giyer; bağlanınca o kademe bağlananı giyer; kendi taktığı önce gelir', async () => {
    const v = await signUp('Eşya Bakan');
    const { choices } = await view();
    const frame = choices.find((c) => c.kind === 'frame');
    const frame2 = choices.filter((c) => c.kind === 'frame')[1];
    assert.ok(frame && frame2, 'mağazada çerçeve var');
    assert.equal(await soon(v, 'RANK_AVATAR_FRAME'), false);
    const low = await member('Çerçevesiz Şövalye', 1);
    const kont = await member('Çerçeveli Kont', 3);
    assert.deepEqual([(await lookOf(v, low)).frame, (await lookOf(v, kont)).frame], ['fr-rutbe-1', 'fr-rutbe-3']);

    const after = await ok(link('RANK_AVATAR_FRAME', 3, frame.sku), 'bağla');
    const row = after.rights.find((r) => r.key === 'RANK_AVATAR_FRAME');
    assert.deepEqual(row.tiers.map((t) => [t.sku, t.worn]), [[null, 'fr-rutbe-1'], [null, 'fr-rutbe-2'], [frame.sku, frame.sku], [null, 'fr-rutbe-4'], [null, 'fr-rutbe-5']]);
    assert.equal(row.ready, true);
    assert.equal((await lookOf(v, kont)).frame, frame.sku, 'Kont bağlananı giyer');
    assert.equal((await lookOf(v, low)).frame, 'fr-rutbe-1', 'Şövalye kendininkini giyer');

    // Their own frame comes first.
    await ok(call('POST', '/api/admin/economy/grant', { userId: kont.user.id, sku: frame2.sku, days: 7, reason: 'Deneme', ref: rnd(8) }, admin.session), 'çerçeve ver');
    await ok(call('POST', '/api/shop/equip', { slot: 'frame', sku: frame2.sku }, kont.session), 'tak');
    assert.equal((await lookOf(v, kont)).frame, frame2.sku);
    await ok(call('POST', '/api/shop/equip', { slot: 'frame', sku: null }, kont.session), 'çıkar');
    assert.equal((await lookOf(v, kont)).frame, frame.sku, 'kendi çerçevesini çıkarınca rütbeninki');

    // Turned off: none; suspended: none.
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_AVATAR_FRAME: false } }, kont.session), 'kapat');
    assert.equal((await lookOf(v, kont)).frame, null);
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_AVATAR_FRAME: true } }, kont.session), 'aç');
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: kont.user.id, reason: 'Şikâyet inceleniyor' }, admin.session), 'askı');
    assert.equal((await lookOf(v, kont)).frame, null, 'askıda');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: kont.user.id, reason: 'Bitti' }, admin.session), 'askı kalktı');

    await ok(link('RANK_AVATAR_FRAME', 3, null), 'kaldır');
    assert.equal((await lookOf(v, kont)).frame, 'fr-rutbe-3', 'yine kendi çerçevesi');
  });

  test('her kademe kendi mikrofon efektini giyer (mf-rutbe-N); bağlanan önce gelir; kapatınca ve askıda yok', async () => {
    const v = await signUp('Halka Bakan');
    assert.equal(await soon(v, 'RANK_MIC_EFFECT'), false, 'artık Yakında değil');
    const sov = await member('Halkalı Şövalye', 1);
    const duk = await member('Halkalı Dük', 5);
    const none = await signUp('Rütbesiz');
    assert.deepEqual([(await lookOf(v, sov)).micfx, (await lookOf(v, duk)).micfx, (await lookOf(v, none)).micfx ?? null], ['mf-rutbe-1', 'mf-rutbe-5', null]);
    const row = (await view()).rights.find((r) => r.key === 'RANK_MIC_EFFECT');
    assert.deepEqual(row.tiers.map((t) => [t.worn, t.wornName]), [1, 2, 3, 4, 5].map((n, i) => [`mf-rutbe-${n}`, `${['Şövalye', 'Vikont', 'Kont', 'Markiz', 'Dük'][i]} halkası`]));
    // Their own shop effect comes first.
    await ok(call('POST', '/api/shop/equip', { slot: 'micfx', sku: 'an-mic-wave' }, duk.session), 'kendi efekti');
    assert.equal((await lookOf(v, duk)).micfx, 'an-mic-wave');
    await ok(call('POST', '/api/shop/equip', { slot: 'micfx', sku: null }, duk.session), 'çıkar');
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_MIC_EFFECT: false } }, duk.session), 'kapat');
    assert.equal((await lookOf(v, duk)).micfx ?? null, null, 'kapalı');
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_MIC_EFFECT: true } }, duk.session), 'aç');
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: duk.user.id, reason: 'İnceleme' }, (await adminOf()).session), 'askı');
    assert.equal((await lookOf(v, duk)).micfx ?? null, null, 'askıda');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: duk.user.id, reason: 'Bitti' }, admin.session), 'askı kalktı');
    assert.equal((await lookOf(v, duk)).micfx, 'mf-rutbe-5');
  });

  test('mikrofon efekti ve giriş efekti de bağlanır; yanlış tür, yetkisiz ve geçersiz istek reddedilir; denetime yazılır', async () => {
    const v = await signUp('Efekt Bakan');
    const { choices } = await view();
    // A Mağaza mic effect (the list has the voice waves too, as mic effects: kindName Ses dalgası).
    const mic = choices.find((c) => c.kind === 'micfx' && c.kindName === 'Mikrofon efekti');
    const wave = choices.find((c) => c.kind === 'micfx' && c.kindName === 'Ses dalgası');
    const entry = choices.find((c) => c.kind === 'entry');
    const frame = choices.find((c) => c.kind === 'frame');
    assert.ok(mic && entry, 'mağazada mikrofon ve giriş efekti var');
    const duk = await member('Efektli Dük', 5);
    await ok(link('RANK_MIC_EFFECT', 5, mic.sku), 'mikrofon');
    await ok(link('RANK_ENTRY_EFFECT', 4, entry.sku), 'giriş');
    const l = await lookOf(v, duk);
    assert.deepEqual([l.micfx, l.entry, l.rank.entry], [mic.sku, entry.sku, true]);
    assert.equal(await soon(v, 'RANK_MIC_EFFECT'), false);
    // A voice wave linked as the mic effect: worn in the wave slot.
    if (wave) {
      await ok(link('RANK_MIC_EFFECT', 5, wave.sku), 'dalga');
      const w = await lookOf(v, duk);
      assert.deepEqual([w.wave, w.micfx], [wave.sku, null]);
      await ok(link('RANK_MIC_EFFECT', 5, mic.sku), 'mikrofon');
    }

    assert.equal((await link('RANK_MIC_EFFECT', 5, frame.sku))[0], 400, 'çerçeve mikrofon efekti olamaz');
    assert.equal((await link('RANK_BADGE', 1, frame.sku))[0], 400, 'rozete eşya bağlanmaz');
    assert.equal((await link('RANK_MIC_EFFECT', 9, mic.sku))[0], 400);
    assert.equal((await call('POST', '/api/admin/ranks/items/save', { key: 'RANK_MIC_EFFECT', tier: 1, sku: mic.sku }, v.session))[0], 403);
    const audit = (await h.sql.query("SELECT detail FROM audit_events WHERE action = 'ranks.item' AND detail->>'key' = 'RANK_ENTRY_EFFECT' ORDER BY id DESC LIMIT 1")).rows[0];
    assert.deepEqual([audit.detail.tier, audit.detail.before, audit.detail.after], [4, null, entry.sku]);
    await ok(link('RANK_MIC_EFFECT', 5, null), 'temizle');
    await ok(link('RANK_ENTRY_EFFECT', 4, null), 'temizle');
  });
});
