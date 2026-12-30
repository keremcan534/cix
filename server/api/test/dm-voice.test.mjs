// Sesli mesaj in direct messages (owners, 17 Dec 2026; messages.mjs, migration 289) against a real Postgres and a
// stand-in bucket: a recording of 1 s to dm_voice_seconds is read back and sent as a message (voice { url, ms }, older
// apps a line of text, the list "🎤 Sesli mesaj"); a wrong file, one in someone else's folder, one too short or too
// long is refused and its file goes; the switch off refuses new ones; block, message price, Geri al and the report
// (staff listen to the copy) work as for a typed message.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { rnd, startApi } from './harness.mjs';

const CDN = 'https://cdn.example.com';
// messages.mjs VOICE_TEXT, OLD_APP_VOICE_TEXT (not imported: it reads the server's settings as it loads).
const VOICE_TEXT = '🎤 Sesli mesaj';
const OLD_APP_VOICE_TEXT = '🎤 Sesli mesaj — dinlemek için uygulamayı güncelle';
/** The bucket: key → { body, type }. Signed requests only. */
const stored = new Map();
const S3_PORT = 14000 + (process.pid % 900);
const bucket = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.searchParams.get('X-Amz-Signature')) return res.writeHead(403).end();
  if (req.method === 'GET' && u.pathname === '/media' && u.searchParams.get('list-type') === '2') {
    const keys = [...stored.keys()].filter((k) => k.startsWith(u.searchParams.get('prefix') ?? ''));
    return res.writeHead(200).end(`<?xml version="1.0"?><ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}<IsTruncated>false</IsTruncated></ListBucketResult>`);
  }
  const key = decodeURIComponent(u.pathname.replace(/^\/media\//, ''));
  const f = stored.get(key);
  if (req.method === 'DELETE') return stored.delete(key), res.writeHead(204).end();
  if (!f) return res.writeHead(404).end();
  const head = { 'content-length': String(f.body.length), 'content-type': f.type };
  if (req.method === 'HEAD') return res.writeHead(200, head).end();
  if (req.method === 'GET') return res.writeHead(200, head).end(f.body);
  res.writeHead(400).end();
});
bucket.listen(S3_PORT, '127.0.0.1');
after(() => bucket.close());

const h = startApi({
  AUTO_MUTE_REFUSALS: '0',
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: CDN,
  UPLOAD_VERIFY: '1',
});
const { call, signUp } = h;
const q = (s, p) => h.sql.query(s, p);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const refused = async (p, status, match, what) => {
  const [st, j] = await p;
  assert.equal(st, status, `${what}: ${st} ${j.error}`);
  if (match) assert.match(j.error, match, what);
  return j;
};
const settle = async (gone) => {
  for (let i = 0; i < 60 && gone.some((k) => stored.has(k)); i++) await new Promise((r) => setTimeout(r, 50));
};

// --- A recording as a phone's recorder writes it: ftyp, the sound (mdat), then moov › mvhd (length) and a track. ---
const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const mvhd = (ms) => {
  const b = Buffer.alloc(100);
  b.writeUInt32BE(1000, 12);
  b.writeUInt32BE(ms, 16);
  return box('mvhd', b);
};
const hdlr = (kind) => {
  const b = Buffer.alloc(24);
  b.write(kind, 8, 'latin1');
  return box('hdlr', b);
};
const m4a = ({ ms = 5000, tracks = ['soun'] } = {}) =>
  Buffer.concat([box('ftyp', Buffer.from('M4A \0\0\0\0M4A mp42isom', 'latin1')), box('mdat', Buffer.alloc(400)), box('moov', mvhd(ms), ...tracks.map((t) => box('trak', box('mdia', hdlr(t)))))]);
/** A recording put in `owner`'s chat voice folder, and its public address. */
const rec = (owner, body = m4a()) => {
  const key = `dmvoice/${owner.user.id}/${rnd(8)}.m4a`;
  stored.set(key, { body, type: 'audio/mp4' });
  return { key, url: `${CDN}/${key}` };
};
const send = (s, to, body) => call('POST', '/api/messages', { to, ref: rnd(6), ...body }, s);
const thread = async (s, other) => (await ok(call('GET', `/api/messages?with=${other}`, null, s), 'konuşma')).messages;
const friends = (a, b) => q('INSERT INTO follows (follower, followee) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING', [a.user.id, b.user.id]);
/** The file part of an address (stored `https://cdn…/dmvoice/…` or the phone's `/api/media/f/dmvoice/…`). */
const keyPart = (url) => url.slice(url.indexOf('dmvoice/'));

let admin;
async function setLive(changes) {
  if (!admin) {
    admin = await signUp('Sesli Yönetici');
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [admin.user.id]);
  }
  const view = await ok(call('GET', '/api/admin/live-settings', null, admin.session), 'ayarlar');
  return ok(call('POST', '/api/admin/live-settings', { changes, reason: 'Sesli mesaj testi', baseV: view.v, confirm: true }, admin.session), 'ayar kaydı');
}

describe('Sesli mesaj', () => {
  test('gönderilir: yeni uygulama sesi, eskisi bir satır, liste "🎤 Sesli mesaj" görür; sohbet ayarı söyler', async () => {
    const [a, b] = await Promise.all([signUp('Sesli A'), signUp('Sesli B')]);
    await friends(a, b);
    const pair = await ok(call('GET', `/api/one-on-one?with=${b.user.id}`, null, a.session), 'birebir');
    assert.deepEqual(pair.pair.voice, { open: true, seconds: 60 });
    const r = rec(a, m4a({ ms: 7300 }));
    const m = (await ok(send(a.session, b.user.id, { voice: r.url, text: 'yok sayılır' }), 'sesli')).message;
    assert.equal(keyPart(m.voice.url), r.key);
    assert.equal(m.voice.ms, 7300);
    assert.equal(m.text, OLD_APP_VOICE_TEXT, 'eski uygulama ne olduğunu ve güncellemeyi okur');
    assert.equal(m.image, null);
    const seen = (await thread(b.session, a.user.id)).find((x) => x.id === m.id);
    assert.equal(keyPart(seen.voice.url), r.key);
    assert.equal((await q('SELECT body, voice_ms FROM messages WHERE id = $1', [m.id])).rows[0].body, VOICE_TEXT);
    const conv = (await ok(call('GET', '/api/conversations', null, b.session), 'liste')).conversations.find((c) => c.user.id === a.user.id);
    assert.equal(conv.last.voice.ms, 7300);
    // A reply quotes it in words.
    const reply = (await ok(send(b.session, a.user.id, { text: 'Sesini duydum', replyTo: m.id }), 'yanıt')).message;
    assert.equal(reply.replyTo.text, VOICE_TEXT);
  });

  test('sesli mesaj sıcaklığa yazılan mesaj kadar işler, günün 30. mesajından sonra da', async () => {
    const [a, b, c, d] = await Promise.all([signUp('Isı A'), signUp('Isı B'), signUp('Isı C'), signUp('Isı D')]);
    await Promise.all([friends(a, b), friends(c, d)]);
    const points = async (x, y) => (await ok(call('GET', `/api/one-on-one?with=${y.user.id}`, null, x.session), 'ikili')).pair.heart.points;
    await ok(send(a.session, b.user.id, { voice: rec(a).url }), 'sesli');
    await ok(send(c.session, d.user.id, { text: 'Merhaba' }), 'yazılı');
    assert.deepEqual([await points(a, b), await points(c, d)], [2, 2]);
    // A long day: 40 messages before it, then one more voice message still counts (owner, 30 Dec 2026).
    await q("INSERT INTO messages (sender, recipient, body, ref) SELECT $1, $2, 'Selam', md5(random()::text) FROM generate_series(1, 40)", [a.user.id, b.user.id]);
    const before = await points(a, b);
    await ok(send(b.session, a.user.id, { voice: rec(b).url }), 'gün dolunca sesli');
    assert.deepEqual([before, await points(a, b)], [82, 84]);
  });

  test('yanlış dosya, başkasının klasörü, çok kısa ve çok uzun reddedilir; dosyası gider', async () => {
    const [a, b] = await Promise.all([signUp('Red A'), signUp('Red B')]);
    await friends(a, b);
    await refused(send(a.session, b.user.id, { voice: rec(b).url }), 400, /Geçersiz ses kaydı/, 'başkasının klasörü');
    await refused(send(a.session, b.user.id, { voice: `${CDN}/dm/${a.user.id}/${rnd(6)}.jpg` }), 400, /Geçersiz ses kaydı/, 'fotoğraf klasörü');
    const short = rec(a, m4a({ ms: 600 }));
    await refused(send(a.session, b.user.id, { voice: short.url }), 400, /yarıda kesti/, 'kısa');
    const video = rec(a, m4a({ tracks: ['soun', 'vide'] }));
    await refused(send(a.session, b.user.id, { voice: video.url }), 400, /ses kaydı değil/, 'görüntülü dosya');
    const long = rec(a, m4a({ ms: 61_000 }));
    await refused(send(a.session, b.user.id, { voice: long.url }), 400, /en çok 60 saniye/, 'uzun');
    await settle([short.key, video.key, long.key]);
    assert.deepEqual([short.key, video.key, long.key].map((k) => stored.has(k)), [false, false, false], 'reddedilenin dosyası gitti');
    await refused(send(a.session, b.user.id, { voice: rec(a).url, image: `${CDN}/dm/${a.user.id}/${rnd(6)}.jpg` }), 400, null, 'fotoğrafla birlikte');
    assert.equal((await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1', [a.user.id])).rows[0].n, 0, 'hiçbiri saklanmadı');
  });

  test('panel: süre sınırı ve kapatma; kapalıyken yenisi gitmez, gönderilmiş olan durur', async () => {
    const [a, b] = await Promise.all([signUp('Panel A'), signUp('Panel B')]);
    await friends(a, b);
    const before = (await ok(send(a.session, b.user.id, { voice: rec(a, m4a({ ms: 20_000 })).url }), 'önce')).message;
    await setLive({ dm_voice_seconds: 10 });
    await refused(send(a.session, b.user.id, { voice: rec(a, m4a({ ms: 20_000 })).url }), 400, /en çok 10 saniye/, 'yeni sınır');
    await setLive({ dm_voice_on: 0 });
    const off = await refused(send(a.session, b.user.id, { voice: rec(a).url }), 403, /kapalı/, 'kapalı');
    assert.equal(off.code, 'voice_off');
    assert.deepEqual((await ok(call('GET', `/api/one-on-one?with=${b.user.id}`, null, a.session), 'birebir')).pair.voice, { open: false, seconds: 10 });
    assert.ok((await thread(b.session, a.user.id)).find((x) => x.id === before.id).voice, 'gönderilmiş olan dinlenir');
    await setLive({ dm_voice_on: null, dm_voice_seconds: null });
  });

  test('engel ve mesaj ücreti yazılı mesajdaki gibi', async () => {
    const [a, b] = await Promise.all([signUp('Engel A'), signUp('Engel B')]);
    await friends(a, b);
    await ok(call('POST', '/api/block', { to: b.user.id }, a.session), 'engelle');
    await refused(send(b.session, a.user.id, { voice: rec(b).url }), 403, null, 'engelliye');

    // A man writing to a streamer he doesn't follow each other with pays the message price.
    const s = await signUp('Sesli Yayıncı');
    await q("UPDATE users SET gender = 'Kadın' WHERE id = $1", [s.user.id]);
    const [ag] = (await q("INSERT INTO agencies (code, name, level, status) VALUES ($1, $2, 1, 'approved') RETURNING id", [`V${rnd(4).toUpperCase().slice(0, 7)}`, `Ses ${rnd(3)}`])).rows;
    await q("INSERT INTO agency_streamers (streamer_id, agency_id, method) VALUES ($1, $2, 'admin')", [s.user.id, ag.id]);
    const man = await signUp('Ücretli Sesli');
    await h.credit(man.user.id, 500);
    const j = await ok(send(man.session, s.user.id, { voice: rec(man).url }), 'ücretli sesli');
    assert.ok(j.price > 0, 'mesaj ücreti alındı');
    assert.equal(j.coins, 500 - j.price);
    assert.ok(j.message.voice);
  });

  test('geri alınır (dosyası artık açılmaz); şikâyet edilen sesi yönetim dinler, geri alınsa da', async () => {
    const [a, b, c] = await Promise.all([signUp('Geri Sesli A'), signUp('Geri Sesli B'), signUp('Geri Sesli C')]);
    await friends(a, b);
    await friends(a, c);
    const r1 = rec(a);
    const m = (await ok(send(a.session, b.user.id, { voice: r1.url }), 'sesli')).message;
    assert.equal((await fetch(`${h.base}/api/media/f/${r1.key}`)).status, 200, 'dosya açılır');
    const back = (await ok(call('POST', '/api/messages/unsend', { id: m.id }, a.session), 'geri al')).message;
    assert.deepEqual([back.retracted, back.voice, back.text], ['unsent', undefined, 'Bu mesaj geri alındı']);
    assert.equal((await thread(b.session, a.user.id)).find((x) => x.id === m.id).voice, undefined);
    assert.equal((await fetch(`${h.base}/api/media/f/${r1.key}`)).status, 404, 'geri alınanın dosyası açılmaz');

    // Reported by its recipient: the copy keeps the recording, staff hear it even after it was taken back.
    const r2 = rec(a, m4a({ ms: 4200 }));
    const bad = (await ok(send(a.session, c.user.id, { voice: r2.url }), 'kötü sesli')).message;
    await ok(call('POST', '/api/report', { type: 'message', id: String(bad.id), reason: 'Taciz veya hakaret' }, c.session), 'şikâyet');
    await ok(call('POST', '/api/messages/unsend', { id: bad.id }, a.session), 'geri al');
    if (!admin) await setLive({});
    const rep = (await ok(call('GET', '/api/admin/reports', null, admin.session), 'kuyruk')).reports.find((x) => x.target.type === 'message' && x.target.id === String(bad.id));
    assert.equal(keyPart(rep.target.message.voice.url), r2.key);
    assert.equal(rep.target.message.voice.ms, 4200);
    assert.equal(rep.target.message.gone, true);
    assert.equal((await fetch(`${h.base}/api/media/f/${r2.key}`)).status, 200, 'şikâyetteki kopya için dosya açılır');
  });
});
