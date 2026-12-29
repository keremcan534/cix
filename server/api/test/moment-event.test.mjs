// Etkinliği anında paylaş (owners, 29 Dec 2026: "etkinlikler oda sahipleri ve süper yöneticiler tarafından kendi
// anlarında paylaşılabilsin"): who may, when, once per event; the card follows the event; what an older app reads; who
// doesn't see it. MOMENT_CHARM stays at its real value, so nobody here reaches the Yankı level posting asks.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', EVENT_SWEEP_MS: '3600000', RANKINGS_CACHE_MS: '0' });
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, what) => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  return j;
};
const inMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const setRank = (r, user, rank) => ok(call('POST', '/api/rooms/admin', { room: r.room, user: user.user.id, ...(rank ? { super: rank === 2 } : { admin: false }) }, r.owner.session), 'yetki');
/** A room with its owner, a Süper Yönetici and a Yönetici, and an approved event in it. */
async function staged(over = {}) {
  const owner = await signUp(`Sahip ${rnd(2)}`);
  const room = (await ok(call('POST', '/api/rooms', { title: 'Mavi Oda' }, owner.session), 'oda')).room.id;
  const r = { owner, room, sup: await signUp('Süper Selin'), admin: await signUp('Yönetici Yavuz'), fan: await signUp('Misafir'), boss: await h.account('Yönetim', 'admin') };
  await setRank(r, r.sup, 2);
  await setRank(r, r.admin, 1);
  const plan = { room, category: 'tanisma', title: 'Akustik Gece', description: 'Gitarla şarkılar', rules: 'Saygılı ol', startsAt: inMinutes(90), minutes: 60, capacity: 30, ...over };
  r.plan = plan;
  r.event = (await ok(call('POST', '/api/events', plan, owner.session), 'başvuru')).event.id;
  return r;
}
const approve = (r) => ok(call('POST', '/api/admin/events/review', { id: r.event, approve: true }, r.boss.session), 'onay');
const share = (r, who, over = {}) => call('POST', '/api/moments', { event: r.event, ref: rnd(10), ...over }, who.session);
const of = async (author, who) => (await ok(call('GET', `/api/moments?user=${author.user.id}`, null, who.session), 'profil')).moments;
const one = async (r, who) => (await ok(call('GET', `/api/events/one?id=${r.event}`, null, who.session), 'detay')).event;

describe('Etkinliği anında paylaş', () => {
  test('oda sahibi ve Süper Yönetici Yankı seviyesi olmadan paylaşır; Yönetici, üye ve başka odanın sahibi paylaşamaz', async () => {
    const r = await staged();
    await approve(r);
    const other = await staged();
    assert.equal((await refused(call('POST', '/api/moments', { text: 'merhaba', ref: rnd(10) }, r.owner.session), 403, 'düz an')).code, 'charm');

    const a = await one(r, r.owner);
    assert.deepEqual([a.can.post, a.post], [true, null]);
    const mine = await ok(share(r, r.owner, { text: 'Hepinizi bekliyorum' }), 'sahip');
    assert.deepEqual([mine.moment.note, mine.moment.event.id, mine.moment.event.title, mine.moment.event.state], ['Hepinizi bekliyorum', r.event, 'Akustik Gece', 'upcoming']);
    assert.equal((await one(r, r.owner)).post, mine.moment.id);
    const sup = await ok(share(r, r.sup), 'süper, notsuz');
    assert.equal(sup.moment.note, '');
    assert.equal(sup.moment.author.id, r.sup.user.id, 'kendi anında');

    const why = 'Etkinliği anında yalnız oda sahibi ve Süper Yönetici paylaşabilir';
    for (const who of [r.admin, r.fan, other.owner, r.boss]) assert.equal((await refused(share(r, who), 403, 'yetkisiz')).error, why);
    assert.equal((await one(r, r.admin)).can.post, false);
    assert.equal('post' in (await one(r, r.fan)), false);
    await setRank(r, r.sup, 0);
    assert.equal((await one(r, r.sup)).can.post, false);
    assert.equal((await of(r.sup, r.fan)).length, 1, 'yetkisi alınanın eski paylaşımı durur');
  });

  test('kişi başına bir kez; aynı istek ve aynı anda iki istek tek an olur; silince yeniden paylaşılır', async () => {
    const r = await staged();
    await approve(r);
    const ref = rnd(10);
    const first = await ok(share(r, r.owner, { ref }), 'ilk');
    const again = await ok(share(r, r.owner, { ref }), 'tekrar');
    assert.deepEqual([again.replay, again.moment.id], [true, first.moment.id]);
    const twice = await refused(share(r, r.owner), 409, 'ikinci');
    assert.deepEqual([twice.code, twice.error], ['event_posted', 'Bu etkinliği zaten anında paylaştın']);
    const both = await Promise.all([share(r, r.sup), share(r, r.sup)]);
    assert.deepEqual(both.map(([st]) => st).sort(), [200, 409]);

    await ok(call('POST', '/api/moments/delete', { id: first.moment.id }, r.owner.session), 'sil');
    assert.equal((await one(r, r.owner)).post, null);
    assert.equal((await ok(share(r, r.owner), 'yeniden')).replay, false);
  });

  test('not süzgeçten geçer, 300 harfi geçmez; fotoğraf eklenmez', async () => {
    const r = await staged();
    await approve(r);
    await refused(share(r, r.owner, { text: 'beni ara 0532 123 45 67' }), 400, 'numara');
    await refused(share(r, r.owner, { text: 'a b '.repeat(80) }), 400, 'uzun');
    await refused(share(r, r.owner, { imageUrl: 'https://x.test/a.jpg' }), 400, 'fotoğraf');
    await refused(share(r, r.owner, { event: 'yok' }), 400, 'bozuk');
    await refused(share(r, r.owner, { event: 999999 }), 404, 'olmayan');
    assert.equal((await of(r.owner, r.fan)).length, 0);
  });

  test('kart etkinliği izler: incelemede ve kaldırılınca görünmez, başlayınca, bitince ve iptalde yazar; eski uygulama yazıyı okur', async () => {
    const r = await staged();
    assert.equal((await refused(share(r, r.owner), 409, 'incelemede')).error, 'Yalnız yaklaşan ya da süren etkinlik paylaşılabilir');
    await approve(r);
    const { moment } = await ok(share(r, r.owner, { text: 'Gelin' }), 'paylaş');
    assert.match(moment.text, /^Gelin\n📅 “Akustik Gece” etkinliği: \d+ \S+ \d{4} \d\d:\d\d, “Mavi Oda” odasında\.$/);

    // Edited: back in review, so its new words show to nobody until they are approved.
    await ok(call('POST', '/api/events/edit', { ...r.plan, id: r.event, title: 'Yeni Gece' }, r.owner.session), 'düzenle');
    for (const tab of ['recent', 'popular']) assert.equal((await ok(call('GET', `/api/moments?tab=${tab}`, null, r.fan.session))).moments.some((m) => m.id === moment.id), false, tab);
    await refused(call('GET', `/api/moments/comments?id=${moment.id}`, null, r.fan.session), 404, 'yorumlar');
    await approve(r);
    for (const tab of ['recent', 'popular']) assert.equal((await ok(call('GET', `/api/moments?tab=${tab}`, null, r.fan.session))).moments.find((m) => m.id === moment.id).event.title, 'Yeni Gece', tab);

    await h.sql.query("UPDATE events SET started_at = now() WHERE id = $1", [r.event]);
    assert.deepEqual((await of(r.owner, r.fan)).map((m) => [m.event.state, m.text]), [['live', 'Gelin\n📅 “Yeni Gece” etkinliği şu an “Mavi Oda” odasında sürüyor.']]);
    await h.sql.query("UPDATE events SET ended_at = now(), end_reason = 'owner' WHERE id = $1", [r.event]);
    assert.deepEqual((await of(r.owner, r.fan)).map((m) => [m.event.state, m.text]), [['ended', 'Gelin\n📅 “Yeni Gece” etkinliği sona erdi.']]);
    await refused(share(r, r.sup), 409, 'biten');

    const c = await staged();
    await approve(c);
    await ok(share(c, c.owner), 'paylaş');
    await ok(call('POST', '/api/events/cancel', { id: c.event }, c.owner.session), 'iptal');
    assert.deepEqual((await of(c.owner, c.fan)).map((m) => [m.event.state, m.text]), [['cancelled', '📅 “Akustik Gece” etkinliği iptal edildi.']]);

    const d = await staged();
    await approve(d);
    await ok(share(d, d.sup), 'paylaş');
    await ok(call('POST', '/api/admin/events/remove', { id: d.event, reason: 'Uygunsuz' }, d.boss.session), 'kaldır');
    assert.equal((await of(d.sup, d.fan)).length, 0, 'yönetimin kaldırdığı');
  });

  test('oda sahibiyle engelli olan Süper Yöneticinin paylaşımını da görmez; şikâyette etkinliğin adı yazar', async () => {
    const r = await staged();
    await approve(r);
    const { moment } = await ok(share(r, r.sup), 'paylaş');
    assert.equal((await of(r.sup, r.fan)).length, 1);
    await ok(call('POST', '/api/report', { type: 'moment', id: moment.id, reason: 'Uygunsuz içerik' }, r.fan.session), 'şikâyet');
    const rep = (await ok(call('GET', '/api/admin/reports?status=open', null, r.boss.session), 'kuyruk')).reports.find((x) => x.target.type === 'moment' && x.target.id === moment.id);
    assert.equal(rep.target.content.text, '📅 Etkinlik: Akustik Gece');
    await ok(call('POST', '/api/block', { to: r.owner.user.id, block: true }, r.fan.session), 'engel');
    assert.equal((await of(r.sup, r.fan)).length, 0);
  });
});
