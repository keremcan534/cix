// Ana panel › Didit maliyeti (didit-cost.mjs): the sessions opened with Didit at the list prices, to date, this month
// against the budget, by month and by account (app ID, never the server's id); another provider's rows never count.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';
import { PANEL_ROUTES } from '../panel.mjs';
import { DIDIT_TOP, balanceOf, costUsd } from '../didit-cost.mjs';

const h = startApi({}, { moneyCheck: false });
const { call } = h;
const sql = (q, p) => h.sql.query(q, p);

/** One check as verify.mjs leaves it; `at` an SQL time. */
const check = (user, kind, x = {}) =>
  sql(`INSERT INTO identity_checks (user_id, kind, status, provider, consent_version, gender_estimate, created_at) VALUES ($1, $2, $3, $4, 'v1', $5, ${x.at ?? 'now()'})`, [
    user,
    kind,
    x.status ?? 'approved',
    x.provider ?? 'didit',
    x.gender ?? null,
  ]);

describe('Didit maliyeti', () => {
  test('toplam, kişi başı, bu ay ve bütçe, aylar, en çok deneyenler; başka sağlayıcı sayılmaz', async () => {
    assert.ok(PANEL_ROUTES.has('GET /api/admin/economy/didit'));
    const admin = await h.signUp('Yönetici');
    await sql("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    const a = (await h.signUp('Ayşe')).user.id;
    const b = (await h.signUp('Berk')).user.id;

    // Ayşe: three face checks (one with the gender read, one declined) and an ID check this month.
    await check(a, 'face', { gender: 'female' });
    await check(a, 'face', { status: 'declined' });
    await check(a, 'face', { status: 'expired' });
    await check(a, 'id');
    // Berk: one face check this month, one ID check in an earlier month.
    await check(b, 'face');
    await check(b, 'id', { at: "'2000-01-15T12:00:00Z'" });
    // Another provider: not Didit's bill.
    await check(b, 'face', { provider: 'other' });

    const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
    const [set, why] = await call('POST', '/api/admin/live-settings', { changes: { verify_monthly_usd: 2 }, reason: 'Test', baseV: view.v, confirm: true }, admin.session);
    assert.equal(set, 200, JSON.stringify(why));

    const [st, d] = await call('GET', '/api/admin/economy/didit', null, admin.session);
    assert.equal(st, 200, JSON.stringify(d));
    assert.deepEqual(d.price, { id: 0.33, face: 0.15, gender: 0.1 });
    // To date: 4 face (0,60) + 2 ID (0,66) + 1 gender (0,10) = 1,36 USD for 2 people: 0,68 each.
    assert.deepEqual([d.total.checks, d.total.face, d.total.id, d.total.gender, d.total.people, d.total.usd, d.total.perPersonUsd], [6, 4, 2, 1, 2, 1.36, 0.68]);
    // This month: all but Berk's old ID check: 1,03 USD of the 2 USD budget.
    assert.deepEqual([d.month.checks, d.month.usd, d.month.budgetUsd, d.month.leftUsd, d.month.share, d.month.people], [5, 1.03, 2, 0.97, 51.5, 2]);
    assert.deepEqual(d.statuses, { approved: 4, declined: 1, expired: 1 });
    assert.equal(d.months.length, 2);
    assert.deepEqual(d.months.at(-1), { month: '2000-01', checks: 1, face: 0, id: 1, gender: 0, people: 1, usd: 0.33, perPersonUsd: 0.33 });
    assert.equal(d.months[0].usd, 1.03);
    // The most checks first, by app ID; no server id anywhere.
    const no = async (u) => String((await sql('SELECT public_no FROM users WHERE id = $1', [u])).rows[0].public_no);
    assert.deepEqual(
      d.top.map((x) => [x.publicNo, x.name, x.checks, x.face, x.id, x.gender, x.approved, x.usd]),
      [
        [await no(a), 'Ayşe', 4, 3, 1, 1, 2, 0.88],
        [await no(b), 'Berk', 2, 1, 1, 0, 2, 0.48],
      ],
    );
    assert.ok(!JSON.stringify(d).includes(a) && !JSON.stringify(d).includes(b), 'no server ids');
    assert.ok(DIDIT_TOP >= 10);

    const [no403] = await call('GET', '/api/admin/economy/didit', null, (await h.signUp('Biri')).session);
    assert.equal(no403, 403);
  });

  test('liste fiyatı: yüz, kimlik, cinsiyet okuması', () => {
    assert.equal(costUsd({ face: 10, id: 1, gender: 3 }), 2.13);
    assert.equal(costUsd({}), 0);
  });
});

test('Didit bakiyesi: cevap paneldeki biçime döner, bozuk cevap yok sayılır', () => {
  assert.deepEqual(balanceOf({ balance: '69.7500', auto_refill_enabled: true, auto_refill_amount: '50.00', auto_refill_threshold: '20.00' }, 't'), {
    usd: 69.75,
    autoRefill: true,
    refillUsd: 50,
    thresholdUsd: 20,
    at: 't',
  });
  assert.equal(balanceOf({ balance: 'yok' }), null);
  assert.equal(balanceOf(null), null);
  assert.equal(balanceOf({ balance: '5', auto_refill_enabled: false }).autoRefill, false);
});
