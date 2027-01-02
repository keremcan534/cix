// Asistanlar for management (agency-assistants-admin.mjs; owners, 2 Jan 2027): the list of every agency's assistants, an
// offer sent, an assistant ended and a share corrected by staff with a reason, and what nobody answers settling by time.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { PANEL_ROUTES } from '../panel.mjs';
import { say } from '../i18n.mjs';
import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '1' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
async function account(name, gender = 'Erkek') {
  const s = await signUp(name);
  await q('UPDATE users SET gender = $2 WHERE id = $1', [s.user.id, gender]);
  const no = (await q('SELECT public_no::text AS no FROM users WHERE id = $1', [s.user.id]))[0].no;
  return { id: s.user.id, no, name, get: (p) => call('GET', p, null, s.session), post: (p, b) => call('POST', p, b, s.session) };
}
const ok = ([st, j], msg = '') => (assert.equal(st, 200, `${msg} ${j?.error ?? ''}`), j);
const refused = ([st, j], code, re) => {
  assert.equal(st, code, JSON.stringify(j).slice(0, 200));
  if (re) assert.match(j.error, re);
  return j;
};
const A = '/api/admin/agency/assistants';
const inbox = async (u) => ok(await u.get('/api/team')).notices.filter((n) => n.category === 'agency_assistant');
const said = async (u, re) => {
  for (let i = 0; i < 60; i++) {
    const n = (await inbox(u)).find((x) => re.test(`${x.title} ${x.body}`));
    if (n) return n;
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.fail(`mesaj gelmedi: ${re}`);
};
/** As if it were asked `days` days ago. */
const ageRequest = (id, days) => q('UPDATE agency_assistant_removals SET created_at = now() - make_interval(hours => $2) WHERE id = $1', [id, Math.round(days * 24)]);
const jobs = async () => ok(await admin.post('/api/admin/agency/jobs/run', {}), 'işler');

let admin, owner, owner2, T, T2;
const offer = async (who, pct = 30, by = owner, agency = T) => ok(await by.post('/api/agency/assistants/add', { id: agency.id, user: who.id, pct }), 'teklif').assistant;
const start = async (who, pct = 30, by = owner, agency = T) => {
  const x = await offer(who, pct, by, agency);
  ok(await who.post('/api/agency/assistants/offer/answer', { assistantId: x.id, answer: 'accept' }), 'onay');
  return x;
};
const ask = async (x, by = owner, agency = T) => ok(await by.post('/api/agency/assistants/remove', { id: agency.id, assistantId: x.id, ask: true }), 'istek').request;
const row = async (id) => ok(await admin.get(A)).assistants.find((x) => x.id === id);

describe('Asistanlar (yönetim)', () => {
  test('kurulum', async () => {
    [admin, owner, owner2] = await Promise.all([account('Merkez'), account('Sahip'), account('Sahip İki')]);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    T = ok(await admin.post('/api/admin/agency/create', { name: 'Örnek A', owner: owner.id })).agency;
    T2 = ok(await admin.post('/api/admin/agency/create', { name: 'Örnek B', owner: owner2.id })).agency;
    const r = ok(await admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { max: 3 }, reason: 'Test' }), 'sınır');
    assert.deepEqual(r.value, { max: 3, answer_days: 7 }, 'yalnız sınırı gönderen eski panel süreyi bozmaz');
    // A limit saved before the days existed (as on live).
    await q("INSERT INTO agency_settings (key, value, reason) VALUES ('assistant_policy', '{\"max\": 3}', 'eski')");
    assert.equal(ok(await admin.get(A)).answerDays, 7);
    for (const v of [0, 61, 2.5]) refused(await admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { answer_days: v }, reason: 'Test' }), 400);
  });

  test('yetki: yalnız merkez; panelin yolları açık', async () => {
    const x = await account('Yabancı');
    for (const u of [x, owner]) {
      for (const p of [A, `${A}/detail?id=1`, `${A}/check?no=1`]) refused(await u.get(p), 403);
      for (const p of ['add', 'remove', 'share']) refused(await u.post(`${A}/${p}`, { assistantId: 1, reason: 'deneme' }), 403);
    }
    for (const r of [`GET ${A}`, `GET ${A}/detail`, `GET ${A}/check`, `POST ${A}/add`, `POST ${A}/remove`, `POST ${A}/share`]) assert.ok(PANEL_ROUTES.has(r), r);
  });

  test('liste: durum, pay, son giriş; kişilerin sunucu kimliği çıkmaz', async () => {
    const [a, b] = [await account('Süren'), await account('Bekleyen')];
    const x = await start(a, 40);
    const y = await offer(b, 20);
    const one = await row(x.id);
    assert.deepEqual([one.state, one.pct, one.agency.name, one.owner, one.assistant, one.earned, one.left], ['active', 40, 'Örnek A', { name: 'Sahip', no: owner.no }, { name: 'Süren', no: a.no, deleted: false }, 0, false]);
    assert.ok(Date.now() - new Date(one.lastSeenAt) < 3600e3 && one.startedAt && one.settlesAt === null);
    const two = await row(y.id);
    assert.deepEqual([two.state, two.startedAt], ['offer', null]);
    assert.equal(Math.round((new Date(two.settlesAt) - new Date(two.waitingSince)) / 86400e3), 7);
    const all = ok(await admin.get(A));
    for (const u of [a, b, owner]) assert.ok(!JSON.stringify(all).includes(u.id));
    assert.deepEqual(ok(await admin.get(`${A}?agencyId=${T2.id}`)).assistants, []);
    // Both off again for the next tests.
    for (const i of [x.id, y.id]) ok(await admin.post(`${A}/remove`, { assistantId: i, reason: 'Temizlik' }));
  });

  test('ekleme: önce görünür, teklif olarak gider, kişi onaylayınca başlar', async () => {
    const m = await account('Aday');
    const c = ok(await admin.get(`${A}/check?ownerNo=${owner.no}&no=${m.no}`));
    assert.deepEqual([c.agency.id, c.agency.taken, c.agency.max, c.person, c.why], [T.id, 0, 3, { name: 'Aday', no: m.no, gender: 'Erkek', streamer: false, ties: [] }, null]);
    refused(await admin.post(`${A}/add`, { agencyId: T.id, no: m.no, pct: 25 }), 400, /Gerekçe/);
    refused(await admin.post(`${A}/add`, { agencyId: T.id, no: m.no, pct: 101, reason: 'Sahip istedi' }), 400);
    const { assistantId } = ok(await admin.post(`${A}/add`, { agencyId: T.id, no: m.no, pct: 25, reason: 'Sahip istedi' }), 'ekleme');
    assert.equal((await row(assistantId)).state, 'offer', 'hemen başlamaz');
    assert.equal((await inbox(m))[0].data.state, 'pending');
    await said(owner, /Yönetim Aday kişisine ajansın için %25 payla/);
    refused(await admin.post(`${A}/add`, { agencyId: T.id, no: m.no, pct: 25, reason: 'Sahip istedi' }), 409, /zaten bu ajansın/);
    refused(await admin.post(`${A}/share`, { assistantId, pct: 10, reason: 'Deneme' }), 409, /henüz onaylanmadı/);
    ok(await m.post('/api/agency/assistants/offer/answer', { assistantId, answer: 'accept' }), 'onay');
    assert.equal((await row(assistantId)).state, 'active');
    const d = ok(await admin.get(`${A}/detail?id=${assistantId}`));
    assert.deepEqual(d.history.map((x) => [x.action, x.by, x.pct, x.note]), [['assistant.add', 'centre', 25, 'Sahip istedi'], ['assistant.offer_accept', 'assistant', null, null]]);
    ok(await admin.post(`${A}/remove`, { assistantId, reason: 'Temizlik' }));
  });

  test('eklenemeyen kişi: panel nedenini söyler, kayıt da reddeder', async () => {
    const [st, ban, busy, girl] = [await account('Silinen'), await account('Yasaklı'), await account('Dolu'), await account('Yayıncı', 'Kadın')];
    ok(await girl.post('/api/agency/join', { code: (await q('SELECT code FROM agencies WHERE id = $1', [T2.id]))[0].code, method: 'link' }));
    await q("INSERT INTO user_sanctions (user_id, sanction_type, scope, reason_code, reason_description, expires_at, is_permanent, created_role) VALUES ($1, 'account_ban', 'account', 'other', 'test', now() + interval '2 days', false, 'admin')", [ban.id]);
    await q('UPDATE users SET deleted_at = now() WHERE id = $1', [st.id]);
    const held = await offer(busy, 10, owner2, T2);
    for (const [no, re, code] of [[st.no, /Bu ID’de bir hesap yok/, 404], [ban.no, /yasaklı/, 409], [busy.no, /zaten bir ajansın asistanı/, 409], [girl.no, /Örnek B ajansında yayıncı/, 409], [owner.no, /kendi asistanı olamaz/, 400], [owner2.no, /Örnek B ajansının sahibi/, 409]]) {
      assert.match(ok(await admin.get(`${A}/check?agencyId=${T.id}&no=${no}`)).why, re);
      refused(await admin.post(`${A}/add`, { agencyId: T.id, no, pct: 10, reason: 'Deneme' }), code, re);
    }
    assert.match(ok(await admin.get(`${A}/check?ownerNo=${girl.no}&no=${busy.no}`)).why, /bir ajansı yok/);
    // The app's own way refuses a banned account too.
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: ban.id, pct: 10 }), 409, /yasaklı/);
    assert.match(ok(await owner.get(`/api/agency/assistants/candidates?id=${T.id}&no=${ban.no}`)).users[0].why, /yasaklı/);
    ok(await admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { max: 0 }, reason: 'Test' }));
    assert.ok(ok(await admin.get(`${A}/check?agencyId=${T.id}&no=${(await account('Yersiz')).no}`)).why);
    ok(await admin.post('/api/admin/agency/settings', { key: 'assistant_policy', value: { max: 3 }, reason: 'Test' }));
    ok(await admin.post(`${A}/remove`, { assistantId: held.id, reason: 'Temizlik' }));
  });

  test('teklif iptali: mesajı kalkar, iki tarafa yazılır, “asistanlığın sona erdi” denmez', async () => {
    const m = await account('İptal');
    const x = await offer(m);
    assert.equal(ok(await admin.post(`${A}/remove`, { assistantId: x.id, reason: 'Yanlış kişi' })).offer, true);
    await said(m, /teklifi kapandı.*iptal etti\. Gerekçe: Yanlış kişi/);
    await said(owner, /İptal kişisine giden asistanlık teklifini iptal etti/);
    assert.ok(!(await inbox(m)).some((n) => n.data.ask === 'offer' || /sona erdi/.test(n.title)));
    assert.equal((await row(x.id)).endReason, 'center');
    refused(await admin.post(`${A}/remove`, { assistantId: x.id, reason: 'Yanlış kişi' }), 404);
    refused(await m.post('/api/agency/assistants/offer/answer', { assistantId: x.id, answer: 'accept' }), 409);
    // The centre's older call does the same.
    const y = await offer(m);
    ok(await admin.post('/api/agency/assistants/remove', { id: T.id, assistantId: y.id }));
    assert.ok(!(await inbox(m)).some((n) => n.data.ask === 'offer' || /sona erdi/.test(n.title)));
  });

  test('çıkarma: bekleyen istek de kapanır, kazanılan elmas durur, iki tarafa gerekçe gider', async () => {
    const [m, s] = [await account('Çıkan'), await account('Getirdiği', 'Kadın')];
    const x = await start(m, 50);
    ok(await s.post('/api/agency/join', { code: x.code, method: 'link' }), 'kodla katılır');
    const income = (r) => admin.post('/api/admin/agency/income', { streamer: s.id, type: 'gift', diamonds: 1000, ref: r });
    ok(await income('asistanekran1'), 'gelir');
    const before = (await q('SELECT diamonds FROM users WHERE id = $1', [m.id]))[0].diamonds;
    const earned = (await row(x.id)).earned;
    assert.ok(Number(before) > 0 && earned > 0);
    assert.deepEqual((await row(x.id)).brought, { total: 1, now: 1 });
    const r = await ask(x);
    assert.equal((await row(x.id)).state, 'asked');
    refused(await admin.post(`${A}/remove`, { assistantId: x.id }), 400, /Gerekçe/);
    const both = await Promise.all([1, 2].map(() => admin.post(`${A}/remove`, { assistantId: x.id, reason: 'Girmiyor' })));
    assert.deepEqual(both.map((v) => v[0]).sort((a, b) => a - b).at(0), 200);
    assert.ok([404, 409].includes(both.map((v) => v[0]).sort((a, b) => a - b).at(1)), 'iki kez basınca bir kez biter');
    const end = await row(x.id);
    assert.deepEqual([end.state, end.endReason, end.earned, end.removal], ['ended', 'center', earned, null]);
    assert.equal((await q('SELECT status FROM agency_assistant_removals WHERE id = $1', [r.id]))[0].status, 'closed');
    await said(m, /sona erdi.*Gerekçe: Girmiyor/);
    await said(owner, /Çıkan kişisini asistanlıktan çıkardı\..*Gerekçe: Girmiyor/);
    refused(await m.post('/api/agency/assistants/removal/answer', { requestId: r.id, answer: 'accept' }), 409);
    ok(await income('asistanekran2'), 'sonraki gelir');
    assert.equal((await q('SELECT diamonds FROM users WHERE id = $1', [m.id]))[0].diamonds, before, 'kazandığı durur, yenisi yazılmaz');
    assert.equal(ok(await admin.get(`${A}/detail?id=${x.id}`)).history.at(-1).note, 'Girmiyor');
  });

  test('pay: pazartesiden, haftada bir; iki tarafa yazılır', async () => {
    const m = await account('Paylı');
    const x = await start(m, 30);
    const r = ok(await admin.post(`${A}/share`, { assistantId: x.id, pct: 45, reason: 'Anlaştılar' }));
    assert.equal(new Date(r.from).getTime() > Date.now(), true);
    assert.deepEqual([(await row(x.id)).pct, (await row(x.id)).upcoming.pct], [30, 45]);
    await said(m, /%45 olacak/);
    await said(owner, /Paylı: asistan payı pazartesiden itibaren %45/);
    assert.equal(ok(await admin.post(`${A}/share`, { assistantId: x.id, pct: 45, reason: 'Anlaştılar' })).replay, true);
    refused(await admin.post(`${A}/share`, { assistantId: x.id, pct: 50, reason: 'Anlaştılar' }), 409, /haftasında bir kez/);
    ok(await admin.post(`${A}/remove`, { assistantId: x.id, reason: 'Temizlik' }));
  });
});

describe('Cevapsız kalan', () => {
  test('çıkarma isteği: bir gün kala hatırlatılır, süre dolunca biter', async () => {
    const m = await account('Sessiz');
    const x = await start(m);
    const r = await ask(x);
    await said(m, /7 gün içinde cevap vermezsen asistanlığın kendiliğinden biter/);
    await said(owner, /Sessiz kişisine gitti\. 7 gün içinde/);
    await ageRequest(r.id, 5.5);
    await jobs();
    assert.equal((await row(x.id)).state, 'asked');
    assert.ok(!(await inbox(m)).some((n) => /Yarına kadar/.test(n.body)));
    await ageRequest(r.id, 6.1);
    for (let i = 0; i < 2; i++) await jobs();
    await said(m, /Yarına kadar cevap vermezsen asistanlığın/);
    await said(owner, /Sessiz henüz cevap vermedi/);
    assert.equal((await inbox(m)).filter((n) => /Yarına kadar/.test(n.body)).length, 1, 'bir kez');
    await q("UPDATE agency_assistant_removals SET reminded_at = now() - interval '25 hours' WHERE id = $1", [r.id]);
    await ageRequest(r.id, 7.1);
    for (let i = 0; i < 2; i++) await jobs();
    const end = await row(x.id);
    assert.deepEqual([end.state, end.endReason], ['ended', 'timeout']);
    assert.deepEqual((await q('SELECT status, resolution_note FROM agency_assistant_removals WHERE id = $1', [r.id]))[0], { status: 'closed', resolution_note: 'Süre doldu: asistan cevap vermedi' });
    await said(m, /cevap vermediğin için asistanlığın bitti/);
    await said(owner, /Sessiz isteğine 7 gün içinde cevap vermedi/);
    assert.equal((await inbox(m)).find((n) => n.data.ask === 'removal').data.state, 'closed', 'düğmeler kalkar');
    assert.equal(ok(await m.get('/api/agency/me')).assistant, null);
    assert.equal(ok(await admin.get(`${A}/detail?id=${x.id}`)).history.at(-1).by, 'system');
    refused(await owner.post('/api/agency/assistants/add', { id: T.id, user: m.id, pct: 10 }), 409, /gelecek hafta/);
  });

  test('kuraldan önce bekleyen istek hatırlatılmadan kapanmaz', async () => {
    const m = await account('Eskiden Bekleyen');
    const x = await start(m);
    const r = await ask(x);
    await ageRequest(r.id, 30);
    await jobs();
    const v = await row(x.id);
    assert.equal(v.state, 'asked');
    assert.ok(new Date(v.settlesAt) > Date.now());
    await said(m, /Yarına kadar/);
    ok(await m.post('/api/agency/assistants/removal/answer', { requestId: r.id, answer: 'reject' }), 'ret hâlâ olur');
  });

  test('reddeden ve itiraz eden etkilenmez', async () => {
    const m = await account('İtirazcı');
    const x = await start(m);
    const r = await ask(x);
    ok(await m.post('/api/agency/assistants/removal/answer', { requestId: r.id, answer: 'dispute', note: 'Anlaşma sürüyor' }));
    await q("UPDATE agency_assistant_removals SET reminded_at = now() - interval '20 days', created_at = now() - interval '30 days' WHERE status IN ('rejected', 'disputed')");
    await jobs();
    const list = ok(await admin.get(`${A}?agencyId=${T.id}`)).assistants.filter((v) => v.state !== 'ended');
    assert.deepEqual(list.map((v) => [v.assistant.name, v.state, v.removal.status]).sort(), [['Eskiden Bekleyen', 'active', 'rejected'], ['İtirazcı', 'disputed', 'disputed']]);
  });

  test('teklif: hatırlatılır, süre dolunca kapanır; kişi yeniden çağrılabilir', async () => {
    const m = await account('Teklifli');
    const x = await offer(m, 20, owner2, T2);
    const age = (d) => h.sql.query(`ALTER TABLE agency_assistant_shares DISABLE TRIGGER agency_assistant_shares_no_update; UPDATE agency_assistant_shares SET created_at = now() - interval '${d * 24} hours' WHERE assistant_id = ${Number(x.id)}; ALTER TABLE agency_assistant_shares ENABLE TRIGGER agency_assistant_shares_no_update`);
    await age(6.25);
    await jobs();
    await said(m, /Yarına kadar cevap vermezsen teklif kapanır/);
    await age(30);
    await jobs();
    assert.equal((await row(x.id)).state, 'offer', 'hatırlatmadan bir gün geçmeden kapanmaz');
    await q("UPDATE agency_assistants SET reminded_at = now() - interval '25 hours' WHERE id = $1", [x.id]);
    await jobs();
    assert.equal((await row(x.id)).endReason, 'timeout');
    await said(m, /teklife 7 gün içinde cevap vermediğin için kapandı/);
    await said(owner2, /Teklifli teklifine 7 gün içinde/);
    assert.ok(!(await inbox(m)).some((n) => n.data.ask === 'offer'));
    await offer(m, 20, owner2, T2);
  });

  test('yeni sözlerin İngilizcesi ve Azerbaycancası var', async () => {
    for (const { title, body } of await q("SELECT DISTINCT title, body FROM team_notices WHERE category = 'agency_assistant'"))
      for (const s of [title, body]) for (const l of ['en', 'az']) assert.notEqual(say(s, l), s, `${l}: ${s}`);
  });
});
