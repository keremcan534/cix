// Şanslı çanta switched off (the owners, 28 Nov 2026: out of the APK, kept on the server and off; live-registry.mjs
// lucky_bags_open). The API's default, without LUCKY_BAGS_OPEN=1: no bag is dropped (nothing taken), none is listed, none
// is joined; a bag dropped while it was on still ends on time and gives everything back to its sender when nobody
// joined. Also the config an app without the built-in games asks for (?games=0): no game ids in it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ LUCKY_BAGS_OPEN: undefined, AUTO_MUTE_REFUSALS: '0', BAG_SWEEP_MS: '200' });
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const me = async (s) => (await call('GET', '/api/me', null, s))[1].user;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what} ${j.error ?? ''}`);
  return j;
};
const SETTINGS = '/api/admin/live-settings';
async function save(admin, changes) {
  const [, view] = await call('GET', SETTINGS, null, admin.session);
  return ok(call('POST', SETTINGS, { changes, reason: 'Şanslı çanta testi', baseV: view.v, confirm: true }, admin.session), 'canlı ayar');
}
const drop = (s, room) => call('POST', '/api/lucky-bags', { room, kind: 'coins', amount: 1000, packets: 5, delay: 0, followersOnly: false, ref: rnd(6) }, s);

describe('Şanslı çanta kapalı (varsayılan)', () => {
  test('çanta atılamaz, jeton düşmez; liste boş; dokunulamaz', async () => {
    const owner = await signUp('Oda Sahibi');
    const room = (await ok(call('POST', '/api/rooms', { title: `Çanta ${rnd(2)}` }, owner.session), 'oda')).room.id;
    const rich = await signUp('Cömert');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, rich.session), 'yükleme');
    const before = (await me(rich.session)).coins;
    const [st, j] = await drop(rich.session, room);
    assert.equal(st, 409);
    assert.equal(j.error, 'Şanslı çanta şu an kapalı');
    assert.equal((await me(rich.session)).coins, before, 'jeton düşmedi');
    assert.equal((await q('SELECT count(*)::int AS n FROM lucky_bags')).rows[0].n, 0);
    const list = await ok(call('GET', `/api/lucky-bags?room=${room}`, null, rich.session), 'liste');
    assert.deepEqual(list.bags, []);
  });

  test('açıkken atılmış çanta kapatılınca görünmez, dokunulamaz; süresi dolunca jeton atana döner', async () => {
    const admin = await signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const owner = await signUp('Oda Sahibi 2');
    const room = (await ok(call('POST', '/api/rooms', { title: `Çanta ${rnd(2)}` }, owner.session), 'oda')).room.id;
    const rich = await signUp('Cömert 2');
    await ok(call('POST', '/api/wallet/test-topup', { amount: 5000, ref: rnd(6) }, rich.session), 'yükleme');
    const before = (await me(rich.session)).coins;

    await save(admin, { lucky_bags_open: ['everyone'] });
    const bag = (await ok(drop(rich.session, room), 'çanta')).bag;
    assert.equal((await me(rich.session)).coins, before - 1000);
    await save(admin, { lucky_bags_open: [] });

    const other = await signUp('Dokunan');
    assert.deepEqual((await ok(call('GET', `/api/lucky-bags?room=${room}`, null, other.session), 'liste')).bags, []);
    const [st, j] = await call('POST', '/api/lucky-bags/grab', { id: bag.id }, other.session);
    assert.equal(st, 409);
    assert.equal(j.code, 'off');
    assert.equal((await q('SELECT count(*)::int AS n FROM lucky_bag_entries WHERE bag_id = $1', [bag.id])).rows[0].n, 0);

    await q("UPDATE lucky_bags SET closes_at = now() - interval '1 second' WHERE id = $1", [bag.id]);
    for (let i = 0; i < 60 && (await q('SELECT status FROM lucky_bags WHERE id = $1', [bag.id])).rows[0].status === 'open'; i++) await new Promise((r) => setTimeout(r, 100));
    assert.notEqual((await q('SELECT status FROM lucky_bags WHERE id = $1', [bag.id])).rows[0].status, 'open', 'çanta kapandı');
    assert.equal((await me(rich.session)).coins, before, 'kimse katılmadı: jetonun hepsi atana döndü');
  });
});

describe('Oyunsuz uygulamanın ayarı', () => {
  test('?games=0 ile kapalı oyunların listesi gelmez; eski uygulama listeyi yine alır', async () => {
    const [, plain] = await call('GET', '/api/config');
    assert.ok(Array.isArray(plain.gamesOff) && Array.isArray(plain.gamesStaff), 'eski uygulama için liste var');
    const [st, lean] = await call('GET', '/api/config?games=0');
    assert.equal(st, 200);
    assert.equal('gamesOff' in lean, false);
    assert.equal('gamesStaff' in lean, false);
    assert.equal(lean.minVersion, plain.minVersion);
    assert.deepEqual(lean.featuresOff, plain.featuresOff);
  });
});
