// Bağ isteği and İlişki privacy (bonds.mjs, relationships.mjs) against a real Postgres. A request's block and İlişki
// switch are read under both accounts' locks, after the ref claim: a retry of a request that went through before a
// block (or before İlişki was switched off) gets its replay, and a block that commits while the request waits for the
// locks leaves no pending request holding coins. A couple's shared memories follow what their profile card shows
// (GET /api/relationships/of): none while a partner hides their bonds or has deleted the account.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi();
const { call } = h;
const q = async (sql, args) => (await h.sql.query(sql, args)).rows;
/** An account that may be in a relationship: over 18 with a birth date, opened 10 days ago. */
const adult = async (name) => {
  const u = await h.signUp(name);
  await q("UPDATE users SET birth_date = '1996-03-03', created_at = now() - interval '10 days' WHERE id = $1", [u.user.id]);
  return u;
};
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j?.error ?? ''}`);
  return j;
};
const coins = async (u) => (await ok(call('GET', '/api/me', null, u.session), 'ben')).user.coins;
const propose = (from, to, ref = rnd(8), extra = {}) => call('POST', '/api/bonds/request', { to: to.user.id, kind: 'cift', ref, ...extra }, from.session);
const block = (who, whom) => ok(call('POST', '/api/block', { to: whom.user.id }, who.session), 'engel');
const pending = async (a, b) => (await q("SELECT count(*)::int AS n FROM bonds WHERE a = $1 AND b = $2 AND status = 'pending'", [a.user.id, b.user.id]))[0].n;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
    const v = await fn();
    if (v) return v;
  }
  assert.fail(`beklenen olmadı: ${what}`);
}
let admin = null;
async function setLive(changes) {
  if (!admin) {
    admin = await h.signUp('Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  const [, view] = await call('GET', '/api/admin/live-settings', null, admin.session);
  await ok(call('POST', '/api/admin/live-settings', { changes, reason: 'İlişki gizlilik testi', baseV: view.v, confirm: true }, admin.session), 'canlı ayar');
}

describe('Bağ isteği: engel ve İlişki anahtarı kilitlerin altında, ref alındıktan sonra', () => {
  test('ücretli teklif gittikten sonra engel: aynı ref tekrarı tekrar olarak döner, yeni istek 403', async () => {
    const [a, b] = await Promise.all([adult('Teklif Eden'), adult('Engelleyen')]);
    await h.credit(a.user.id, 10_000);
    const ref = rnd(8);
    const first = await ok(propose(a, b, ref), 'teklif');
    assert.equal(first.replay, false);
    const held = await coins(a);
    await block(b, a);
    // The answer was lost; the phone tries again with the same ref: its replay, not a failure for a request that went.
    const again = await ok(propose(a, b, ref), 'tekrar');
    assert.deepEqual([again.replay, again.bond.id, again.bond.status], [true, first.bond.id, 'pending']);
    // A new request: refused, nothing more taken.
    const [st, j] = await propose(a, b);
    assert.equal(st, 403, j.error);
    assert.equal(j.error, 'Bu kişiyle bağ kuramazsın');
    assert.equal(await coins(a), held, 'yeniden jeton düşmedi');
  });

  test('ücretsiz teklif (İlk Bağ) de: engelden sonraki tekrarı tekrar olarak döner', async () => {
    const [a, b] = await Promise.all([adult('İlk Bağ Gönderen'), adult('İlk Bağ Engelleyen')]);
    const ref = rnd(8);
    const first = await ok(propose(a, b, ref, { gift: 'free' }), 'ücretsiz teklif');
    // Before the block: the same ref again is its replay too (no ledger row: the proposal's own row is the claim).
    const copy = await ok(propose(a, b, ref, { gift: 'free' }), 'ücretsiz tekrar');
    assert.deepEqual([copy.replay, copy.bond.id], [true, first.bond.id]);
    await block(b, a);
    const again = await ok(propose(a, b, ref, { gift: 'free' }), 'engelden sonra tekrar');
    assert.deepEqual([again.replay, again.bond.id], [true, first.bond.id]);
    assert.equal(await pending(a, b), 1, 'tek teklif');
    assert.equal((await propose(a, b, rnd(8), { gift: 'free' }))[0], 403);
  });

  test('İlişki kapatılınca: gitmiş teklifin tekrarı döner, yeni teklif 503', async () => {
    const [a, b] = await Promise.all([adult('Acil Gönderen'), adult('Acil Alan')]);
    const c = await adult('Acil Üçüncü');
    await h.credit(a.user.id, 5_000);
    const ref = rnd(8);
    const first = await ok(propose(a, b, ref), 'teklif');
    await setLive({ features_off: ['iliski'] });
    try {
      const again = await ok(propose(a, b, ref), 'kapalıyken tekrar');
      assert.deepEqual([again.replay, again.bond.id], [true, first.bond.id]);
      const [st, j] = await propose(c, b, rnd(8), { gift: 'free' });
      assert.equal(st, 503, j.error);
    } finally {
      await setLive({ features_off: [] });
    }
  });

  test('istek kilitleri beklerken gelen engel: bekleyen teklif kalmaz, jeton tutulmaz', async () => {
    const [a, b] = await Promise.all([adult('Yarış Gönderen'), adult('Yarış Engelleyen')]);
    await h.credit(a.user.id, 5_000);
    const before = await coins(a);
    const c = await h.sql.connect();
    let sent;
    try {
      // Both rows held in id order, as POST /api/block holds them: the request passes everything before its
      // transaction, then waits for these locks.
      await c.query('BEGIN');
      await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[a.user.id, b.user.id]]);
      sent = propose(a, b);
      await until(async () => (await q("SELECT query FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()")).some((x) => /FOR UPDATE/.test(x.query)), 'istek kilidi bekliyor');
      // The block commits now, as POST /api/block would (its row under the same locks).
      await c.query('INSERT INTO blocks (blocker, blocked) VALUES ($1, $2)', [b.user.id, a.user.id]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
    const [st, j] = await sent;
    assert.equal(st, 403, `engel kilit altında okunur: ${st} ${j.error ?? ''}`);
    assert.equal(await pending(a, b), 0, 'bekleyen teklif yok');
    assert.equal(await coins(a), before, 'jeton tutulmadı');
  });
});

describe('Ortak anılar: profil kartının gösterdiği kadar', () => {
  test('partner bağlarını gizleyince ya da hesabını silince başkası anıları göremez; ikisi her zaman görür', async () => {
    const [a, b] = await Promise.all([adult('Anı A'), adult('Anı B')]);
    const other = await adult('Anı Bakan');
    const r = await ok(propose(a, b, rnd(8), { gift: 'free' }), 'teklif');
    await ok(call('POST', '/api/bonds/respond', { id: r.bond.id, accept: true }, b.session), 'kabul');
    for (const u of [a, b]) await ok(call('PATCH', '/api/relationships/prefs', { shareMemories: true }, u.session), 'paylaş');
    const theirs = (viewer, of) => call('GET', `/api/relationships/memories?user=${of.user.id}`, null, viewer.session);
    const card = async (viewer, of) => (await ok(call('GET', `/api/relationships/of?user=${of.user.id}`, null, viewer.session), 'kart')).relationship;
    const pub = await ok(theirs(other, a), 'paylaşılan anılar');
    assert.ok(pub.memories.some((m) => m.kind === 'start'), 'başlangıç kartı');
    assert.ok(await card(other, a), 'kart görünür');

    // B hides their bonds: the card is gone, and so are the memories, by either partner's id.
    await ok(call('POST', '/api/bonds/privacy', { hidden: true }, b.session), 'gizle');
    assert.equal(await card(other, a), null);
    for (const of of [a, b]) {
      const [st, j] = await theirs(other, of);
      assert.equal(st, 403, `gizleyen çiftin anıları: ${st}`);
      assert.equal(j.error, 'Bu çift anılarını paylaşmıyor');
    }
    // The two still read their own.
    await ok(theirs(a, b), 'partner görür');
    await ok(theirs(b, a), 'gizleyen görür');
    await ok(call('POST', '/api/bonds/privacy', { hidden: false }, b.session), 'göster');
    await ok(theirs(other, a), 'yeniden görünür');

    // B deletes the account (the bond sweep ends the relationship minutes later): nothing shown meanwhile.
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [b.user.id]);
    assert.equal(await card(other, a), null);
    assert.equal((await theirs(other, a))[0], 403, 'silinen partnerin çifti');
    assert.equal((await theirs(other, b))[0], 403);
    await ok(theirs(a, b), 'kalan partner kendi anılarını görür');
  });
});
