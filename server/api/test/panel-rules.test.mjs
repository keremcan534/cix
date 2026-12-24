// Rules the owners change by hand in Canlı ayarlar (live-registry.mjs), against a real Postgres: Bağlar's limits and
// days and Koruma's numbers. Each change acts on the next request; what was already sent or
// set keeps its own; the catalog tells the phones.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { GIFTS } from '../catalog.mjs';
import { GUARD_CARD } from '../guard-rules.mjs';
import { rnd, startApi } from './harness.mjs';

const h = startApi({ GUARD_SWEEP_MS: '200' });
const { call } = h;
const ok = async (p, what = 'istek') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j?.error ?? ''}`);
  return j;
};
const refused = async (p, code, re) => {
  const [st, j] = await p;
  assert.equal(st, code, JSON.stringify(j).slice(0, 200));
  if (re) assert.match(j.error, re);
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;

let admin;
async function setLive(changes) {
  admin ??= await h.account('Kural Yöneticisi', 'admin');
  const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
  return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Kural testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
}
const person = async (name, coins = 0) => {
  const u = await h.signUp(name);
  if (coins) await h.credit(u.user.id, coins);
  return u;
};
const catalog = () => ok(call('GET', '/api/catalog?gifts=2&family=1'), 'katalog');

describe('Canlı ayarlar › Bağlar', () => {
  after(() => setLive({ bond_max_kanka: null, bond_answer_days: null, bond_cooldown_days: null, bond_pending_max: null, bond_talk_daily: null }));

  test('tür sınırı, cevap süresi, bekleme ve bekleyen istek sınırı panelden; katalog söyler', async () => {
    const a = await person('Bağcı', 10_000);
    const [b, c, d] = await Promise.all(['Bir', 'İki', 'Üç'].map((n) => person(`Kanka ${n}`)));
    const ask = (to, kind = 'kanka') => call('POST', '/api/bonds/request', { to: to.user.id, kind, ref: rnd(8) }, a.session);
    await setLive({ bond_max_kanka: 1, bond_answer_days: 5, bond_cooldown_days: 0, bond_pending_max: 2 });
    const cat = await catalog();
    assert.deepEqual([cat.bonds.max.kanka, cat.bonds.max.kardes, cat.bonds.answerDays, cat.bonds.cooldownDays], [1, 1000, 5, 0]);
    // Güncelleme 7's numbers ride along (an older app reads only the four above).
    assert.deepEqual([cat.bonds.levels.length, cat.bonds.levels[9], cat.bonds.dropPct, cat.bonds.dropFlat, cat.bonds.idleEndDays, cat.bonds.idleWarnDays], [20, 2000, 10, 10, 30, 3]);
    assert.equal((await ok(call('GET', '/api/bonds/info'))).kinds.find((k) => k.id === 'kanka').max, 1);
    // One Kanka at a time (the pending one counts for the asker).
    const first = await ok(ask(b), 'ilk kanka');
    await refused(ask(c), 409, /En fazla 1 Kanka|Zaten bir Kanka/);
    // Five days to answer, fixed when sent.
    const [{ days }] = await q("SELECT round(extract(epoch FROM expires_at - created_at) / 86400) AS days FROM bonds WHERE id = $1", [first.bond.id]);
    assert.equal(Number(days), 5);
    // Two pending at most.
    await ok(ask(c, 'kardes'), 'kardeş');
    await refused(ask(d, 'abla'), 409, /en fazla 2 bekleyen/);
    // No waiting after an end: the same two bond again at once.
    await ok(call('POST', '/api/bonds/respond', { id: first.bond.id, accept: true }, b.session), 'kabul');
    await ok(call('POST', '/api/bonds/end', { id: first.bond.id }, a.session), 'bitir');
    await setLive({ bond_pending_max: null });
    await ok(ask(b), 'hemen yeniden');
  });

  test('sohbet puanı 0: mesaj bağ puanı getirmez', async () => {
    await setLive({ bond_talk_daily: 0 });
    assert.equal((await catalog()).bonds.talkDaily, 0);
  });
});

describe('Canlı ayarlar › Koruma', () => {
  after(() => setLive({ guard_coins_per_point: null, guard_day_min_points: null, guard_drop_points: null, guard_threshold_max: null, guard_threshold_days: null }));

  test('jeton/puan, günlük en az puan, gece düşüşü, eşik sınırı ve aralığı panelden; katalog söyler', async () => {
    await setLive({ guard_coins_per_point: 100, guard_day_min_points: 3, guard_drop_points: 5, guard_threshold_max: 1_000, guard_threshold_days: 2 });
    assert.deepEqual((await catalog()).guard, { coinsPerPoint: 100, dayMinPoints: 3, dropPoints: 5, listMax: 50, thresholdMax: 1_000, thresholdEveryDays: 2 });
    const g = await person('Koruyan', 50_000);
    const [big, small] = await Promise.all([person('Büyük Korunan'), person('Küçük Korunan')]);
    for (const w of [big, small]) await ok(call('POST', '/api/gifts/send', { to: w.user.id, giftId: GUARD_CARD, count: 1, ref: rnd(8), price: GIFTS.get(GUARD_CARD).price, place: 'profile' }, g.session), 'kart');
    // Both pairs in one statement: the sweep (every 200 ms here) finds both ready or neither.
    const setPairs = (points) =>
      q(
        `UPDATE guards g SET points = x.points, decayed_on = NULL, gift_day = (now() AT TIME ZONE 'Europe/Istanbul')::date - 3, first_day = (now() AT TIME ZONE 'Europe/Istanbul')::date - 10
           FROM unnest($2::uuid[], $3::bigint[]) AS x(ward, points)
          WHERE g.guardian = $1 AND g.ward = x.ward AND g.ended_at IS NULL`,
        [g.user.id, points.map(([w]) => w.user.id), points.map(([, n]) => n)],
      );
    await setPairs([[big, 20], [small, 4]]);
    let rows = [];
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      rows = await q('SELECT points, ended_at FROM guards WHERE guardian = $1 ORDER BY points DESC', [g.user.id]);
      if (Number(rows[0].points) !== 20) break;
    }
    assert.deepEqual(rows.map((r) => [Number(r.points), r.ended_at !== null]), [[15, false], [0, true]], '5 puan düşer; 0 olan biter');
    // The rate reaches the trigger with the sweep: 100 coins a point now.
    const w2 = await person('Oranlı Korunan');
    await ok(call('POST', '/api/gifts/send', { to: w2.user.id, giftId: GUARD_CARD, count: 1, ref: rnd(8), price: GIFTS.get(GUARD_CARD).price, place: 'profile' }, g.session), 'kart');
    const p = await q('SELECT points FROM guards WHERE guardian = $1 AND ward = $2 AND ended_at IS NULL', [g.user.id, w2.user.id]);
    assert.equal(Number(p[0].points), Math.round(GIFTS.get(GUARD_CARD).price / 100));
    // The threshold: at most 1.000, whatever the Yankı; then two days until the next change.
    const w = await person('Eşikli');
    const set = (threshold) => call('POST', '/api/guard/settings', { threshold }, w.session);
    const s = await ok(set(1_000), 'eşik');
    assert.equal(s.settings.thresholdMax, 1_000);
    await refused(set(2_000), 400, /0–1\.000/);
    const next = Date.parse(s.settings.thresholdNextAt);
    assert.ok(Math.abs(next - Date.now() - 2 * 86_400_000) < 120_000, 'iki gün sonra');
    await refused(set(500), 429, /2 günde bir/);
  });
});

describe('Canlı ayarlar › Profil rozetleri', () => {
  after(() => setLive({ medal_generous_people: null, title_room_level: null }));

  test('Cömert Kalp ve Oda Efsanesi eşikleri panelden', async () => {
    const star = await person('Rozetli', 5_000);
    const [x, y] = await Promise.all([person('Alan Bir'), person('Alan İki')]);
    for (const to of [x, y]) await ok(call('POST', '/api/gifts/send', { to: to.user.id, giftId: 'g5', count: 1, ref: rnd(8), price: GIFTS.get('g5').price, place: 'profile' }, star.session), 'hediye');
    await q('UPDATE users SET room_xp = 10000 WHERE id = $1', [star.user.id]); // Lv.3 room
    const showcase = async () => ok(call('GET', `/api/user/showcase?id=${star.user.id}`, null, x.session), 'vitrin');
    let v = await showcase();
    assert.equal(v.medals.includes('md4'), false);
    assert.equal(v.titles.includes('t2'), false);
    await setLive({ medal_generous_people: 2, title_room_level: 3 });
    v = await showcase();
    assert.equal(v.medals.includes('md4'), true, 'iki kişiye hediye yeter');
    assert.equal(v.titles.includes('t2'), true, 'Lv.3 oda yeter');
  });
});
