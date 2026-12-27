/// <reference types="node" />
// Uploads on a phone (lib/file-upload.native): a file is never read into memory. Expo's fetch kept a whole body twice
// and a 20 MB song ran Android phones out of memory (Play Console, Dec 2026: ResponseSink.finalize, okio.Segment
// OutOfMemoryError); the document picker copied chosen songs on the main thread (DocumentPickerModule ANR). Here the
// phone's disk is a temp folder (tests/fs-stub-hooks.mjs) and the storage a function that sees what was PUT.
import { register } from 'node:module';
import { after, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'file-upload-'));
const g = globalThis as { __fsRoot?: string; __copies?: string[]; __upload?: (url: string, o: { body: Buffer; httpMethod?: string; headers?: Record<string, string>; uploadType?: number }) => Promise<{ status: number; body?: string }> };
g.__fsRoot = root;
register('./api-stub-hooks.mjs', import.meta.url);
register('./fs-stub-hooks.mjs', import.meta.url);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const up = () => import('@/lib/file-upload.native');
const TARGET = { uploadUrl: 'https://depo.test/music/x.mp3?X-Amz-Signature=abc', method: 'PUT', headers: { 'content-type': 'audio/mpeg', 'content-length': '4096' } };
let puts: { url: string; body: Buffer; httpMethod?: string; headers?: Record<string, string>; uploadType?: number }[] = [];
let answer = { status: 200, body: '' };
beforeEach(() => {
  puts = [];
  answer = { status: 200, body: '' };
  g.__copies = [];
  g.__upload = async (url, o) => (puts.push({ url, ...o }), answer);
});
const cacheFiles = () => (fs.existsSync(path.join(root, 'upload')) ? fs.readdirSync(path.join(root, 'upload')) : []);

describe('telefonda yükleme: dosya belleğe okunmaz', () => {
  test('dosya diskten boyutuyla açılır, depoya olduğu gibi PUT edilir', async () => {
    const { openLocal, sendFile } = await up();
    fs.writeFileSync(path.join(root, 'sarki.mp3'), Buffer.alloc(4096, 3));
    const f = await openLocal(`file://${root}/sarki.mp3`);
    assert.equal(f.size, 4096);
    assert.equal(f.data, undefined, 'baytlar JS belleğine alınmaz');
    assert.deepEqual(await sendFile(f, TARGET), { ok: true, status: 200, refusal: '' });
    assert.equal(puts.length, 1);
    assert.equal(puts[0].url, TARGET.uploadUrl);
    assert.equal(puts[0].httpMethod, 'PUT');
    assert.equal(puts[0].uploadType, 0, 'BINARY_CONTENT: gövde dosyanın kendisi');
    assert.deepEqual(puts[0].headers, TARGET.headers);
    assert.equal(puts[0].body.length, 4096);
    await f.release();
    assert.ok(fs.existsSync(path.join(root, 'sarki.mp3')), 'telefonun kendi dosyası silinmez');
    assert.deepEqual(g.__copies, [], 'file:// kopyalanmaz');
  });

  test('seçicinin content:// dosyası önbelleğe (uzantısıyla) kopyalanır, iş bitince silinir', async () => {
    const { localCopy, openLocal } = await up();
    fs.mkdirSync(path.join(root, 'content', 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'content', 'docs', '42'), Buffer.alloc(1000, 9));
    const c = await localCopy('content://docs/42', 'Gece - Yol.MP3');
    assert.match(c.uri, /\/upload\/[a-z0-9]+-\d+\.mp3$/);
    assert.equal(cacheFiles().length, 1);
    await c.release();
    assert.equal(cacheFiles().length, 0);

    const f = await openLocal('content://docs/42');
    assert.equal(f.size, 1000);
    assert.equal(cacheFiles().length, 1);
    await f.release();
    assert.equal(cacheFiles().length, 0);
  });

  test('okunamayan dosya hata verir, arkada kopya bırakmaz', async () => {
    const { openLocal } = await up();
    await assert.rejects(openLocal('content://docs/yok'));
    await assert.rejects(openLocal(`file://${root}/yok.mp3`));
    assert.equal(cacheFiles().length, 0);
  });

  test('deponun reddi kodunu söyler', async () => {
    const { openLocal, sendFile } = await up();
    fs.writeFileSync(path.join(root, 'a.jpg'), Buffer.alloc(10, 1));
    answer = { status: 403, body: '<Error><Code>AccessDenied</Code></Error>' };
    const f = await openLocal(`file://${root}/a.jpg`);
    assert.deepEqual(await sendFile(f, TARGET), { ok: false, status: 403, refusal: '403 AccessDenied' });
  });
});

describe('ana iş parçacığı ve bellek: kaynak kuralları', () => {
  const src = (f: string) => fs.readFileSync(path.resolve(import.meta.dirname, '../src', f), 'utf8');
  const files = (dir: string): string[] =>
    fs.readdirSync(path.resolve(import.meta.dirname, '../src', dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : []));
  const all = files('.').map((f) => [f, src(f)] as const);

  test('belge seçici dosyaları ana iş parçacığında kopyalamaz', () => {
    for (const [f, s] of all) {
      if (!s.includes('getDocumentAsync(')) continue;
      assert.match(s, /copyToCacheDirectory: false/, f);
      assert.doesNotMatch(s, /copyToCacheDirectory: true/, f);
    }
    assert.match(src('components/room/room-music.tsx'), /keepSong\(f\.uri, f\.name\)/);
  });

  test('yüklemeler lib/file-upload ile gider; dosya yalnız webde belleğe okunur', () => {
    for (const [f, s] of all) {
      if (f.endsWith('lib/api.ts') || f.endsWith('lib/file-upload.ts')) continue;
      assert.doesNotMatch(s, /api\.readFile\(|\.arrayBuffer\(\)/, f);
    }
    for (const f of ['lib/live/profile.ts', 'lib/live/family.ts', 'lib/live/voice-intro.ts']) assert.match(src(f), /sendFile\(file, target\)/, f);
    assert.match(src('lib/live/send-song.ts'), /sendFile\(file, r\)/);
  });
});

describe('telefonda saklanan şarkılar (lib/kept-songs)', () => {
  const songsDir = () => (fs.existsSync(path.join(root, 'songs')) ? fs.readdirSync(path.join(root, 'songs')) : []);
  test('seçilen dosya uygulamanın kendi klasörüne alınır, adıyla bulunur, şarkı silinince gider', async () => {
    const { dropSong, keepSong, keptUri } = await import('@/lib/kept-songs.native');
    fs.mkdirSync(path.join(root, 'content/dosyalar'), { recursive: true });
    fs.writeFileSync(path.join(root, 'content/dosyalar/7'), 'ses');
    const name = await keepSong('content://dosyalar/7', 'Sezen Aksu - Gülümse.MP3');
    assert.match(name, /^[a-z0-9-]+\.mp3$/, 'yalnız adı saklanır: iPhone klasörün yerini her güncellemede değiştirir');
    assert.equal(fs.readFileSync(keptUri(name).replace('file://', ''), 'utf8'), 'ses');
    assert.equal(await (await up()).sizeOf(keptUri(name)), 3);
    await assert.rejects(keepSong('content://dosyalar/yok', 'yok.mp3'));
    assert.deepEqual(songsDir(), [name], 'yarım kalan kopya kalmaz');
    await dropSong(name);
    assert.deepEqual(songsDir(), []);
    await assert.rejects((await up()).sizeOf(keptUri(name)));
  });
});
