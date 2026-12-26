// Şikâyet kanıtları (owners, 17 Dec 2026; social.mjs POST /api/report, admin.mjs GET /api/admin/reports): a report
// keeps the reporter's screenshots (up to 3, media kind report), the reported person's last room lines as the
// reporter's phone had them (up to 10) with the room, and a copy of the last 20 direct messages between the two.
// Older apps' reports (none of it) work as before. The copies outlive the messages and their files, and go with
// the report's evidence after REPORT_EVIDENCE_DAYS. Fake people and a stand-in bucket only.
//   POSTGRES_PASSWORD=… node --test test/report-evidence.test.mjs
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const CDN = 'https://cdn.example.com';
// The bucket: the keys it holds; DELETE and list are all this needs (a HEAD answers 400: the upload check lets it be).
const stored = new Set();
const S3_PORT = 19000 + ((process.pid + 610) % 900);
const bucket = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.searchParams.get('X-Amz-Signature')) return res.writeHead(403).end();
  if (req.method === 'DELETE') {
    stored.delete(decodeURIComponent(u.pathname.replace(/^\/media\//, '')));
    return res.writeHead(204).end();
  }
  if (req.method === 'GET' && u.pathname === '/media' && u.searchParams.get('list-type') === '2') {
    const prefix = u.searchParams.get('prefix') ?? '';
    const keys = [...stored].filter((k) => k.startsWith(prefix));
    return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}<IsTruncated>false</IsTruncated></ListBucketResult>`);
  }
  res.writeHead(400).end();
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const h = startApi({
  AUTO_MUTE_REFUSALS: '0',
  SANCTION_AUTO_REPORTS: '99',
  REPORT_EVIDENCE_SWEEP_MS: '200',
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: CDN,
});
const { call, signUp } = h;
const q = async (sql, vals = []) => (await h.sql.query(sql, vals)).rows;
const ok = async (p, what = '') => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${JSON.stringify(j)}`);
  return j;
};
/** A file in the bucket under kind/<owner>/, and its public address. */
const file = (kind, owner) => {
  const key = `${kind}/${owner}/${rnd(8)}.jpg`;
  stored.add(key);
  return { key, url: `${CDN}/${key}` };
};
const settle = async (gone = []) => {
  for (let i = 0; i < 80 && gone.some((k) => stored.has(k)); i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 150));
};
const dm = async (from, to, text) => (await ok(call('POST', '/api/messages', { to: to.user.id, text, ref: rnd(10) }, from.session), 'mesaj')).message;
const report = (who, body) => call('POST', '/api/report', body, who.session);
const queue = async (status = 'open') => (await ok(call('GET', `/api/admin/reports?status=${status}`, null, admin.session), 'kuyruk')).reports;
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();

let admin, a, b, c, owner, room;

describe('şikâyet kanıtları', () => {
  test('hazırlık', async () => {
    [admin, a, b, c, owner] = await Promise.all(['Yönetici', 'Bildiren', 'Şikâyet Edilen', 'Üçüncü', 'Oda Sahibi'].map((n) => signUp(n)));
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
    room = (await ok(call('POST', '/api/rooms', { title: 'Akşam Sohbeti' }, owner.session), 'oda')).room.id;
    // 25 messages between A and B, both ways: only the last 20 are copied.
    for (let i = 1; i <= 25; i++) await dm(i % 2 ? b : a, i % 2 ? a : b, `mesaj ${i}`);
  });

  test('odadan kişi şikâyeti: açıklama, ekran görüntüleri, oda satırları ve son 20 özel mesaj', async () => {
    const shots = [file('report', a.user.id), file('report', a.user.id)];
    // The 24th message (A's) taken back: still copied, marked.
    await q("UPDATE messages SET retracted_at = now() WHERE body = 'mesaj 24' AND sender = $1", [a.user.id]);
    const j = await ok(
      report(a, {
        type: 'user',
        id: b.user.id,
        reason: 'Dolandırıcılık',
        note: 'Para gönder dedi, gönderince engelledi.',
        room,
        photos: shots.map((s) => s.url),
        lines: [
          { text: 'bana jeton at', at: ago(5) },
          { text: 'iban yaz', at: ago(4) },
          { text: 'saat yanlış', at: '1999-01-01T00:00:00Z' },
        ],
      }),
      'şikâyet',
    );
    assert.equal(j.updated, false);
    const [r] = (await queue()).filter((x) => x.target.id === b.user.id);
    assert.equal(r.note, 'Para gönder dedi, gönderince engelledi.');
    assert.equal(r.evidence.room.title, 'Akşam Sohbeti');
    assert.deepEqual(r.evidence.photos, shots.map((s) => s.url));
    assert.deepEqual(r.evidence.lines.map((l) => l.text), ['bana jeton at', 'iban yaz', 'saat yanlış']);
    assert.ok(r.evidence.lines[0].saidAt, 'zamanı olan satır');
    assert.equal(r.evidence.lines[2].saidAt, null, 'yanlış saat bırakılır, satır kalır');
    const chat = r.evidence.chat;
    assert.equal(chat.length, 20, 'son 20 mesaj');
    assert.deepEqual([chat[0].text, chat[19].text], ['mesaj 6', 'mesaj 25'], 'eskiden yeniye');
    assert.deepEqual([chat[19].fromReporter, chat[18].fromReporter], [false, true], 'kim yazdı');
    assert.deepEqual(chat.filter((m) => m.takenBack).map((m) => m.text), ['mesaj 24'], 'geri alınan da kopyalanır, işaretli');
    assert.equal(r.target.line, null, 'tek satırlık eski alan dolmaz');
  });

  test('yanlış kanıt şikâyeti hiç yazmaz', async () => {
    // Their own reporters: 10 reports a minute a person, refusals too.
    const [x, y] = await Promise.all([signUp('Hatalı Bir'), signUp('Hatalı İki')]);
    const before = (await q('SELECT count(*)::int AS n FROM reports')).at(0).n;
    const bad = [
      [{ photos: [1, 2, 3, 4].map(() => file('report', x.user.id).url) }, 'en fazla 3 ekran görüntüsü'],
      [{ photos: [file('report', b.user.id).url] }, 'başkasının dosyası'],
      [{ photos: [file('ticket', x.user.id).url] }, 'başka türden dosya'],
      [{ photos: 'x' }, 'liste değil'],
      [{ lines: Array.from({ length: 11 }, (_, i) => ({ text: `s${i}` })) }, 'en fazla 10 satır'],
      [{ lines: [{ text: '' }] }, 'boş satır'],
      [{ lines: ['düz metin'] }, 'satır nesne değil'],
      [{ room: 'oda-1' }, 'oda kimliği değil'],
    ];
    for (const [extra, what] of bad) {
      const [st] = await report(x, { type: 'user', id: c.user.id, reason: 'Taciz veya hakaret', ...extra });
      assert.equal(st, 400, what);
    }
    // Lines and the room belong to a report of a person.
    assert.equal((await report(y, { type: 'room', id: room, reason: 'Spam veya reklam', lines: [{ text: 'x' }] }))[0], 400, 'odada satır');
    assert.equal((await report(y, { type: 'room', id: room, reason: 'Spam veya reklam', room }))[0], 400, 'oda şikâyetinde oda');
    assert.equal((await q('SELECT count(*)::int AS n FROM reports')).at(0).n, before);
  });

  test('açık şikâyet tekrarı: yeni fotoğraflar ve satırlar eskilerin yerine geçer, yeni mesajlar eklenir', async () => {
    const [prev] = (await queue()).filter((x) => x.target.id === b.user.id);
    const oldKeys = prev.evidence.photos.map((u) => u.slice(CDN.length + 1));
    const shot = file('report', a.user.id);
    await dm(b, a, 'mesaj 26');
    const j = await ok(report(a, { type: 'user', id: b.user.id, reason: 'Dolandırıcılık', photos: [shot.url], lines: [{ text: 'yeni satır' }] }), 'tekrar');
    assert.equal(j.updated, true);
    const [r] = (await queue()).filter((x) => x.target.id === b.user.id);
    assert.equal(r.note, 'Para gönder dedi, gönderince engelledi.', 'not boş gelince eskisi kalır');
    assert.equal(r.evidence.room.title, 'Akşam Sohbeti', 'oda kalır');
    assert.deepEqual(r.evidence.photos, [shot.url]);
    assert.deepEqual(r.evidence.lines.map((l) => l.text), ['yeni satır']);
    assert.equal(r.evidence.chat.length, 21, 'yeni mesaj eklendi, eskiler bir kez');
    assert.equal(r.evidence.chat.at(-1).text, 'mesaj 26');
    await settle(oldKeys);
    assert.deepEqual(oldKeys.map((k) => stored.has(k)), [false, false], 'yerine gelenlerin dosyası gider');
    assert.equal(stored.has(shot.key), true);
    // Without photos or lines a repeat keeps them.
    await ok(report(a, { type: 'user', id: b.user.id, reason: 'Dolandırıcılık' }), 'kanıtsız tekrar');
    const [same] = (await queue()).filter((x) => x.target.id === b.user.id);
    assert.deepEqual([same.evidence.photos, same.evidence.lines.length], [[shot.url], 1]);
  });

  test('yalnız oda adı taşıyan şikâyet artık geçmez; önceden yazılmış olan boş listelerle görünür', async () => {
    const [st, j] = await report(c, { type: 'user', id: a.user.id, reason: 'Sahte profil', note: 'Oda: Akşam Sohbeti' });
    assert.deepEqual([st, j.code], [400, 'report_empty']);
    await q("INSERT INTO reports (reporter, target_type, target_id, reason, note) VALUES ($1, 'user', $2, 'Sahte profil', 'Oda: Akşam Sohbeti')", [c.user.id, a.user.id]);
    const [r] = (await queue()).filter((x) => x.reporter.id === c.user.id && x.target.id === a.user.id);
    assert.deepEqual(r.evidence, { room: null, photos: [], lines: [], chat: [] });
    assert.equal(r.note, 'Oda: Akşam Sohbeti');
  });

  test('mesaj şikâyeti: gönderenle aradaki son mesajlar da kopyalanır; kendini şikâyet eden kopya almaz', async () => {
    await dm(a, c, 'selam');
    const m = await dm(c, a, 'bana kodunu söyle');
    await ok(report(a, { type: 'message', id: String(m.id), reason: 'Dolandırıcılık' }), 'mesaj şikâyeti');
    const [r] = (await queue()).filter((x) => x.target.type === 'message' && x.target.id === String(m.id));
    assert.equal(r.target.message.text, 'bana kodunu söyle');
    assert.deepEqual(r.evidence.chat.map((x) => [x.text, x.fromReporter]), [['selam', true], ['bana kodunu söyle', false]]);
    // A message sent to someone else: no copy, no chat.
    const other = await dm(c, b, 'başkasına');
    await ok(report(a, { type: 'message', id: String(other.id), reason: 'Spam' }), 'başkasının mesajı');
    const [r2] = (await queue()).filter((x) => x.target.id === String(other.id));
    assert.deepEqual([r2.target.message, r2.evidence.chat], [null, []]);
  });

  test('kopyalar mesajlardan ve hesaptan uzun yaşar; şikâyet kapanıp süresi dolunca dosyalarıyla gider', async () => {
    const d = await signUp('Silinecek');
    const photo = file('dm', d.user.id);
    await dm(d, a, 'merhaba');
    await q("INSERT INTO messages (sender, recipient, body, ref, image_url) VALUES ($1, $2, '📷 Fotoğraf', $3, $4)", [d.user.id, a.user.id, rnd(10), photo.url]);
    const shot = file('report', a.user.id);
    await ok(report(a, { type: 'user', id: d.user.id, reason: 'Taciz veya hakaret', note: 'Fotoğrafla tehdit etti.', photos: [shot.url] }), 'şikâyet');
    const [r] = (await queue()).filter((x) => x.target.id === d.user.id);
    assert.deepEqual(r.evidence.chat.map((x) => x.imageUrl), [null, photo.url]);

    await ok(call('DELETE', '/api/me', null, d.session), 'hesabı sil');
    await settle();
    assert.equal((await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1', [d.user.id])).at(0).n, 0, 'mesajlar gitti');
    assert.equal(stored.has(photo.key), true, 'kopyanın fotoğrafı kalır');
    const [still] = (await queue()).filter((x) => x.target.id === d.user.id);
    assert.equal(still.evidence.chat.length, 2, 'kopya kalır');

    await ok(call('POST', '/api/admin/reports/handle', { id: r.id, status: 'dismissed' }, admin.session), 'kapat');
    await settle();
    assert.equal((await q('SELECT count(*)::int AS n FROM report_chats WHERE report_id = $1', [r.id])).at(0).n, 2, 'kapanınca hemen gitmez');
    await q("UPDATE reports SET handled_at = now() - interval '181 days' WHERE id = $1", [r.id]);
    await settle([photo.key, shot.key]);
    const left = (await q('SELECT (SELECT count(*) FROM report_chats WHERE report_id = $1)::int AS c, (SELECT count(*) FROM report_photos WHERE report_id = $1)::int AS p', [r.id])).at(0);
    assert.deepEqual(left, { c: 0, p: 0 });
    assert.deepEqual([stored.has(photo.key), stored.has(shot.key)], [false, false], 'dosyalar da gider');
    // The open report's evidence stays.
    const [open] = (await queue()).filter((x) => x.target.id === b.user.id);
    assert.equal(open.evidence.photos.length, 1);
  });
});
