// Sahipler, 13 Dec 2026: "cezaya sebep olan satırları da görelim". The contact filter keeps the refused text (at most
// 500 characters) and, in a room's chat, the room (251_refusal_text.sql, core.mjs countRefusal); when 5 refusals in an
// hour start the automatic mute (sanctions.mjs contactStrike) they are copied onto it as evidence, one line each:
// when · where (· Oda <owner's ID>) · kind, then the text. A refusal from before (or from an app that doesn't send the
// text) says so instead of a text. Staff see the lines (GET /api/admin/sanctions/user); the person never does.
//   POSTGRES_PASSWORD=… node --test test/contact-refusal-evidence.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '5', AUTO_MUTE_MINUTES: '60', AUTO_MUTE_WINDOW: '60' });
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, msg = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${msg} ${JSON.stringify(j)}`);
  return j;
};
const refused = async (p) => {
  const [st, j] = await p;
  assert.equal(st, 400, JSON.stringify(j));
  assert.equal(j.code, 'contact_blocked', JSON.stringify(j));
  return j;
};
const appRefusal = (who, body) => ok(call('POST', '/api/contact/refusals', body, who.session));
/** sanctions.mjs NO_REFUSAL_TEXT (that file needs the API's environment to load). */
const NO_REFUSAL_TEXT = '(metin saklanmadı: bu kayıt metin saklanmaya başlamadan önce ya da eski uygulamadan geldi)';
const LINE = /^İletişim filtresi · \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2} · /;

let a, b, c, admin, room, ownerNo;

describe('iletişim filtresi: cezaya sebep olan satırlar', () => {
  test('hazırlık', async () => {
    [a, b, c, admin] = await Promise.all(['A', 'B', 'C', 'Yönetici'].map((n) => signUp(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    room = (await ok(call('POST', '/api/rooms', { title: 'Akşam Sohbeti' }, b.session))).room.id;
    ownerNo = (await q('SELECT public_no FROM users WHERE id = $1', [b.user.id]))[0].public_no;
    assert.ok(ownerNo);
  });

  test('uygulamanın bildirdiği metin ve oda saklanır; bozuk metin ya da oda sayımı bozmaz', async () => {
    for (const body of [
      { category: 'phone', place: 'room.chat', text: 5 },
      { category: 'phone', place: 'room.chat', room: 'oda-1' },
    ]) {
      assert.equal((await appRefusal(c, body)).counted, true, JSON.stringify(body));
    }
    assert.deepEqual(await q('SELECT excerpt, room_id FROM contact_refusals WHERE user_id = $1', [c.user.id]), [
      { excerpt: null, room_id: null },
      { excerpt: null, room_id: null },
    ]);
    await q('DELETE FROM contact_refusals WHERE user_id = $1', [c.user.id]);
    // Text limit: the first 500 characters, trimmed; characters, not UTF-16 units (an emoji is never cut in half).
    await appRefusal(c, { category: 'social', place: 'room.chat', text: `  insta ${'y'.repeat(700)}`, room });
    await appRefusal(c, { category: 'social', place: 'room.chat', text: '😀'.repeat(600) });
    await appRefusal(c, { category: 'social', place: 'room.chat', text: '   ' });
    const rows = await q('SELECT excerpt, room_id FROM contact_refusals WHERE user_id = $1 ORDER BY id', [c.user.id]);
    assert.equal(rows[0].excerpt.length, 500);
    assert.ok(rows[0].excerpt.startsWith('insta yyy'));
    assert.equal(rows[0].room_id, room);
    assert.equal(Array.from(rows[1].excerpt).length, 500);
    assert.equal(rows[1].excerpt, '😀'.repeat(500));
    assert.deepEqual([rows[1].room_id, rows[2].excerpt], [null, null]);
    await q('DELETE FROM contact_refusals WHERE user_id = $1', [c.user.id]);
  });

  test('5 engel → susturma; kanıtta 5 satır: zaman · yer · tür ve metin', async () => {
    // An older refusal, kept without text (before 251, or an older app): it still counts and still shows.
    await q("INSERT INTO contact_refusals (user_id, category, place, created_at) VALUES ($1, 'phone', 'room.chat', now() - interval '10 minutes')", [a.user.id]);
    await refused(call('POST', '/api/messages', { to: b.user.id, text: 'beni ara 0532 123 45 67', ref: `m${Date.now()}` }, a.session));
    await refused(call('PATCH', '/api/me', { bio: 'wp: 0532 123 45 67' }, a.session));
    await appRefusal(a, { category: 'social', place: 'room.chat', text: 'instadan yaz bana: ayse_99', room });
    const last = await appRefusal(a, { category: 'email', place: 'moment.post', text: 'ayse@gmail.com' });
    assert.equal(last.muted, true, JSON.stringify(last));

    const [s] = await q("SELECT id FROM user_sanctions WHERE user_id = $1 AND reason_code = 'contact_sharing'", [a.user.id]);
    const ev = await q('SELECT kind, content, added_by FROM moderation_evidence WHERE sanction_id = $1 ORDER BY id', [s.id]);
    assert.equal(ev.length, 5);
    for (const e of ev) {
      assert.equal(e.kind, 'message');
      assert.equal(e.added_by, null, 'sistem ekler');
      assert.match(e.content, LINE);
    }
    const lines = ev.map((e) => e.content.split('\n'));
    assert.deepEqual(
      lines.map(([h1, ...t]) => [h1.replace(LINE, ''), t.join('\n')]),
      [
        ['Oda sohbeti · Telefon numarası', NO_REFUSAL_TEXT],
        ['Özel mesaj · Telefon numarası', 'beni ara 0532 123 45 67'],
        ['Profil › hakkında · Telefon numarası', 'wp: 0532 123 45 67'],
        [`Oda sohbeti · Oda ${ownerNo} · Sosyal medya`, 'instadan yaz bana: ayse_99'],
        ['An › paylaşım · E-posta', 'ayse@gmail.com'],
      ],
    );
    // No server id in what staff read.
    assert.ok(!ev.some((e) => e.content.includes(room) || e.content.includes(b.user.id)));
  });

  test('yetkili kanıt satırlarını görür; kişinin kendisi görmez', async () => {
    const view = await ok(call('GET', `/api/admin/sanctions/user?id=${a.user.id}`, null, admin.session));
    const s = view.sanctions.find((x) => x.reasonCode === 'contact_sharing');
    assert.equal(s.evidence.length, 5);
    assert.match(s.evidence[3].content, /instadan yaz bana: ayse_99$/);
    assert.equal((await call('GET', `/api/admin/sanctions/user?id=${a.user.id}`, null, c.session))[0], 403);
    const mine = await ok(call('GET', '/api/sanctions/mine', null, a.session));
    assert.ok(!JSON.stringify(mine).includes('ayse_99'), 'kişinin kendi görünümünde kanıt yok');
  });

  test('yalnız susturmayı getiren pencere: susturmadan önceki eski engel kanıta girmez', async () => {
    // A refusal from 2 hours ago is outside the hour.
    await q("INSERT INTO contact_refusals (user_id, category, place, excerpt, created_at) VALUES ($1, 'phone', 'dm', 'eski 0532', now() - interval '2 hours')", [c.user.id]);
    for (let i = 0; i < 4; i++) await appRefusal(c, { category: 'phone', place: 'room.chat', text: `numara ${i}`, room });
    const r = await appRefusal(c, { category: 'phone', place: 'room.chat' });
    assert.equal(r.muted, true, JSON.stringify(r));
    const [s] = await q("SELECT id FROM user_sanctions WHERE user_id = $1 AND reason_code = 'contact_sharing'", [c.user.id]);
    const ev = (await q('SELECT content FROM moderation_evidence WHERE sanction_id = $1 ORDER BY id', [s.id])).map((e) => e.content.split('\n').slice(1).join('\n'));
    assert.deepEqual(ev, ['numara 0', 'numara 1', 'numara 2', 'numara 3', NO_REFUSAL_TEXT]);
  });

  test('hesap silinince engellenen metinler de gider', async () => {
    await ok(call('DELETE', '/api/me', null, c.session));
    assert.equal((await q('SELECT count(*)::int AS n FROM contact_refusals WHERE user_id = $1', [c.user.id]))[0].n, 0);
  });
});
