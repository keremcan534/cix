// Fotoğraf düğmeleri (sahipler, 30 Aralık 2026): a photo can be taken on the spot. The asking and the camera's refusals
// are lib/photo-ask; the photos themselves are components/photo-picker (their order: tests/photo-grid).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { leftPhoto, photoAsk, takePhoto, type CameraPhone } from '@/lib/photo-ask';
import { reportCams, roomCameraOn } from '@/lib/live/room-cams';

const tick = () => new Promise((r) => setTimeout(r, 5));
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('Fotoğraf penceresi', () => {
  // ActionSheet calls onClose first and the button's own work after it (on iPhone once the sheet has gone).
  test('seçim, pencere kapandıktan sonra gelse de ulaşır', async () => {
    const ask = photoAsk(20);
    const answer = ask.open();
    ask.closed();
    await tick();
    ask.choose('camera');
    assert.equal(await answer, 'camera');
  });

  test('vazgeçince boş döner, ekran beklemede kalmaz', async () => {
    const ask = photoAsk(5);
    const answer = ask.open();
    ask.closed();
    assert.equal(await answer, null);
  });

  test('yeniden açılınca eskisi boş döner, eski kapanış yenisini kapatmaz', async () => {
    const ask = photoAsk(10);
    const first = ask.open();
    ask.closed();
    const second = ask.open();
    assert.equal(await first, null);
    await new Promise((r) => setTimeout(r, 25));
    ask.choose('gallery');
    assert.equal(await second, 'gallery');
  });
});

describe('Kamerayla çekme', () => {
  const shot = { canceled: false, assets: [{ uri: 'file:///a.jpg' }] };
  const phone = (p: Partial<CameraPhone<typeof shot.assets[0]>> = {}) => {
    const said: string[] = [];
    const calls: string[] = [];
    const it: CameraPhone<typeof shot.assets[0]> = {
      inUse: () => false,
      allowed: async () => (calls.push('allowed'), true),
      launch: async () => (calls.push('launch'), shot),
      say: (what) => void said.push(what),
      ...p,
    };
    return { it, said, calls };
  };

  test('izin verilince çekilen fotoğraf döner', async () => {
    const { it, said, calls } = phone();
    assert.deepEqual(await takePhoto(it), { uri: 'file:///a.jpg' });
    assert.deepEqual(calls, ['allowed', 'launch']);
    assert.deepEqual(said, []);
  });

  test('izin yoksa kamera açılmaz, nedeni söylenir', async () => {
    const { it, said, calls } = phone({ allowed: async () => false });
    assert.equal(await takePhoto(it), null);
    assert.deepEqual(said, ['denied']);
    assert.deepEqual(calls, []);
  });

  test('görüntülü aramada ya da kamera koltuğunda kameram açıkken ikinci kamera açılmaz', async () => {
    const { it, said, calls } = phone({ inUse: () => true });
    assert.equal(await takePhoto(it), null);
    assert.deepEqual(said, ['inUse']);
    assert.deepEqual(calls, []);
  });

  test('çekmeden dönünce sessizce boş döner', async () => {
    const { it, said } = phone({ launch: async () => ({ canceled: true, assets: null }) });
    assert.equal(await takePhoto(it), null);
    assert.deepEqual(said, []);
  });

  test('kamera açılamazsa ekran çökmez, söylenir', async () => {
    const { it, said } = phone({ launch: async () => Promise.reject(new Error('no camera')) });
    assert.equal(await takePhoto(it), null);
    assert.deepEqual(said, ['failed']);
  });

  test('odada kameram açık mı: yalnız benim görüntüm sayılır', () => {
    const track = { publication: { trackSid: 't' } } as never;
    reportCams(new Map([['baskasi', track]]));
    assert.equal(roomCameraOn(), false);
    reportCams(new Map([['me', track]]));
    assert.equal(roomCameraOn(), true);
    reportCams(new Map());
    assert.equal(roomCameraOn(), false);
  });
});

describe('Yarım kalan fotoğraf (Android kamera açıkken uygulamanın penceresini kapatabilir)', () => {
  test('yalnız gerçek bir fotoğraf geri sunulur', () => {
    const photo = { uri: 'file:///a.jpg', type: 'image' };
    assert.deepEqual(leftPhoto({ canceled: false, assets: [photo] }), photo);
    assert.equal(leftPhoto(null), null);
    assert.equal(leftPhoto({ canceled: true, assets: null }), null);
    assert.equal(leftPhoto({ code: 'E', message: 'x' }), null);
    assert.equal(leftPhoto({ canceled: false, assets: [{ uri: 'file:///a.mp4', type: 'video' }] }), null);
  });
});

describe('Her ekranda', () => {
  const src = (dir: string): string[] =>
    readdirSync(new URL(`../src/${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? src(`${dir}${e.name}/`) : /\.tsx?$/.test(e.name) ? [`src/${dir}${e.name}`] : []));

  test('galeriyi doğrudan açan yalnız bilinen yerlerdir', () => {
    const direct = src('').filter((f) => read(f).includes('launchImageLibraryAsync')).sort();
    assert.deepEqual(direct, [
      'src/app/ajans/basvuru.tsx', // the demo's form only; a live build goes to /ajans
      'src/app/giris/dogrulama.tsx', // face check
      'src/components/line-report-sheet.tsx', // a report's proof is a screenshot
      'src/components/photo-picker.tsx',
      'src/lib/live/rank-media.ts', // a short video or GIF
    ].sort());
  });

  test('açılışta Kamera/Galeri diye iki seçenek sorulmaz: düğme doğrudan fotoğrafları açar', () => {
    const picker = read('src/components/photo-picker.tsx');
    assert.ok(!picker.includes('ActionSheet'));
    const family = read('src/components/family-chat-live.tsx');
    const list = family.slice(family.indexOf('const attachments'), family.indexOf("label: 'Sesli mesaj'"));
    assert.ok(list.includes("label: 'Fotoğraf'") && !list.includes("'Kamera'") && !list.includes("'Galeri'"));
  });

  test('yeni fotoğraf izni istenmez (Google Play): Android 13+ okuma izinleri kapalı kalır', () => {
    const plugin = read('plugins/with-no-media-read.js');
    for (const p of ['READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_VISUAL_USER_SELECTED']) assert.ok(plugin.includes(`'android.permission.${p}'`), p);
    const app = JSON.parse(read('app.json'));
    const media = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-media-library')[1];
    assert.deepEqual(media.granularPermissions, ['audio']);
    // The grid has its own "Daha fazla seç": iPhone doesn't ask by itself at every start.
    assert.equal(media.preventAutomaticLimitedAccessAlert, true);
  });

  test('pencereyi kullanan her ekran onu çizer de', () => {
    for (const f of src('').filter((f) => /= usePhotoPicker\(/.test(read(f)))) {
      const name = /const (\w+) = usePhotoPicker\(/.exec(read(f))?.[1];
      assert.ok(read(f).includes(`${name}.sheet`), f);
    }
  });

  test('telefonun kamera izni yazısı fotoğraf çekmeyi de sayar', () => {
    const app = JSON.parse(read('app.json'));
    const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')[1];
    const native = (l: string) => JSON.parse(read(`i18n/native/${l}.json`)).ios.NSCameraUsageDescription as string;
    assert.equal(plugin.cameraPermission, native('tr'));
    assert.match(native('tr'), /fotoğraf çek/i);
    assert.match(native('en'), /take photos/i);
    assert.match(native('az'), /foto çək/i);
  });

  test('iPhone galeri izni yazısı ızgarayı anlatır, yalnız profil fotoğrafını değil', () => {
    const app = JSON.parse(read('app.json'));
    const native = (l: string) => JSON.parse(read(`i18n/native/${l}.json`)).ios.NSPhotoLibraryUsageDescription as string;
    for (const name of ['expo-image-picker', 'expo-media-library']) {
      const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === name)[1];
      assert.equal(plugin.photosPermission, native('tr'), name);
    }
    assert.match(native('tr'), /son fotoğrafların/i);
    assert.match(native('en'), /recent photos/i);
    assert.match(native('az'), /son şəkil/i);
  });
});
