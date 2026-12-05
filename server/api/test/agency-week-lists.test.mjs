// The week's level in the lists (agency-lib.mjs weekNumbersMany: Ajans merkezi's tree, the finance panel's roster,
// Ajans seviyeleri, a parent's sub-agencies) against a real Postgres: every agency's numbers come from one statement
// (one per agency before), and each list shows what the agency's own page shows (GET /api/agency/overview, one agency
// at a time: weekNumbers), for the cases that decide a level: the threshold, too few active streamers, a reversed
// commission, a new agency, no income, a suspended agency, a closed one.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ref = () => `t${rnd(8)}`;

async function account(name, gender = 'Kadın') {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const codeOf = async (id) => (await q('SELECT code FROM agencies WHERE id = $1', [id]))[0].code;

describe('Ajans listeleri: haftanın seviyesi tek sorguyla', () => {
  let admin;
  const ag = {};

  test('hazırlık: eşik, az aktif yayıncı, ters kayıt, yeni ajans, gelirsiz, askıda, kapalı, alt ajans', async () => {
    admin = await account('Merkez', null);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: {
          min_active: 2,
          active_usd: 1,
          new_weeks: 2,
          new_level: 'orta',
          levels: [
            { key: 'taban', name: 'Taban', rate: 0.3, from: 0, shown: false },
            { key: 'orta', name: 'Orta', rate: 0.4, from: 5000, shown: true },
            { key: 'ust', name: 'Üst', rate: 0.5, from: 10_000, shown: true },
          ],
        },
        reason: 'Test',
      }),
    );
    const income = async (who, diamonds) => ok(await admin.post('/api/admin/agency/income', { streamer: who.id, type: 'gift', diamonds, ref: ref() }), 'gelir');
    for (const k of ['esik', 'azAktif', 'tersKayit', 'yeni', 'gelirsiz', 'askida', 'kapali']) {
      ag[k] = ok(await admin.post('/api/admin/agency/create', { name: `Liste ${k} ${rnd(3)}`, owner: (await account(`Sahip ${k}`, null)).id })).agency;
    }
    ag.alt = ok(await admin.post('/api/admin/agency/create', { name: `Liste alt ${rnd(3)}`, owner: (await account('Sahip alt', null)).id, parentId: ag.esik.id }), 'alt ajans').agency;
    // All but `yeni` past their first weeks (new_weeks 2): their level comes from the week's diamonds.
    await q("UPDATE agencies SET approved_at = now() - interval '30 days' WHERE id <> $1", [ag.yeni.id]);
    const streamers = async (k, n) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const s = await account(`Yayıncı ${k} ${i}`);
        ok(await s.post('/api/agency/join', { code: await codeOf(ag[k].id), method: 'code' }), 'katıl');
        out.push(s);
      }
      return out;
    };
    // Üst: 12,000 from two active streamers.
    for (const s of await streamers('esik', 2)) await income(s, 6000);
    // Üst's diamonds from one active streamer: level 0, the reached level held back.
    for (const s of await streamers('azAktif', 1)) await income(s, 12_000);
    // 12,000 from two, one commission of 3,000 reversed: 9,000, Orta.
    const [t1, t2] = await streamers('tersKayit', 2);
    await income(t1, 6000);
    await income(t2, 3000);
    const back = await income(t2, 3000);
    ok(await admin.post('/api/admin/agency/commissions/reverse', { commissionId: back.commission.id, reason: 'Test ters kaydı' }), 'ters kayıt');
    // A new agency: its fixed level whatever it earns.
    for (const s of await streamers('yeni', 1)) await income(s, 100);
    await streamers('gelirsiz', 1);
    for (const s of await streamers('askida', 2)) await income(s, 6000);
    await q("UPDATE agencies SET status = 'suspended' WHERE id = $1", [ag.askida.id]);
    for (const s of await streamers('kapali', 2)) await income(s, 6000);
    await q("UPDATE agencies SET status = 'closed', closed_at = now() WHERE id = $1", [ag.kapali.id]);
    for (const s of await streamers('alt', 2)) await income(s, 2000);
  });

  test('ağaç, finans listesi, seviyeler ve alt ajanslar ajansın kendi sayfasıyla aynı', async () => {
    const tree = new Map(ok(await admin.get('/api/admin/agency/tree')).nodes.map((n) => [n.id, n]));
    const roster = new Map(ok(await admin.get('/api/admin/agency/finance-roster')).agencies.map((a) => [a.id, a]));
    const levels = ok(await admin.get('/api/admin/agency/levels'));
    assert.equal(levels.preview, true);
    const rows = new Map(levels.rows.map((r) => [r.agencyId, r]));
    const subs = new Map(ok(await admin.get(`/api/agency/subagencies?id=${ag.esik.id}`)).subagencies.map((s) => [s.id, s]));

    const want = {
      esik: { key: 'ust', base: 12_000, active: 2, reason: 'threshold' },
      azAktif: { key: 'taban', base: 12_000, active: 1, reason: 'active' },
      tersKayit: { key: 'orta', base: 9000, active: 2, reason: 'threshold' },
      yeni: { key: 'orta', base: 100, active: 0, reason: 'new' },
      gelirsiz: { key: 'taban', base: 0, active: 0, reason: 'threshold' },
      askida: { key: 'ust', base: 12_000, active: 2, reason: 'threshold' },
      alt: { key: 'taban', base: 4000, active: 2, reason: 'threshold' },
    };
    for (const [k, w] of Object.entries(want)) {
      const id = ag[k].id;
      const own = ok(await admin.get(`/api/agency/overview?id=${id}`), `${k} sayfası`);
      assert.deepEqual({ key: own.level.level.key, base: own.level.base, active: own.level.active, reason: own.level.reason }, w, `${k}: ajansın sayfası`);
      const { rate, parentShare, upcoming } = own.rate;
      assert.deepEqual({ rate: tree.get(id).rate, parentShare: tree.get(id).parentShare, upcoming: tree.get(id).upcoming }, { rate, parentShare, upcoming }, `${k}: ağaç`);
      assert.equal(roster.get(id).rate, rate, `${k}: finans listesi`);
      const r = rows.get(id);
      assert.deepEqual(
        { levelKey: r.levelKey, rate: r.rate, base: r.base, active: r.active, reason: r.reason, isNew: r.isNew, newUntil: r.newUntil },
        { levelKey: own.level.level.key, rate: own.level.level.rate, base: own.level.base, active: own.level.active, reason: own.level.reason, isNew: own.level.isNew, newUntil: own.level.newUntil },
        `${k}: Ajans seviyeleri`,
      );
    }
    assert.equal(subs.get(ag.alt.id).rate, ok(await admin.get(`/api/agency/overview?id=${ag.alt.id}`)).rate.rate, 'alt ajanslar');
    assert.equal(rows.get(ag.yeni.id).isNew, true);
    assert.ok(rows.get(ag.yeni.id).newUntil);
    assert.equal(rows.get(ag.azAktif.id).reached?.name, 'Üst', 'az aktif yayıncıda ulaşılan seviye');
    // A closed agency: in the roster without a rate, in neither the tree nor the levels.
    assert.equal(roster.get(ag.kapali.id).rate, null);
    assert.equal(tree.has(ag.kapali.id), false);
    assert.equal(rows.has(ag.kapali.id), false);
  });
});
