// Kişiselleştirilmiş giriş efekti (rank-custom-entry.mjs): a Dük picks a template, a colour and a line; staff approve
// it before rooms show it (the look's rank.customEntry); a refusal keeps its reason and tells the person; it shows only
// while the right applies (turned off, suspended: hidden, not deleted); staff take an approved one down.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call, signUp } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
/** `fn`'s value once it is truthy: a notice is written just after the answer, not before it. */
const until = async (fn, what) => {
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
};
let admin;
const adminOf = async () => (admin ??= await h.account(`Giriş Yöneticisi ${rnd(3)}`, 'admin'));
const grant = async (u, tier) =>
  ok(call('POST', '/api/admin/economy/grant', { userId: u.user.id, sku: `noble-${tier}`, days: 30, reason: 'Test rütbesi', ref: rnd(8) }, (await adminOf()).session), 'rütbe ver');
const lookOf = async (viewer, u) => (await ok(call('GET', `/api/looks?ids=${u.user.id}`, null, viewer.session), 'görünüm')).looks[u.user.id];
const send = (u, b) => call('POST', '/api/ranks/me/custom-entry', b, u.session);
const review = async (u, approve, reason) => call('POST', '/api/admin/ranks/custom-entries/review', { userId: u.user.id, approve, reason }, (await adminOf()).session);

describe('Kişiselleştirilmiş giriş efekti', () => {
  test('Dük gönderir, ekip onaylar; onaydan önce odalar görmez; ret gerekçesiyle bildirilir', async () => {
    const v = await signUp('Giriş Bakan');
    const duk = await signUp('Özel Girişli Dük');
    const markiz = await signUp('Markiz');
    await grant(duk, 5);
    await grant(markiz, 4);

    const mine = await ok(call('GET', '/api/ranks/me/custom-entry', null, duk.session), 'ekran');
    assert.equal(mine.right.active, true);
    assert.ok(mine.templates.some((t) => t.key === 'tac') && mine.colors.some((c) => c.key === 'altin'));
    const low = await ok(call('GET', '/api/ranks/me/custom-entry', null, markiz.session), 'markiz ekran');
    assert.deepEqual([low.right.active, low.right.requiredRankName], [false, 'Dük']);
    const [ms, mj] = await send(markiz, { template: 'tac', color: 'altin', line: 'Selamlar' });
    assert.deepEqual([ms, mj.code], [403, 'rank_required']);

    assert.equal((await send(duk, { template: 'yok', color: 'altin', line: 'Selamlar' }))[0], 400);
    assert.equal((await send(duk, { template: 'tac', color: 'mor', line: 'Selamlar' }))[0], 400);
    assert.equal((await send(duk, { template: 'tac', color: 'altin', line: 'x'.repeat(31) }))[0], 400);
    const sent = await ok(send(duk, { template: 'tac', color: 'altin', line: 'Dük geldi, selamlar' }), 'gönder');
    assert.deepEqual([sent.entry.live, sent.entry.draft.status], [null, 'pending']);
    assert.equal((await lookOf(v, duk)).rank.customEntry ?? null, null, 'onaydan önce görünmez');

    const pending = await ok(call('GET', '/api/admin/ranks/custom-entries', null, admin.session), 'bekleyenler');
    assert.ok(pending.entries.some((e) => e.user.id === duk.user.id && e.draft.line === 'Dük geldi, selamlar'));
    assert.equal((await call('GET', '/api/admin/ranks/custom-entries', null, duk.session))[0], 403, 'yalnız yönetici');
    assert.equal((await review(duk, false))[0], 400, 'ret gerekçesiz olmaz');
    await ok(review(duk, false, 'Yazı uygun değil'), 'reddet');
    const after = await ok(call('GET', '/api/ranks/me/custom-entry', null, duk.session), 'ret sonrası');
    assert.deepEqual([after.entry.draft.status, after.entry.draft.reason], ['rejected', 'Yazı uygun değil']);
    const last = async () => (await h.sql.query("SELECT title, body FROM team_notices WHERE target = $1 AND category = 'rank' ORDER BY id DESC LIMIT 1", [duk.user.id])).rows[0];
    const notice = await until(last, 'ret bildirimi');
    assert.match(notice.title, /onaylanmadı/);
    assert.match(notice.body, /Yazı uygun değil/);
    assert.equal((await review(duk, true))[0], 409, 'bekleyen yok');

    await ok(send(duk, { template: 'aslan', color: 'gul', line: 'Hoş bulduk' }), 'yeniden gönder');
    await ok(review(duk, true), 'onayla');
    const ce = (await lookOf(v, duk)).rank.customEntry;
    assert.deepEqual(ce, { template: 'aslan', color: 'gul', colors: ['#BE123C', '#F472B6'], line: 'Hoş bulduk' });
    const audit = (await h.sql.query("SELECT detail FROM audit_events WHERE action = 'ranks.custom_entry_approve' AND target = $1", [duk.user.id])).rows[0];
    assert.equal(audit.detail.before.line, 'Hoş bulduk');

    // A new request waits; the approved one keeps showing meanwhile.
    await ok(send(duk, { template: 'saray', color: 'gece', line: 'Yeni yazım' }), 'yeni istek');
    assert.equal((await lookOf(v, duk)).rank.customEntry.line, 'Hoş bulduk');
  });

  test('kapatınca, askıda ve rütbe bitince görünmez; ekip kaldırır; kişi siler', async () => {
    const v = await signUp('Giriş Bakan 2');
    const duk = await signUp('Askılı Dük');
    await grant(duk, 5);
    await ok(send(duk, { template: 'anka', color: 'zumrut', line: 'Merhaba oda' }), 'gönder');
    await ok(review(duk, true), 'onayla');
    assert.equal((await lookOf(v, duk)).rank.customEntry.template, 'anka');

    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_CUSTOM_ENTRY_EFFECT: false } }, duk.session), 'kapat');
    assert.equal((await lookOf(v, duk)).rank.customEntry ?? null, null);
    await ok(call('PATCH', '/api/ranks/me/preferences', { prefs: { RANK_CUSTOM_ENTRY_EFFECT: true } }, duk.session), 'aç');
    await ok(call('POST', '/api/admin/ranks/suspend', { userId: duk.user.id, reason: 'İnceleme' }, admin.session), 'askı');
    assert.equal((await lookOf(v, duk)).rank, null, 'askıda rütbe görünmez');
    await ok(call('POST', '/api/admin/ranks/unsuspend', { userId: duk.user.id, reason: 'Bitti' }, admin.session), 'askı kalktı');
    assert.equal((await lookOf(v, duk)).rank.customEntry.template, 'anka', 'geri gelir');

    // The Rütbe ends (taken back here): nothing shows (the right is the tier's).
    await h.sql.query("UPDATE entitlements SET revoked_at = now(), revoked_why = 'kaldırıldı' WHERE user_id = $1 AND kind = 'noble'", [duk.user.id]);
    assert.equal((await lookOf(v, duk)).rank, null);
    await grant(duk, 5);
    assert.equal((await lookOf(v, duk)).rank.customEntry.template, 'anka', 'yenileyince geri gelir');

    assert.equal((await call('POST', '/api/admin/ranks/custom-entries/remove', { userId: duk.user.id }, admin.session))[0], 400, 'gerekçesiz olmaz');
    await ok(call('POST', '/api/admin/ranks/custom-entries/remove', { userId: duk.user.id, reason: 'Şikâyet üzerine' }, admin.session), 'kaldır');
    assert.equal((await lookOf(v, duk)).rank.customEntry ?? null, null);
    assert.equal((await call('POST', '/api/admin/ranks/custom-entries/remove', { userId: duk.user.id, reason: 'Tekrar' }, admin.session))[0], 404);

    await ok(send(duk, { template: 'gemi', color: 'gumus', line: 'Selam' }), 'gönder');
    await ok(call('POST', '/api/ranks/me/custom-entry/remove', {}, duk.session), 'sil');
    assert.equal((await ok(call('GET', '/api/ranks/me/custom-entry', null, duk.session), 'ekran')).entry, null);
  });

  test('panel uçları panel listesinde', async () => {
    const src = readFileSync(new URL('../panel.mjs', import.meta.url), 'utf8');
    for (const r of ['GET /api/admin/ranks/custom-entries', 'POST /api/admin/ranks/custom-entries/review', 'POST /api/admin/ranks/custom-entries/remove']) assert.ok(src.includes(`'${r}'`), r);
  });
});
