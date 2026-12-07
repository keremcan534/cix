// Yayıncı cezaları (streamer-penalty.mjs, wallet.mjs settleFineDebt) against a real Postgres: the centre fines a
// streamer in diamonds; what may leave goes at once, the rest is a debt that holds her diamonds back and is paid by
// every diamond that unlocks or comes in. Locked gift diamonds are never taken. A cancel drops the debt and gives back
// what was paid. Rights, idempotency, the types, the notices.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0', FINE_DEBT_SWEEP_MS: '400' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;
const wallet = async (id) => (await q('SELECT diamonds, fine_debt FROM users WHERE id = $1', [id]))[0];
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) assert.fail('beklenen durum gelmedi');
    await new Promise((r) => setTimeout(r, 100));
  }
};

async function account(name) {
  const s = await signUp(name);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Yayıncı cezaları', () => {
  let admin, star, other, types;

  test('kurulum ve türler: 6 tür, değiştirilebilir, aynı ad (İ/i) reddedilir, yalnız defter yetkisi', async () => {
    [admin, star, other] = await Promise.all(['Merkez', 'Yayıncı', 'Yabancı'].map((n) => account(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    types = ok(await admin.get('/api/admin/agency/streamer-penalty-types')).types;
    assert.equal(types.length, 6);
    assert.ok(types.every((t) => t.diamonds === 0 && t.active));
    refused(await other.get('/api/admin/agency/streamer-penalty-types'), 403, 'yetkisiz liste');
    refused(await other.post('/api/admin/agency/streamer-penalty-types', { name: 'Kaçak', diamonds: 1, active: true }), 403, 'yetkisiz tür');
    const t = ok(await admin.post('/api/admin/agency/streamer-penalty-types', { id: types[0].id, name: types[0].name, diamonds: 5000, active: true, sort: 1 })).type;
    assert.equal(t.diamonds, 5000);
    ok(await admin.post('/api/admin/agency/streamer-penalty-types', { name: 'İzinsiz reklam', diamonds: 0, active: true }));
    refused(await admin.post('/api/admin/agency/streamer-penalty-types', { name: 'izinsiz reklam', diamonds: 0, active: true }), 409, 'aynı ad');
    types = ok(await admin.get('/api/admin/agency/streamer-penalty-types')).types;
  });

  test('bakiye yetmezse: serbest elmas alınır, kilitli elmasa dokunulmaz, kalan borç olur ve harcamayı tutar', async () => {
    await h.credit(star.id, 3000, { currency: 'diamond' });
    await h.credit(star.id, 1000, { currency: 'diamond', ref: `kilit-${rnd(6)}` });
    // 1,000 of her diamonds are a gift's, locked for a day.
    await q("INSERT INTO diamond_locks (user_id, amount, channel, unlock_at, ref) VALUES ($1, 1000, 'store', now() + interval '1 day', $2)", [star.id, `kilit-${rnd(6)}`]);
    refused(await other.post('/api/admin/agency/streamer-penalty', { streamer: star.id, typeId: types[0].id, diamonds: 10, reason: 'Kanıt var', ref: ref() }), 403, 'yetkisiz ceza');
    refused(await admin.post('/api/admin/agency/streamer-penalty', { streamer: star.id, typeId: types[0].id, diamonds: 0, reason: 'Kanıt var', ref: ref() }), 400, 'sıfır');
    const r1 = ref();
    const fine = ok(await admin.post('/api/admin/agency/streamer-penalty', { streamer: star.id, typeId: types[0].id, diamonds: 5000, reason: 'İki ajans kanıt gönderdi', ref: r1 }));
    assert.equal(fine.taken, 3000);
    assert.equal(fine.debt, 2000);
    assert.equal(fine.replay, false);
    assert.deepEqual(await wallet(star.id), { diamonds: '1000', fine_debt: '2000' });
    // The same request again: nothing more.
    const again = ok(await admin.post('/api/admin/agency/streamer-penalty', { streamer: star.id, typeId: types[0].id, diamonds: 5000, reason: 'İki ajans kanıt gönderdi', ref: r1 }));
    assert.equal(again.replay, true);
    assert.deepEqual(await wallet(star.id), { diamonds: '1000', fine_debt: '2000' });

    const e = ok(await star.get('/api/wallet/earnings'));
    assert.equal(e.withdrawable, 0);
    assert.equal(e.debt, 2000);
    // Diamonds that come in pay the debt first: until then they can't leave.
    await h.credit(star.id, 1500, { currency: 'diamond' });
    await until(async () => (await wallet(star.id)).fine_debt === '500');
    const spent = refused(await star.post('/api/wallet/exchange', { usdTry: 50.62, coinValueTl: 220, diamonds: 1000, ref: rnd(6) }), 409, 'borçluyken çevirme');
    assert.equal(spent.code, 'fine_debt');
    assert.match(spent.error, /Ceza borcun var: 500 elmas/);
    assert.deepEqual(await wallet(star.id), { diamonds: '1000', fine_debt: '500' }, 'gelen elmas borcu öder, kilitli olan kalır');

    // The lock opens: the sweep takes what is owed.
    await q("UPDATE diamond_locks SET unlock_at = now() - interval '1 second' WHERE user_id = $1", [star.id]);
    await until(async () => (await wallet(star.id)).fine_debt === '0');
    assert.deepEqual(await wallet(star.id), { diamonds: '500', fine_debt: '0' });
    assert.equal(ok(await star.get('/api/wallet/earnings')).withdrawable, 500);

    const notes = await q("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'performance'", [star.id]);
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /kalan 2\.000 elmas ceza borcun/);
    const rows = await q("SELECT amount, reason FROM ledger WHERE user_id = $1 AND channel = 'ceza' ORDER BY id", [star.id]);
    assert.deepEqual(rows.map((x) => [Number(x.amount), x.reason]), [
      [-3000, `Ceza: ${types[0].name}`],
      [-1500, 'Ceza borcu ödendi'],
      [-500, 'Ceza borcu ödendi'],
    ]);
  });

  test('iptal: ödenen geri yazılır, kalan borç silinir; ikinci iptal bir şey yapmaz', async () => {
    const t = types.find((x) => x.name === 'Diğer');
    const p = ok(await admin.post('/api/admin/agency/streamer-penalty', { streamer: star.id, typeId: t.id, diamonds: 800, reason: 'Yanlış kesilecek', ref: ref() })).penalty;
    assert.equal(p.taken, 500);
    assert.deepEqual(await wallet(star.id), { diamonds: '0', fine_debt: '300' });
    // Diamonds that come in pay it.
    await h.credit(star.id, 100, { currency: 'diamond' });
    await until(async () => (await wallet(star.id)).fine_debt === '200');
    const list = ok(await admin.get(`/api/admin/agency/streamer-penalties?streamer=${star.id}`)).penalties;
    assert.equal(list.length, 2);
    assert.equal(list[0].streamerDebt, 200);
    const c = ok(await admin.post('/api/admin/agency/streamer-penalty/cancel', { id: p.id, reason: 'İtiraz haklı' })).penalty;
    // 200 still owed: dropped; 600 paid (500 at once, 100 that came in): back.
    assert.equal(c.debtDropped, 200);
    assert.equal(c.returned, 600);
    assert.deepEqual(await wallet(star.id), { diamonds: '600', fine_debt: '0' });
    assert.equal(ok(await admin.post('/api/admin/agency/streamer-penalty/cancel', { id: p.id, reason: 'İtiraz haklı' })).replay, true);
    assert.deepEqual(await wallet(star.id), { diamonds: '600', fine_debt: '0' });
    const notes = await q("SELECT title FROM team_notices WHERE target = $1 AND category = 'performance' ORDER BY id", [star.id]);
    assert.deepEqual(notes.map((x) => x.title), ['Hesabına ceza kesildi', 'Hesabına ceza kesildi', 'Cezan iptal edildi']);
  });

  test('aynı istek iki kez aynı anda: tek ceza; kapalı tür seçilemez', async () => {
    const r = ref();
    const both = await Promise.all([1, 2].map(() => admin.post('/api/admin/agency/streamer-penalty', { streamer: other.id, typeId: types[1].id, diamonds: 50, reason: 'Kanıt var', ref: r })));
    both.forEach((x) => ok(x));
    assert.equal((await q('SELECT count(*)::int AS n FROM streamer_penalties WHERE ref = $1', [r]))[0].n, 1);
    assert.deepEqual(await wallet(other.id), { diamonds: '0', fine_debt: '50' });
    // A closed type can't be picked.
    const closed = ok(await admin.post('/api/admin/agency/streamer-penalty-types', { id: types[1].id, name: types[1].name, diamonds: 0, active: false })).type;
    refused(await admin.post('/api/admin/agency/streamer-penalty', { streamer: other.id, typeId: closed.id, diamonds: 5, reason: 'Kanıt var', ref: ref() }), 400, 'kapalı tür');
  });
});
