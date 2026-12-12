// Two rules for the agency centre's money people (agency-admin.mjs) against a real Postgres, from the finance panel
// (X-Panel-Key, X-Panel-User perms and appUsers) and from the app:
//   - the BD earns platform money on an agency's commission: nobody names their own account (or one of the panel
//     user's own app accounts) as BD, nor a BD for an agency of their own; the BD is a live account;
//   - the payouts' two-person rule (payout_policy.two_person) is switched off only by the panel's Süper yönetici
//     (app.agency_roles) or an app admin; switching it off raises an alert; a payout approved while it was on is
//     never paid by the person who approved it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const KEY = 'k'.repeat(64);
const h = startApi({ PANEL_API_KEY: KEY, ALLOW_TEST_TOPUP: '0', AGENCY_JOBS: '0' });
const { call } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = ([st, j], msg = '') => {
  assert.equal(st, 200, `${msg} ${j?.error ?? ''}`);
  return j;
};
const refused = ([st, j], code, msg = '') => {
  assert.equal(st, code, `${msg}: beklenen ${code}, gelen ${st} ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const OPS = { id: 41, email: 'ops@panel.test', name: 'Operasyon', role: 'ops_manager', perms: ['app.agencies', 'app.agency_staff'] };
const FIN = { id: 42, email: 'fin@panel.test', name: 'Finans', role: 'finance_manager', perms: ['app.agencies', 'app.agency_ledger', 'app.payouts'] };
const SUPER = { id: 43, email: 'super@panel.test', name: 'Süper', role: 'super_admin', perms: ['app.agencies', 'app.agency_ledger', 'app.payouts', 'app.agency_roles'] };
const user = (who) => Buffer.from(JSON.stringify(who)).toString('base64url');
async function panel(method, path, body, who) {
  const r = await fetch(h.base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-panel-key': KEY, 'x-panel-user': user(who) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return [r.status, await r.json()];
}
const bdOf = async (agencyId) => (await q('SELECT bd_id FROM bd_assignments WHERE agency_id = $1 AND ended_at IS NULL', [agencyId]))[0]?.bd_id ?? null;

describe('Ajans merkezi: BD ataması ve iki kişili ödeme onayı', () => {
  let admin, admin2, owner, mine, other, gone, A;

  test('hazırlık', async () => {
    [admin, admin2] = [await h.account('Yönetici', 'admin'), await h.account('Yönetici İki', 'admin')];
    [owner, mine, other, gone] = await Promise.all(['Sahip', 'Panelcinin hesabı', 'Başka BD', 'Silinen'].map((n) => h.account(n)));
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [gone.user.id]);
    A = ok(await call('POST', '/api/admin/agency/create', { name: `Ajans ${rnd(4)}`, owner: owner.user.id }, admin.session), 'ajans').agency;
  });

  test('BD: kendi hesabını, kendi ajansına ya da silinmiş hesabı atayamaz', async () => {
    const me = { ...OPS, appUsers: [mine.user.id] };
    const own = refused(await panel('POST', '/api/admin/agency/bd', { agencyId: A.id, bd: mine.user.id }, me), 409, 'kendi hesabı');
    assert.equal(own.code, 'own_account');
    refused(await call('POST', '/api/admin/agency/bd', { agencyId: A.id, bd: admin.user.id }, admin.session), 409, 'uygulamada kendini');
    const ownAgency = refused(await panel('POST', '/api/admin/agency/bd', { agencyId: A.id, bd: other.user.id }, { ...OPS, appUsers: [owner.user.id] }), 409, 'kendi ajansı');
    assert.equal(ownAgency.code, 'own_agency');
    refused(await panel('POST', '/api/admin/agency/bd', { agencyId: A.id, bd: gone.user.id }, OPS), 404, 'silinmiş hesap');
    assert.equal(await bdOf(A.id), null, 'hiçbiri atanmadı');
  });

  test('BD: başka bir yetkili atar; kayıtta panel kullanıcısı', async () => {
    const r = ok(await panel('POST', '/api/admin/agency/bd', { agencyId: A.id, bd: mine.user.id }, OPS), 'başkası atar');
    assert.equal(r.bd, mine.user.id);
    assert.equal(await bdOf(A.id), mine.user.id);
    const [au] = await q("SELECT after FROM agency_audit WHERE action = 'bd.assign' AND target_id = $1 ORDER BY id DESC LIMIT 1", [A.id]);
    assert.equal(au.after.panelUser.email, OPS.email);
    // Taking the BD off needs no checks.
    ok(await panel('POST', '/api/admin/agency/bd', { agencyId: A.id, bd: null }, { ...OPS, appUsers: [owner.user.id] }), 'kaldırma');
    assert.equal(await bdOf(A.id), null);
  });

  test('iki kişili onayı Finans kapatamaz; Süper yönetici kapatır ve uyarı çıkar', async () => {
    const off = { key: 'payout_policy', value: { two_person: false }, reason: 'Deneme' };
    const r = refused(await panel('POST', '/api/admin/agency/settings', off, FIN), 403, 'finans');
    assert.equal(r.code, 'super_admin_only');
    refused(await panel('POST', '/api/admin/agency/settings', off, { ...FIN, perms: undefined }), 403, 'yetkisi gelmeyen panel kullanıcısı');
    assert.equal(ok(await call('GET', '/api/admin/agency/settings', null, admin.session)).values.payout_policy.two_person, true, 'değişmedi');
    // Other parts of the policy stay Finans's.
    ok(await panel('POST', '/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 2000 }, reason: 'Alt limit' }, FIN));
    ok(await panel('POST', '/api/admin/agency/settings', off, SUPER), 'süper yönetici');
    const s = ok(await call('GET', '/api/admin/agency/settings', null, admin.session)).values.payout_policy;
    assert.deepEqual([s.two_person, s.min_diamonds], [false, 2000]);
    const [au] = await q("SELECT after FROM agency_audit WHERE action = 'settings.set' AND target_id = 'payout_policy' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([au.after.twoPersonOff, au.after.panelUser.email], [true, SUPER.email]);
    const alerts = ok(await call('GET', '/api/admin/alerts', null, admin.session));
    assert.ok(JSON.stringify(alerts).includes('payout_two_person_off'), 'uyarı');
    // Switching it on again is anyone's with the permission; an app admin may switch it off.
    ok(await panel('POST', '/api/admin/agency/settings', { ...off, value: { two_person: true } }, FIN));
    ok(await call('POST', '/api/admin/agency/settings', off, admin.session), 'uygulama yöneticisi');
    ok(await panel('POST', '/api/admin/agency/settings', { ...off, value: { two_person: true } }, FIN));
  });

  test('açıkken onaylanan ödemeyi, kural sonradan kapansa da onaylayan ödeyemez', async () => {
    // The payout and the earnings it claims in one statement, as the app writes them: the money check running in the
    // background (started by the alerts read above) must never see one without the other, or it stops every payout.
    const [p] = await q(
      `WITH p AS (INSERT INTO agency_payouts (agency_id, ref, amount, usd, currency, requested_by) VALUES ($1, $2, 5000, 5, 'USD', $3) RETURNING id),
            l AS (INSERT INTO agency_ledger (agency_id, kind, amount, ref, period, payout_id) SELECT $1, 'direct', 5000, $4, '2026-11', id FROM p)
       SELECT id FROM p`,
      [A.id, `r${rnd(6)}`, owner.user.id, `t${rnd(8)}`],
    );
    ok(await call('POST', '/api/admin/agency/payouts/decide', { payoutId: Number(p.id), action: 'approve' }, admin.session), 'onay');
    ok(await panel('POST', '/api/admin/agency/settings', { key: 'payout_policy', value: { two_person: false }, reason: 'Kapat' }, SUPER));
    refused(await call('POST', '/api/admin/agency/payouts/decide', { payoutId: Number(p.id), action: 'pay', paymentRef: 'BANKA-T1' }, admin.session), 403, 'onaylayan');
    ok(await call('POST', '/api/admin/agency/payouts/decide', { payoutId: Number(p.id), action: 'pay', paymentRef: 'BANKA-T1' }, admin2.session), 'başkası öder');
  });

  test('uyarı kapatıldığı andan 24 saat: kapalıyken yapılan başka bir ayar değişikliği yeniden uyarmaz', async () => {
    const alerted = async () => JSON.stringify(ok(await call('GET', '/api/admin/alerts', null, admin.session))).includes('payout_two_person_off');
    assert.equal(await alerted(), true, 'az önce kapatıldı');
    // Two days pass (the policy's rows moved back; the settings' guard is off on this one connection).
    const c = await h.sql.connect();
    try {
      await c.query('SET session_replication_role = replica');
      await c.query("UPDATE agency_settings SET created_at = created_at - interval '2 days' WHERE key = 'payout_policy'");
    } finally {
      await c.query('RESET session_replication_role');
      c.release();
    }
    assert.equal(await alerted(), false, '24 saat geçti');
    // The minimum changes while the rule stays off: no new alert.
    ok(await panel('POST', '/api/admin/agency/settings', { key: 'payout_policy', value: { min_diamonds: 3000 }, reason: 'Alt limit' }, FIN));
    assert.equal(ok(await call('GET', '/api/admin/agency/settings', null, admin.session)).values.payout_policy.two_person, false);
    assert.equal(await alerted(), false, 'kapalıyken başka değişiklik');
    // On and off again: a new switch-off, a new alert.
    ok(await panel('POST', '/api/admin/agency/settings', { key: 'payout_policy', value: { two_person: true }, reason: 'Yeniden aç' }, FIN));
    assert.equal(await alerted(), false, 'açık');
    ok(await panel('POST', '/api/admin/agency/settings', { key: 'payout_policy', value: { two_person: false }, reason: 'Kapat' }, SUPER));
    assert.equal(await alerted(), true, 'yeniden kapatıldı');
  });
});
