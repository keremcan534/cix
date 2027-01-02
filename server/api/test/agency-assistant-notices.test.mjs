// Ajans asistanlığı in SimilarClub Sistem (owners, 24 Dec 2026; agency-assistants.mjs tell): whoever misses the push still
// finds the offer, its answer, a changed share and the removal's steps in Mesajlar, once each; an offer taken back goes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0' });
const { call, signUp } = h;
const account = async (name) => {
  const s = await signUp(name);
  return { id: s.user.id, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
};
const ok = ([st, j], msg = '') => (assert.equal(st, 200, `${msg} ${j?.error ?? ''}`), j);
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const inbox = async (u) => ok(await u.get('/api/team')).notices.filter((n) => n.category === 'agency_assistant');
/** The newest notice, once `n` of them are there (they are written right after the answer). */
async function newest(u, n) {
  for (let i = 0; i < 100; i++) {
    const xs = await inbox(u);
    if (xs.length >= n) return assert.equal(xs.length, n), xs[0];
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.fail(`${n}. mesaj gelmedi`);
}

describe('Ajans asistanlığı mesajları', () => {
  let admin, owner, man, T, M;
  const offer = async (pct) => ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: man.id, pct }), 'teklif').assistant;

  test('kurulum', async () => {
    [admin, owner, man] = await Promise.all(['Merkez', 'Sahip', 'Aday'].map(account));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [man.id]);
    T = ok(await admin.post('/api/admin/agency/create', { name: 'Mesaj Ajans', owner: owner.id })).agency;
    ok(await admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { max: 3 }, reason: 'Test' }), 'sınır');
  });

  test('teklif kişiye mesaj olarak da gider ve Ben sayfasını açar; geri alınınca kalkar', async () => {
    M = await offer(40);
    const n = await newest(man, 1);
    assert.equal(n.title, 'Asistanlık teklifi');
    assert.match(n.body, /Mesaj Ajans seni asistan yapmak istiyor: .*%40'i/);
    assert.deepEqual([n.link, n.data], ['/(tabs)/profil', { ask: 'offer', id: M.id, agency: 'Mesaj Ajans', state: 'pending' }]);
    assert.ok(ok(await man.get('/api/team/unread')).unread >= 1, 'okunmamış sayılır');
    ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: M.id, ask: true }), 'geri alma');
    assert.deepEqual(await inbox(man), [], 'geri alınan teklif mesajlarda kalmaz');
  });

  test('cevap ajans sahibine bir kez gider', async () => {
    M = await offer(80);
    await newest(man, 1);
    for (let i = 0; i < 2; i++) ok(await man.post('/api/agency/assistants/offer/answer', { assistantId: M.id, answer: 'accept' }), 'onay');
    assert.equal((await inbox(man))[0].data.state, 'accepted', 'sohbetteki teklif cevaplandı görünür');
    const n = await newest(owner, 1);
    assert.match(n.body, /Aday teklifini onayladı/);
    assert.equal(n.link, '/ajans');
  });

  test('pay değişikliği, çıkarma isteği, itiraz ve karar', async () => {
    ok(await admin.post('/api/agency/assistants/share', { id: T.id, assistantId: M.id, pct: 60 }), 'pay');
    assert.match((await newest(man, 2)).body, /%60 olacak/);
    assert.match((await newest(owner, 2)).body, /asistan payı pazartesiden itibaren %60/, 'sahibine de yazılır');
    const r = ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: M.id, ask: true }), 'istek').request;
    const asked = await newest(man, 3);
    assert.deepEqual([asked.title, asked.link, asked.data.ask, asked.data.state], ['Asistanlıktan çıkarma isteği', '/(tabs)/profil', 'removal', 'pending']);
    assert.match((await newest(owner, 3)).body, /7 gün içinde cevap vermezse/, 'sahibi süreyi görür');
    ok(await man.post('/api/agency/assistants/removal/answer', { requestId: r.id, answer: 'reject' }), 'ret');
    assert.equal((await inbox(man)).find((n) => n.data.ask === 'removal').data.state, 'rejected');
    assert.match((await newest(owner, 4)).body, /reddetti/);
    ok(await owner.post('/api/agency/assistants/removal/dispute', { requestId: r.id, note: 'Birlikte çalışmıyoruz' }), 'itiraz');
    assert.match((await newest(man, 4)).body, /itiraz etti/);
    ok(await admin.post('/api/admin/agency/assistant-removals/resolve', { requestId: r.id, outcome: 'remove', note: 'Konuşuldu' }), 'karar');
    assert.match((await newest(man, 5)).body, /artık Mesaj Ajans ajansının asistanı değil/);
    assert.match((await newest(owner, 5)).body, /Yönetim kararı/);
  });

  test('merkezin bitirdiği asistanlık da kişiye yazılır', async () => {
    const other = await account('İkinci');
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [other.id]);
    const x = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: other.id, pct: 10 }), 'teklif').assistant;
    ok(await other.post('/api/agency/assistants/offer/answer', { assistantId: x.id, answer: 'accept' }), 'onay');
    ok(await admin.post('/api/agency/assistants/remove', { id: T.id, assistantId: x.id }), 'merkez');
    assert.equal((await newest(other, 2)).title, 'Ajans asistanlığın sona erdi');
  });

  test('bildirim türü kapalıyken de teklif gelir; ret sohbette görünür', async () => {
    const third = await account('Üçüncü');
    await q("UPDATE users SET gender = 'Erkek' WHERE id = $1", [third.id]);
    const v = ok(await admin.get('/api/admin/live-settings')).v;
    ok(await admin.post('/api/admin/live-settings', { changes: { system_notices_off: ['agency_assistant'] }, reason: 'Test', baseV: v, confirm: true }), 'ayar');
    const x = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: third.id, pct: 20 }), 'teklif').assistant;
    assert.equal((await newest(third, 1)).data.state, 'pending');
    ok(await third.post('/api/agency/assistants/offer/answer', { assistantId: x.id, answer: 'reject' }), 'ret');
    assert.equal((await inbox(third))[0].data.state, 'rejected');
  });

  test('sürümden önce bekleyen teklif ve çıkarma isteği de sohbete gelir, bir kez', async () => {
    const [a, b] = await Promise.all(['Bekleyen', 'Çıkarılan'].map(account));
    await q("UPDATE users SET gender = 'Erkek' WHERE id = ANY($1::uuid[])", [[a.id, b.id]]);
    ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: a.id, pct: 35 }), 'teklif');
    const y = ok(await owner.post('/api/agency/assistants/add', { id: T.id, user: b.id, pct: 45 }), 'teklif').assistant;
    ok(await b.post('/api/agency/assistants/offer/answer', { assistantId: y.id, answer: 'accept' }), 'onay');
    ok(await owner.post('/api/agency/assistants/remove', { id: T.id, assistantId: y.id, ask: true }), 'istek');
    const before = [await inbox(a), await inbox(b)].map((xs) => ({ ...xs[0], id: '', createdAt: '' }));
    await q('DELETE FROM team_notices WHERE target = ANY($1::uuid[])', [[a.id, b.id]]);
    const sql = readFileSync(new URL('../migrations/327_assistant_asks.sql', import.meta.url), 'utf8');
    for (let i = 0; i < 2; i++) await h.sql.query(sql);
    const after = [await inbox(a), await inbox(b)];
    assert.deepEqual(after.map((xs) => xs.length), [1, 1]);
    // Before answer_days a removal's message said no deadline (the reminder tells it, agency-assistants-admin.mjs).
    const plain = before.map((n) => ({ ...n, body: n.body.replace(/ \d+ gün içinde cevap vermezsen .*$/, '') }));
    assert.deepEqual(after.map((xs) => ({ ...xs[0], id: '', createdAt: '' })), plain, 'aynı mesaj');
  });
});
