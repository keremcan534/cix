// Ajans cezaları (agency-admin.mjs penalty, penalty/cancel, penalty-types, penalties) against a real Postgres: the
// centre fines an agency in diamonds; the fine counts at once, its balance can go below zero and it can't withdraw
// until its earnings cover it (agency.mjs payouts/request). A cancelled fine is written back. Types are staff's to edit.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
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
const closePeriods = async () => {
  for (const { period } of await q('SELECT DISTINCT period FROM agency_ledger')) await q('INSERT INTO agency_periods (period) VALUES ($1) ON CONFLICT DO NOTHING', [period]);
};

async function account(name, gender = null) {
  const s = await signUp(name);
  if (gender) await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  return { id: s.user.id, session: s.session, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}

describe('Ajans cezaları', () => {
  let admin, owner, stranger, star, A, types;

  test('kurulum: %30 ajans, 10.000 elmaslık gelir, dönem kapanır', async () => {
    [admin, owner, stranger] = await Promise.all(['Merkez', 'Sahip', 'Yabancı'].map((n) => account(n)));
    star = await account('Yayıncı', 'Kadın');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    ok(
      await admin.post('/api/admin/agency/settings', {
        key: 'weekly_levels',
        value: { min_active: 1, active_usd: 1, new_weeks: 0, new_level: 'gonul', levels: [{ key: 'gonul', name: 'Gönül', rate: 0.3, from: 0, shown: false }] },
        reason: 'Test',
      }),
    );
    ok(await admin.post('/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 1000 }, reason: 'Test' }));
    A = ok(await admin.post('/api/admin/agency/create', { name: `Cezalı ${rnd(3)}`, owner: owner.id })).agency;
    const code = (await q('SELECT code FROM agencies WHERE id = $1', [A.id]))[0].code;
    ok(await star.post('/api/agency/join', { code, method: 'code' }));
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 10_000, ref: ref() }), 'gelir');
    await closePeriods();
    assert.equal(ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).balances.available, 3000);
  });

  test('ceza türleri: hazır liste, ekleme, aynı ad, düzenleme; yalnız yetkili', async () => {
    types = ok(await admin.get('/api/admin/agency/penalty-types')).types;
    assert.equal(types[0].name, 'Yayıncı ayartma / başka ajanstan çekme');
    assert.ok(types.every((t) => t.diamonds === 0 && t.active));
    refused(await stranger.get('/api/admin/agency/penalty-types'), 403, 'yabancı');
    refused(await stranger.post('/api/admin/agency/penalty-types', { name: 'Yeni', diamonds: 0, points: 0, active: true }), 403, 'yabancı ekleyemez');
    const t = ok(await admin.post('/api/admin/agency/penalty-types', { name: 'Ajans içi taciz', diamonds: 2000, points: 10, active: true, sort: 7 })).type;
    assert.deepEqual([t.name, t.diamonds, t.points], ['Ajans içi taciz', 2000, 10]);
    refused(await admin.post('/api/admin/agency/penalty-types', { name: 'ajans içi TACİZ', diamonds: 0, points: 0, active: true }), 409, 'aynı ad');
    refused(await admin.post('/api/admin/agency/penalty-types', { name: 'Eksi', diamonds: -5, points: 0, active: true }), 400, 'eksi tutar');
    const first = types[0];
    const up = ok(await admin.post('/api/admin/agency/penalty-types', { id: first.id, name: first.name, diamonds: 5000, points: 20, active: true, sort: 1 })).type;
    assert.equal(up.diamonds, 5000);
    types = ok(await admin.get('/api/admin/agency/penalty-types')).types;
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_audit WHERE action = 'agency.penalty_type'"))[0].n, 2);
  });

  test('ceza kesilir: bakiye eksiye düşer, ödeme istenemez; kazanç kapatınca çekilir', async () => {
    const lure = types.find((t) => t.name.startsWith('Yayıncı ayartma'));
    const body = { agencyId: A.id, typeId: lure.id, diamonds: 5000, reason: 'İki ajans ekran görüntüsü gönderdi', ref: ref() };
    refused(await stranger.post('/api/admin/agency/penalty', body), 403, 'yabancı');
    refused(await admin.post('/api/admin/agency/penalty', { ...body, diamonds: 0, ref: ref() }), 400, 'sıfır');
    refused(await admin.post('/api/admin/agency/penalty', { ...body, diamonds: 12.5, ref: ref() }), 400, 'kesirli');
    refused(await admin.post('/api/admin/agency/penalty', { ...body, typeId: 999999, ref: ref() }), 400, 'tür yok');
    refused(await admin.post('/api/admin/agency/penalty', { ...body, reason: '', ref: ref() }), 400, 'gerekçesiz');

    const r = ok(await admin.post('/api/admin/agency/penalty', body));
    assert.equal(r.replay, false);
    assert.deepEqual([r.penalty.diamonds, r.penalty.typeName, r.penalty.points, r.balance], [5000, lure.name, 20, -2000]);
    // Sent again: the same fine, nothing more.
    const again = ok(await admin.post('/api/admin/agency/penalty', body));
    assert.equal(again.replay, true);
    assert.equal(again.penalty.id, r.penalty.id);
    const rows = await q('SELECT kind, amount, penalty_id FROM agency_ledger WHERE agency_id = $1 AND penalty_id IS NOT NULL', [A.id]);
    assert.deepEqual(rows.map((l) => [l.kind, Number(l.amount), Number(l.penalty_id)]), [['adjustment', -5000, r.penalty.id]]);
    // Its points went to the reliability score; the agency was told.
    const [v] = await q('SELECT v.points FROM agency_violations v JOIN agency_penalties p ON p.violation_id = v.id WHERE p.id = $1', [r.penalty.id]);
    assert.equal(v.points, 20);
    assert.equal((await q("SELECT count(*)::int AS n FROM agency_notices WHERE agency_id = $1 AND title = 'Ajansına ceza kesildi'", [A.id]))[0].n, 1);

    // The owner sees the minus balance and can't withdraw.
    const bal = ok(await owner.get(`/api/agency/payouts?id=${A.id}`)).balances;
    assert.deepEqual([bal.available, bal.penalties], [-2000, -5000]);
    const debt = refused(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', ref: ref() }), 409, 'ceza borcu');
    assert.match(debt.error, /ceza borcu var: 2\.000 elmas/);

    // More earnings (3.000) cover it: 1.000 left, which is the minimum.
    ok(await admin.post('/api/admin/agency/income', { streamer: star.id, type: 'gift', diamonds: 10_000, ref: ref() }), 'gelir 2');
    await closePeriods();
    const p = ok(await owner.post('/api/agency/payouts/request', { id: A.id, currency: 'USD', ref: ref() }));
    assert.equal(p.payout.amount, 1000);
    assert.equal((await q('SELECT count(*)::int AS n FROM agency_ledger WHERE agency_id = $1 AND penalty_id IS NOT NULL AND payout_id IS NULL', [A.id]))[0].n, 0);
  });

  test('ceza iptal: tutar geri yazılır, puan sayılmaz, bir kez olur; liste', async () => {
    const other = types.find((t) => t.name === 'Diğer');
    const r = ok(await admin.post('/api/admin/agency/penalty', { agencyId: A.id, typeId: other.id, diamonds: 700, reason: 'Yanlış kesildi sonra anlaşıldı', ref: ref() }));
    assert.equal(r.openPayout, true, 'açık ödeme talebi varken uyarı');
    assert.equal(r.penalty.points, 0);
    refused(await stranger.post('/api/admin/agency/penalty/cancel', { id: r.penalty.id, reason: 'İtiraz haklı' }), 403, 'yabancı');
    refused(await admin.post('/api/admin/agency/penalty/cancel', { id: r.penalty.id, reason: '' }), 400, 'gerekçesiz');
    refused(await admin.post('/api/admin/agency/penalty/cancel', { id: 999999, reason: 'İtiraz haklı' }), 404, 'yok');
    const c = ok(await admin.post('/api/admin/agency/penalty/cancel', { id: r.penalty.id, reason: 'İtiraz haklı bulundu' }));
    assert.ok(c.penalty.cancelledAt);
    assert.equal(ok(await admin.post('/api/admin/agency/penalty/cancel', { id: r.penalty.id, reason: 'İtiraz haklı bulundu' })).replay, true);
    const sum = await q('SELECT sum(amount) AS s, count(*)::int AS n FROM agency_ledger WHERE penalty_id = $1', [r.penalty.id]);
    assert.deepEqual([Number(sum[0].s), sum[0].n], [0, 2]);

    // A cancelled fine's points no longer count: the 20-point one counts, a cancelled 10-point one doesn't.
    const harass = types.find((t) => t.name === 'Ajans içi taciz');
    const h2 = ok(await admin.post('/api/admin/agency/penalty', { agencyId: A.id, typeId: harass.id, diamonds: 2000, reason: 'Kanıtlandı, ekran kaydı var', ref: ref() }));
    ok(await admin.post('/api/admin/agency/penalty/cancel', { id: h2.penalty.id, reason: 'İtiraz kabul edildi' }));
    // The reliability score's sum (agency-perf.mjs).
    const [pts] = await q(
      `SELECT coalesce(sum(v.points), 0)::int AS p FROM agency_violations v WHERE v.agency_id = $1
          AND NOT EXISTS (SELECT 1 FROM agency_penalties p WHERE p.violation_id = v.id AND p.cancelled_at IS NOT NULL)`,
      [A.id],
    );
    assert.equal(pts.p, 20);

    // An inactive type can't be used.
    ok(await admin.post('/api/admin/agency/penalty-types', { id: other.id, name: other.name, diamonds: 0, points: 0, active: false, sort: 6 }));
    refused(await admin.post('/api/admin/agency/penalty', { agencyId: A.id, typeId: other.id, diamonds: 10, reason: 'Kapalı tür', ref: ref() }), 400, 'kapalı tür');

    const list = ok(await admin.get(`/api/admin/agency/penalties?agency=${A.id}`)).penalties;
    assert.equal(list.length, 3);
    assert.equal(list.filter((p) => p.cancelledAt).length, 2);
    assert.equal(list.at(-1).agencyName, A.name);
    assert.ok(list.every((p) => p.by === 'Merkez'));
  });
});
