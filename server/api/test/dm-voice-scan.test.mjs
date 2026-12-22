// Sesli mesaj taraması (owners, 18 Dec 2026; dm-voice-scan.mjs) against a real Postgres, a stand-in bucket and a
// stand-in OpenAI: a voice message whose words share a phone number is refused as a typed one is (contact_blocked,
// counted at 'dm.voice', its file gone, nothing stored); clean words go through; with the service down or slow the
// message goes through and the later scan takes it back for both sides when the words share a number.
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
// A port the system says is free: one picked from the pid can be taken by another test (GitHub, 20 Dec 2026).
await new Promise((r) => bucket.listen(0, '127.0.0.1', r));
const S3_PORT = bucket.address().port;
after(() => bucket.close());

// --- OpenAI's speech-to-text, stood in: answers what `heard` says, or fails / stays silent as `mode` says. ---
let mode = 'ok';
let heard = 'merhaba nasılsın';
const calls = [];
const ai = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('latin1');
    calls.push({ path: req.url, auth: req.headers.authorization, model: /name="model"\r\n\r\n([^\r]+)/.exec(body)?.[1], language: /name="language"\r\n\r\n([^\r]+)/.exec(body)?.[1], file: body.includes('filename="voice.m4a"') });
    if (mode === 'down') return res.writeHead(503).end('{}');
    if (mode === 'slow') return setTimeout(() => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text: heard })), 2000);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text: heard }));
  });
});
await new Promise((r) => ai.listen(0, '127.0.0.1', r));
const AI_PORT = ai.address().port;
after(() => ai.close());

const h = startApi({
  AUTO_MUTE_REFUSALS: '0',
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_BUCKET: 'media',
  S3_KEY: 'testkey',
  S3_SECRET: 'testsecret',
  S3_PUBLIC_URL: CDN,
  UPLOAD_VERIFY: '1',
  OPENAI_API_KEY: 'sk-test-not-a-key',
  OPENAI_TRANSCRIBE_URL: `http://127.0.0.1:${AI_PORT}/v1/audio/transcriptions`,
  DM_VOICE_SCAN_TIMEOUT_MS: '400',
  VOICE_SCAN_SWEEP_MS: '200',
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

const waitFor = async (what, check) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(what);
};
const refusalsOf = async (who, place) => (await q('SELECT category, excerpt FROM contact_refusals WHERE user_id = $1 AND place = $2', [who.user.id, place])).rows;

describe('Sesli mesaj taraması', () => {
  test('numara söyleyen kayıt yazılı mesaj gibi reddedilir: sayılır, dosyası gider, saklanmaz', async () => {
    const [a, b] = await Promise.all([signUp('Tarama A'), signUp('Tarama B')]);
    await friends(a, b);
    mode = 'ok';
    heard = 'numaram sıfır beş yüz otuz iki yüz yirmi üç kırk beş altmış yedi, ara beni';
    const r = rec(a);
    const before = calls.length;
    const j = await refused(send(a.session, b.user.id, { voice: r.url }), 400, null, 'numara');
    assert.equal(j.code, 'contact_blocked');
    assert.equal(j.field, 'voice');
    const typed = await refused(send(a.session, b.user.id, { text: 'numaram 0532 123 45 67' }), 400, null, 'yazılı');
    assert.equal(j.error, typed.error, 'yazılı mesajla aynı söz (eski uygulama da gösterir)');
    const sent = calls.slice(before)[0];
    assert.equal(sent.path, '/v1/audio/transcriptions');
    assert.equal(sent.auth, 'Bearer sk-test-not-a-key');
    assert.equal(sent.model, 'gpt-4o-mini-transcribe');
    assert.equal(sent.language, 'tr');
    assert.ok(sent.file, 'kayıt m4a olarak gider');
    const rows = await refusalsOf(a, 'dm.voice');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].category, 'phone');
    assert.match(rows[0].excerpt, /sıfır beş/);
    await settle([r.key]);
    assert.equal(stored.has(r.key), false, 'kaydın dosyası gitti');
    assert.equal((await q('SELECT count(*)::int AS n FROM messages WHERE sender = $1', [a.user.id])).rows[0].n, 0, 'saklanmadı');
  });

  test('temiz söz gider, sonra taranmaz; Coins Bank numarasını söyleyebilir', async () => {
    const [a, b, bank] = await Promise.all([signUp('Temiz A'), signUp('Temiz B'), signUp('Temiz Banka')]);
    await friends(a, b);
    await friends(bank, b);
    mode = 'ok';
    heard = 'akşam odada görüşürüz';
    const m = (await ok(send(a.session, b.user.id, { voice: rec(a).url }), 'temiz')).message;
    assert.equal(m.voice.ms, 5000);
    assert.equal((await q('SELECT voice_scan_due FROM messages WHERE id = $1', [m.id])).rows[0].voice_scan_due, null);
    await q("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank.user.id]);
    heard = 'beni ara 0532 123 45 67';
    await ok(send(bank.session, b.user.id, { voice: rec(bank).url }), 'Coins Bank numarası');
  });

  test('numara istemek de reddedilir: sesli ve yazılı; Coins Bank’tan istenebilir (19 Ara 2026)', async () => {
    const [a, b, bank] = await Promise.all([signUp('İsteyen A'), signUp('İsteyen B'), signUp('İsteyen Banka')]);
    await friends(a, b);
    await friends(a, bank);
    await q("UPDATE users SET role = 'coins_bank' WHERE id = $1", [bank.user.id]);
    mode = 'ok';
    heard = 'Telefon numaranı alabilir miyim?';
    await refused(send(a.session, b.user.id, { voice: rec(a).url }), 400, /telefon numarası/, 'sesli');
    await refused(send(a.session, b.user.id, { text: 'numaranı yazsana' }), 400, /telefon numarası/, 'yazılı');
    await ok(send(a.session, bank.user.id, { voice: rec(a).url }), 'Coins Bank’a sesli');
    await ok(send(a.session, bank.user.id, { text: 'telefon numaranı yazar mısın' }), 'Coins Bank’a yazılı');
  });

  test('servis düşük ya da yavaş: mesaj gider, sonra taranır; numara çıkarsa iki taraftan geri alınır', async () => {
    const [a, b] = await Promise.all([signUp('Sonra A'), signUp('Sonra B')]);
    await friends(a, b);
    heard = 'instagram hesabım ayse.kara.34 oradan yaz';
    mode = 'slow';
    const t0 = Date.now();
    const slow = (await ok(send(a.session, b.user.id, { voice: rec(a).url }), 'yavaş servis')).message;
    assert.ok(Date.now() - t0 < 1900, 'sohbet servisin yanıtını beklemedi');
    mode = 'down';
    const down = (await ok(send(a.session, b.user.id, { voice: rec(a).url }), 'servis düştü')).message;
    const due = (await q('SELECT id, voice_scan_due IS NOT NULL AS due FROM messages WHERE id = ANY($1::bigint[]) ORDER BY id', [[slow.id, down.id]])).rows;
    assert.deepEqual(due.map((x) => x.due), [true, true], 'ikisi de sonra taranacak');
    // Down: the next tries wait longer; the message stays.
    // Both: a try still going when they are asked for below would put its message off by a minute again.
    await waitFor('başarısız deneme sayıldı', async () => (await q('SELECT count(*)::int AS n FROM messages WHERE id = ANY($1::bigint[]) AND voice_scan_tries > 0', [[slow.id, down.id]])).rows[0].n === 2);
    assert.equal((await thread(b.session, a.user.id)).find((x) => x.id === down.id).retracted, undefined);
    // Back up: the later scan hears the account and takes both back.
    mode = 'ok';
    await q('UPDATE messages SET voice_scan_due = now() WHERE id = ANY($1::bigint[])', [[slow.id, down.id]]);
    await waitFor('sonraki tarama geri aldı', async () => (await q('SELECT count(*)::int AS n FROM messages WHERE id = ANY($1::bigint[]) AND retracted_at IS NOT NULL AND voice_scan_due IS NULL', [[slow.id, down.id]])).rows[0].n === 2);
    for (const s of [a.session, b.session]) {
      const seen = (await thread(s, s === a.session ? b.user.id : a.user.id)).filter((x) => [slow.id, down.id].includes(x.id));
      assert.deepEqual(seen.map((x) => [x.retracted, x.voice, x.text]), [['unsent', undefined, 'Bu mesaj geri alındı'], ['unsent', undefined, 'Bu mesaj geri alındı']]);
    }
    const rows = await refusalsOf(a, 'dm.voice');
    assert.equal(rows.length, 2, 'ikisi de ret olarak sayıldı');
    assert.match(rows[0].excerpt, /instagram/);
  });

  test('temiz çıkan sonraki tarama mesajı bırakır; yetkili durumu görür, anahtar hiç dönmez', async () => {
    const [a, b, staff] = await Promise.all([signUp('Bırak A'), signUp('Bırak B'), signUp('Tarama Yetkili')]);
    await friends(a, b);
    mode = 'down';
    const m = (await ok(send(a.session, b.user.id, { voice: rec(a).url }), 'servis düştü')).message;
    await waitFor('başarısız deneme sayıldı', async () => (await q('SELECT voice_scan_tries FROM messages WHERE id = $1', [m.id])).rows[0].voice_scan_tries > 0);
    mode = 'ok';
    heard = 'yarın görüşürüz';
    await q('UPDATE messages SET voice_scan_due = now() WHERE id = $1', [m.id]);
    await waitFor('temiz tarandı', async () => (await q('SELECT voice_scan_due FROM messages WHERE id = $1', [m.id])).rows[0].voice_scan_due === null);
    assert.equal((await q('SELECT retracted_at FROM messages WHERE id = $1', [m.id])).rows[0].retracted_at, null);
    await refused(call('GET', '/api/admin/dm-voice-scan', null, a.session), 403, null, 'kullanıcı göremez');
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [staff.user.id]);
    const st = await ok(call('GET', '/api/admin/dm-voice-scan', null, staff.session), 'durum');
    assert.equal(st.on, true);
    assert.equal(st.key, true);
    assert.equal(st.ready, true);
    assert.equal(st.model, 'gpt-4o-mini-transcribe');
    assert.ok(st.sinceStart.scanned > 0 && st.sinceStart.takenBack >= 2);
    assert.ok(!JSON.stringify(st).includes('sk-test'), 'anahtar dönmez');
  });

  test('tarama kapalıyken servis çağrılmaz, mesaj gider', async () => {
    const [a, b, adm] = await Promise.all([signUp('Kapalı A'), signUp('Kapalı B'), signUp('Kapalı Yönetici')]);
    await friends(a, b);
    await q("UPDATE users SET role = 'admin' WHERE id = $1", [adm.user.id]);
    const view = await ok(call('GET', '/api/admin/live-settings', null, adm.session), 'ayarlar');
    await ok(call('POST', '/api/admin/live-settings', { changes: { dm_voice_scan_on: 0 }, reason: 'Tarama testi', baseV: view.v, confirm: true }, adm.session), 'kapat');
    mode = 'ok';
    heard = 'numaram 0532 123 45 67';
    const before = calls.length;
    await ok(send(a.session, b.user.id, { voice: rec(a).url }), 'tarama kapalı');
    assert.equal(calls.length, before, 'servis çağrılmadı');
    const v2 = await ok(call('GET', '/api/admin/live-settings', null, adm.session), 'ayarlar');
    await ok(call('POST', '/api/admin/live-settings', { changes: { dm_voice_scan_on: null }, reason: 'Tarama testi', baseV: v2.v, confirm: true }, adm.session), 'geri aç');
  });
});
