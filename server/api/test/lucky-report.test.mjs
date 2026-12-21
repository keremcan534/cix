// Şanslı hediye raporu (lucky-report.mjs) against a real Postgres: the summary (days, packages, multipliers, players,
// the daily limit), the sends with their filters and one person's days. Sends since 21 Dec 2026 to several people are
// one draw per gift (cix#555): their repeated slices count once; older rows count every draw. No server id in any answer.
// The rows are written straight into lucky_sends (no wallet moves), so the money checks are off.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({}, { moneyCheck: 'lucky_sends rows written straight, without their wallet moves' });
const { call } = h;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let admin;
let plain;
let A;
let B;
let C;
let O;
let today;
const no = async (who) => String((await h.sql.query('SELECT public_no FROM users WHERE id = $1', [who.user.id])).rows[0].public_no);
const get = async (path, s = admin.session) => {
  const [status, body] = await call('GET', path, null, s);
  assert.ok(!UUID.test(JSON.stringify(body)), `${path}: sunucu kimliği görünmemeli`);
  return [status, body];
};

async function setup() {
  admin = await h.account('Yönetici', 'admin');
  plain = await h.account('Sıradan');
  A = await h.account('Ayşe');
  B = await h.account('Berk');
  C = await h.account('Cem');
  O = await h.account('Oda Sahibi');
  for (const x of [A, B, C, O]) x.no = await no(x);
  const room = (await h.sql.query("INSERT INTO rooms (owner, title) VALUES ($1, 'Gece Odası') RETURNING id", [O.user.id])).rows[0].id;
  today = (await h.sql.query("SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date::text AS d")).rows[0].d;
  const ins = (who, ref, gift, count, to, price, draws, at, roomId = null) => {
    const payout = draws.reduce((a, m) => a + m * price, 0);
    return h.sql.query(
      `INSERT INTO lucky_sends (user_id, ref, gift_id, room, count, recipients, unit_price, cost, shared, payout, best_mult, draws, config_version, odds, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, '[]', ${at})`,
      [who.user.id, ref, gift, roomId, count, to.map((x) => x.user.id), price, price * count * to.length, (price / 10) * count * to.length, payout, Math.max(0, ...draws), draws],
    );
  };
  const old = "'2026-12-20 12:00:00+03'";
  const now = "now() - interval '1 second'";
  // Before cix#555: each recipient drew alone (two wins), and a send whose slices happen to match still counts both.
  await ins(A, 'r1', 'lk1', 2, [B, C], 10, [0, 5, 2, 0], old);
  await ins(A, 'r5', 'lk1', 1, [B, C], 10, [0, 0], old);
  // Since: one draw per gift for both, repeated in the row (×50 on the 2nd gift pays 50 × 10 × 2).
  await ins(A, 'r2', 'lk1', 3, [B, C], 10, [0, 50, 0, 0, 50, 0], now, `oda-${room}`);
  await ins(A, 'r3', 'lk2', 1, [B], 100, [0], now);
  // A Test hesabı's send: apart unless asked for.
  await ins(B, 'r4', 'lk1', 1, [C], 10, [2], now);
  await h.setLive({ test_ids: B.no });
}

describe('Şanslı raporu', () => {
  before(setup);
  test('özet: günler, paketler, çarpanlar, oyuncular ve günlük limit', async () => {
    const [st, d] = await get(`/api/admin/lucky/summary?from=2026-12-20&to=${today}`);
    assert.equal(st, 200, JSON.stringify(d));
    assert.equal(d.who, 'real');
    assert.equal(d.testIds, 1);
    assert.deepEqual(d.totals, { sends: 4, players: 1, gifts: 13, played: 220, paid: 1070, net: -850, returnPct: 486.4, shared: 22, best: 50, draws: 10, wins: 3 });
    assert.equal(d.days[0].day, today);
    assert.deepEqual([d.days[0].sends, d.days[0].played, d.days[0].paid], [2, 160, 1000]);
    const dec20 = d.days.find((x) => x.day === '2026-12-20');
    assert.deepEqual([dec20.sends, dec20.played, dec20.paid, dec20.wins, dec20.draws], [2, 60, 70, 2, 6]);
    assert.deepEqual(d.gifts.map((g) => [g.id, g.sends, g.played, g.paid]), [['lk1', 3, 120, 1070], ['lk2', 1, 100, 0]]);
    assert.ok(d.gifts.every((g) => typeof g.name === 'string' && g.name));
    assert.deepEqual(d.mults.map((m) => [m.mult, m.hits]), [[0, 7], [2, 1], [5, 1], [50, 1]]);
    assert.equal(d.mults[0].pct, 70);
    assert.deepEqual(d.topPlayed.map((p) => [p.publicNo, p.name, p.played, p.won, p.net]), [[A.no, 'Ayşe', 220, 1070, 850]]);
    assert.deepEqual(d.topWon.map((p) => p.publicNo), [A.no]);
    assert.deepEqual(d.topLost, []);
    // The limit counts everyone's rewards today, the Test hesapları too (as the send does).
    assert.equal(d.limit.usedToday, 1020);
    assert.equal(d.limit.left, Math.max(0, d.limit.daily - 1020));

    const [, all] = await get(`/api/admin/lucky/summary?from=2026-12-20&to=${today}&who=all`);
    assert.deepEqual([all.totals.sends, all.totals.players, all.totals.paid], [5, 2, 1090]);
    assert.deepEqual(all.mults.find((m) => m.mult === 2).hits, 2);
    const [, test] = await get(`/api/admin/lucky/summary?period=today&who=test`);
    assert.deepEqual([test.totals.sends, test.topPlayed[0].publicNo], [1, B.no]);
    const [, td] = await get('/api/admin/lucky/summary');
    assert.equal(td.period, 'today');
    assert.equal(td.totals.sends, 2);
  });

  test('gönderimler: kişi, paket, çarpan ve oda süzgeci; alıcılar ID ve adla', async () => {
    const q = `from=2026-12-20&to=${today}`;
    const [st, d] = await get(`/api/admin/lucky/sends?${q}`);
    assert.equal(st, 200, JSON.stringify(d));
    assert.equal(d.rows.length, 4);
    assert.equal(d.more, false);
    const big = d.rows.find((r) => r.best === 50);
    assert.deepEqual(big.sender, { publicNo: A.no, name: 'Ayşe' });
    assert.deepEqual(big.to, [{ publicNo: B.no, name: 'Berk' }, { publicNo: C.no, name: 'Cem' }]);
    assert.deepEqual([big.recipients, big.count, big.cost, big.payout, big.wins, big.draws, big.shared], [2, 3, 60, 1000, 1, 3, 6]);
    assert.deepEqual(big.room, { ownerNo: O.no, title: 'Gece Odası' });
    assert.equal(d.rows.find((r) => r.giftId === 'lk2').room, null);
    const ids = async (extra) => (await get(`/api/admin/lucky/sends?${q}&${extra}`))[1].rows.map((r) => `${r.giftId}/${r.cost}`).sort();
    assert.deepEqual(await ids('minMult=50'), ['lk1/60']);
    assert.deepEqual(await ids(`room=${O.no}`), ['lk1/60']);
    assert.deepEqual(await ids('gift=lk2'), ['lk2/100']);
    assert.deepEqual(await ids(`user=${A.no}`), ['lk1/20', 'lk1/40', 'lk1/60', 'lk2/100']);
    assert.deepEqual(await ids(`user=${B.no}&who=all`), ['lk1/10']);
    assert.deepEqual(await ids(`user=${B.no}`), [], 'test hesabı ayrı');
  });

  test('kişi: günlük oynanan, kazanılan, net, en iyi çarpan, kazanç sayısı ve alıcı sayısına göre', async () => {
    const [st, d] = await get(`/api/admin/lucky/person?user=${A.no}&from=2026-12-20&to=${today}`);
    assert.equal(st, 200, JSON.stringify(d));
    assert.deepEqual(d.person, { publicNo: A.no, name: 'Ayşe' });
    assert.deepEqual([d.totals.played, d.totals.won, d.totals.net, d.totals.best, d.totals.wins], [220, 1070, 850, 50, 3]);
    assert.deepEqual(d.totals.byTo, { 1: 1, 2: 3 });
    const t = d.days.find((x) => x.day === today);
    assert.deepEqual([t.sends, t.played, t.won, t.net, t.best, t.wins, t.byTo], [2, 160, 1000, 840, 50, 1, { 1: 1, 2: 1 }]);
    const o = d.days.find((x) => x.day === '2026-12-20');
    assert.deepEqual([o.played, o.won, o.net, o.best, o.wins, o.byTo], [60, 70, 10, 5, 2, { 2: 2 }]);
    assert.deepEqual(d.gifts.map((g) => g.id), ['lk1', 'lk2']);
    // A day without a send is still a line.
    if (today !== '2026-12-21') assert.ok(d.days.some((x) => x.day === '2026-12-21' && x.sends === 0));
  });

  test('yalnız yöneticiler; yanlış dönem, tarih ve ID reddedilir', async () => {
    for (const path of ['/api/admin/lucky/summary', '/api/admin/lucky/sends', `/api/admin/lucky/person?user=${A.no}`]) {
      assert.equal((await call('GET', path, null, plain.session))[0], 403, path);
      assert.equal((await call('GET', path, null, null))[0], 401, path);
    }
    const no400 = async (path, re) => {
      const [st, j] = await get(path);
      assert.equal(st, 400, path);
      assert.match(j.error, re);
    };
    await no400('/api/admin/lucky/summary?period=week', /Dönem/);
    await no400('/api/admin/lucky/summary?from=2026-01-01&to=2026-12-01', /En çok 93 gün/);
    await no400('/api/admin/lucky/summary?from=2026-12-10&to=2026-12-01', /Bitiş/);
    await no400('/api/admin/lucky/summary?from=12.12.2026&to=2026-12-20', /YYYY-AA-GG/);
    await no400('/api/admin/lucky/sends?user=abc', /uygulama ID/);
    await no400('/api/admin/lucky/sends?minMult=0', /çarpan/);
    await no400('/api/admin/lucky/person', /uygulama ID/);
    assert.equal((await get('/api/admin/lucky/person?user=999999999'))[0], 404);
  });
});
