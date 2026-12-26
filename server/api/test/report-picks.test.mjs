// Şikâyet edilen satırlar (owners, 25 Dec 2026: "kişi satırı seçsin … bomboş kayıt bir işe yaramıyor"; social.mjs POST
// /api/report, admin.mjs GET /api/admin/reports): the reporter picks which of the person's room lines and direct
// messages the report is about, staff see those apart from the rest, an automatic message is marked as the system's,
// and a report of a person, a room or a family with nothing in it is refused. Fake people only.
//   POSTGRES_PASSWORD=… node --test test/report-picks.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', SANCTION_AUTO_REPORTS: '2' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${JSON.stringify(j)}`);
  return j;
};
const AD = 'Başka uygulama reklamı';
const dm = async (from, to, text) => Number((await ok(call('POST', '/api/messages', { to: to.user.id, text, ref: rnd(10) }, from.session), 'mesaj')).message.id);
/** A message the system sent in someone's name (auto-chat.mjs). */
const auto = async (from, to, text) =>
  Number((await q("INSERT INTO messages (sender, recipient, body, ref, source, template_no) VALUES ($1, $2, $3, $4, 'auto_streamer', 8) RETURNING id", [from.user.id, to.user.id, text, `auto:${rnd(10)}`]))[0].id);
const report = (who, target, body = {}) => call('POST', '/api/report', { type: 'user', id: target.user.id, reason: 'Spam', ...body }, who.session);
const inQueue = async (who, target) => (await ok(call('GET', '/api/admin/reports', null, admin.session), 'kuyruk')).reports.find((r) => r.reporter.id === who.user.id && r.target.id === (target.user?.id ?? target));
const adMutes = (who) => q("SELECT 1 FROM user_sanctions WHERE user_id = $1 AND reason_code = 'advertising'", [who.user.id]);

let admin, a, b, c, owner, room;
/** Another reporter: one person sends at most 10 reports a minute, the refused ones too. */
const reporter = async () => void (a = await signUp('Bildiren'));

describe('şikâyet edilen satırlar', () => {
  test('hazırlık', async () => {
    [admin, a, b, c, owner] = await Promise.all(['Yönetici', 'Bildiren', 'Edilen', 'Üçüncü', 'Oda Sahibi'].map((n) => signUp(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    room = (await ok(call('POST', '/api/rooms', { title: 'Akşam Sohbeti' }, owner.session), 'oda')).room.id;
  });

  test('boş şikâyet geçmez ve kuyruğa girmez; cümle ne yapılacağını söyler', async () => {
    for (const body of [{}, { reason: AD }, { note: 'Oda: Akşam Sohbeti', room }, { note: 'Bire bir görüşme' }, { note: 'kötü' }, { lines: [] }, { messages: [] }]) {
      const [st, j] = await report(a, b, body);
      assert.equal(st, 400, JSON.stringify(body));
      assert.equal(j.code, 'report_empty');
      assert.match(j.error, /ekran görüntüsü/);
    }
    for (const type of ['room', 'family']) {
      const id = type === 'room' ? room : String((await q("INSERT INTO families (name, leader) VALUES ('Deneme Ailesi', $1) RETURNING id", [owner.user.id]))[0].id);
      const send = (extra) => call('POST', '/api/report', { type, id, reason: 'Spam veya reklam', ...extra }, c.session);
      assert.equal((await send({}))[1].code, 'report_empty', type);
      await ok(send({ note: 'Duyuruda başka uygulamaya çağırıyor' }), type);
    }
    assert.equal((await q("SELECT 1 FROM reports WHERE reporter = $1", [a.user.id])).length, 0);
  });

  test('seçilen oda satırı işaretli gelir; yanındaki satırlar da durur', async () => {
    await ok(report(a, b, { reason: 'Taciz veya hakaret', room, lines: [{ text: 'merhaba' }, { text: 'sen sus', picked: true }, { text: 'neyse' }] }), 'şikâyet');
    const r = await inQueue(a, b);
    assert.deepEqual(r.evidence.lines.map((l) => [l.text, l.picked]), [['merhaba', false], ['sen sus', true], ['neyse', false]]);
    assert.equal(r.note, '');
  });

  test('seçilen özel mesaj son 20 dışında da olsa gelir, işaretli; başkasının mesajı seçilemez', async () => {
    await reporter();
    const d = await signUp('Yazan');
    const first = await dm(d, a, 'eski kötü söz');
    for (let i = 0; i < 22; i++) await dm(d, a, `sonraki ${i}`);
    const mine = await dm(a, d, 'yazma bana');
    const other = await dm(d, c, 'başkasına yazdığı');
    await ok(report(a, d, { messages: [first, mine, other] }), 'şikâyet');
    const chat = (await inQueue(a, d)).evidence.chat;
    assert.deepEqual(chat.filter((m) => m.picked).map((m) => m.text), ['eski kötü söz'], 'yalnız onun bana yazdığı');
    assert.ok(!chat.some((m) => m.text === 'başkasına yazdığı'), 'başkasının sohbeti açılmaz');
    assert.equal(chat.length, 21, 'son 20 ve seçilen');
    // Only somebody else's message: nothing of theirs to me, so it is empty.
    const e = await signUp('Yazmayan');
    const theirs = await dm(e, c, 'selam');
    assert.equal((await report(a, e, { messages: [theirs] }))[1].code, 'report_empty');
    for (const bad of ['x', [0], ['1'], Array.from({ length: 11 }, (_, i) => i + 1)]) assert.equal((await report(a, e, { messages: bad }))[0], 400);
  });

  test('sistemin gönderdiği mesaj işaretlidir, tek başına kanıt sayılmaz ve kimseyi susturmaz', async () => {
    await reporter();
    const s = await signUp('Yayıncı');
    const m = await auto(s, a, 'Selam, uygulamayı indir');
    assert.equal((await report(a, s, { reason: AD }))[1].code, 'report_empty');
    assert.equal((await report(a, s, { reason: AD, messages: [m] }))[1].code, 'report_empty');
    await ok(report(a, s, { reason: AD, note: 'Odada sesli reklam yaptı' }), 'açıklamayla');
    assert.deepEqual((await inQueue(a, s)).evidence.chat.map((x) => [x.auto, x.picked]), [[true, false]]);
    // Reported itself (a bubble held down): kept and marked; two people doing so mute nobody.
    const m2 = await auto(s, c, 'Selam, uygulamayı indir');
    for (const [who, id] of [[a, m], [c, m2]]) await ok(call('POST', '/api/report', { type: 'message', id: String(id), reason: AD }, who.session), 'mesaj');
    assert.equal((await inQueue(a, String(m))).target.message.auto, true);
    assert.equal((await q('SELECT 1 FROM user_sanctions WHERE user_id = $1', [s.user.id])).length, 0);
  });

  test('seçilen satır reklamsa uyarı düşer: özel mesaj tek şikâyetle susturur, oda satırı iki kişiyle', async () => {
    await reporter();
    const x = await signUp('Reklamcı Bir');
    const id = await dm(x, a, 'ya sen de katıl aramıza');
    await q("UPDATE messages SET body = 'bizim uygulamayı indir davet kodu' WHERE id = $1", [id]);
    await ok(report(a, x, { reason: AD, messages: [id] }), 'özel mesaj');
    assert.equal((await adMutes(x)).length, 1);
    const [al] = (await ok(call('GET', '/api/admin/ad-alerts', null, admin.session), 'uyarılar')).alerts;
    assert.deepEqual([al.place, al.text], ['dm', 'bizim uygulamayı indir davet kodu']);

    const y = await signUp('Reklamcı İki');
    const lines = [{ text: 'selam' }, { text: 'uygulamayı indir', picked: true }];
    await ok(report(a, y, { reason: AD, room, lines }), 'oda 1');
    assert.equal((await adMutes(y)).length, 0, 'tek kişi yetmez');
    await ok(report(c, y, { reason: AD, room, lines }), 'oda 2');
    assert.equal((await adMutes(y)).length, 1, 'ikinci kişiyle susar');
    // A line that only went along is no accusation.
    const z = await signUp('Reklamsız');
    await ok(report(a, z, { reason: AD, room, lines: [{ text: 'selam', picked: true }, { text: 'uygulamayı indir' }] }), 'seçilmeyen');
    assert.equal((await q('SELECT 1 FROM ad_alerts WHERE sender = $1', [z.user.id])).length, 0);
  });

  test('eski uygulama: odadaki satırları ya da ondan gelen gerçek mesaj varsa geçer; açık şikâyetin tekrarı hep geçer', async () => {
    await reporter();
    const e = await signUp('Eski Hedef');
    await ok(report(a, e, { note: 'Oda: Akşam Sohbeti', room, lines: [{ text: 'bir satır' }] }), 'satırlarla');
    await ok(report(a, e), 'tekrar');
    const f = await signUp('Eski Hedef 2');
    await dm(a, f, 'benim yazdığım');
    assert.equal((await report(a, f))[1].code, 'report_empty', 'yalnız benim yazdığım');
    await dm(f, a, 'onun yazdığı');
    await ok(report(a, f), 'mesajla');
  });
});
