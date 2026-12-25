/// <reference types="node" />
// Hızlı yükleme (docs/HIZLI_YUKLEME.md): a long shelf drawn a piece at a time, the gift icons fetched ahead, the
// catalog's copy in rows the phone can read, the pictures' room on the phone, the emoji panel's still pictures.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

import type { Gift } from '@/data/mock';
import { fetchIcons, iconOrder } from '@/lib/gift-icons';
import { CHUNK, readLong, saveLong, type Store } from '@/lib/live/catalog-store';
import { gridRows, rowsInView } from '@/lib/shelf-rows';

const APP = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(APP, f), 'utf8');

describe('Çarşı: yalnız ekrana yakın satırlar çizilir', () => {
  test('ikişerli satırlar; olay değişince yeni satır ve başlık; sırası ve yeri korunur', () => {
    const id = (x: { id: string }) => x.id;
    const five = ['a', 'b', 'c', 'd', 'e'].map((x) => ({ id: x }));
    assert.deepEqual(gridRows(five, id).map((r) => ('head' in r ? r.head : r.items.map((x) => `${x.item.id}${x.at}`))), [['a0', 'b1'], ['c2', 'd3'], ['e4']]);
    const season = [['a', 'Koç'], ['b', 'Koç'], ['c', 'Koç'], ['d', 'Yılbaşı'], ['e', 'Yılbaşı']].map(([x, s]) => ({ id: x, s }));
    const rows = gridRows(season, id, (x) => ({ key: x.s, name: x.s }));
    assert.deepEqual(rows.map((r) => ('head' in r ? r.head : r.items.map((x) => x.item.id))), ['Koç', ['a', 'b'], ['c'], 'Yılbaşı', ['d', 'e']]);
    assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
    assert.deepEqual(gridRows([], id), []);
  });

  test('ekranda olmayan satır durur; liste konuşana kadar hepsi görünür sayılır', () => {
    const seen = rowsInView();
    let told = 0;
    const off = seen.subscribe(() => told++);
    assert.ok(seen.has('a'));
    seen.set(['b']);
    assert.deepEqual([seen.has('a'), seen.has('b'), told], [false, true, 1]);
    off();
    seen.set([]);
    assert.equal(told, 1);
  });

  test('ekran FlatList ile çizilir, her satır kendi görünürlüğüyle', () => {
    const src = read('src/app/magaza.tsx');
    assert.match(src, /<FlatList\s/);
    assert.doesNotMatch(src, /<ScrollView/);
    assert.match(src, /onViewableItemsChanged=\{onSeen\}/);
    assert.match(src, /<SeenRow id=\{row\.key\} seen=\{seen\}>/);
  });
});

describe('hediye simgeleri önden iner', () => {
  const gift = (id: string, cat: string) => ({ id, cat }) as unknown as Gift;
  test('önce her rafın başı, sonra kalanı; adresi olmayan ve tekrar eden atlanır; sayısı sınırlı', () => {
    const list = [...Array.from({ length: 20 }, (_, i) => gift(`a${i}`, 'hot')), ...Array.from({ length: 14 }, (_, i) => gift(`b${i}`, 'love')), gift('yerli', 'hot')];
    const urls = iconOrder(list, (id) => (id === 'yerli' ? undefined : `u/${id === 'b1' ? 'b0' : id}`));
    assert.deepEqual(urls.slice(10, 14), ['u/a10', 'u/a11', 'u/b0', 'u/b2']);
    assert.equal(urls.at(-1), 'u/b13');
    assert.equal(new Set(urls).size, 33);
    assert.equal(iconOrder(list, (id) => id, 5).length, 5);
  });

  test('dörder dörder, bir kez; gelmeyen yeniden istenir; yeni liste eskisini durdurur', async () => {
    let now = 0;
    let most = 0;
    const got: string[] = [];
    const get = async (u: string) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 2));
      now--;
      got.push(u);
      if (u === 'x3' && got.filter((g) => g === u).length === 1) throw new Error('ağ yok');
    };
    const urls = Array.from({ length: 12 }, (_, i) => `x${i}`);
    await fetchIcons(urls, get);
    assert.deepEqual([most, got.length], [4, 12]);
    await fetchIcons(urls, get);
    assert.equal(got.length, 13);
    assert.equal(got.at(-1), 'x3');
    const old = fetchIcons(Array.from({ length: 40 }, (_, i) => `y${i}`), get);
    await fetchIcons(['z'], get);
    await old;
    assert.ok(got.filter((u) => u.startsWith('y')).length <= 8);
  });
});

describe('katalog kopyası telefonun okuyabileceği parçalarda', () => {
  const phone = () => {
    const rows = new Map<string, string>();
    const store: Store = { getItem: async (k) => rows.get(k) ?? null, setItem: async (k, v) => void rows.set(k, v), removeItem: async (k) => void rows.delete(k) };
    return { rows, store };
  };
  test('kısa kopya eskisi gibi tek satır; uzunu parçalı; kısalınca artanlar silinir', async () => {
    const { rows, store } = phone();
    await store.setItem('k', '{"eski":1}');
    assert.equal(await readLong(store, 'k'), '{"eski":1}', 'eski sürümün kopyası okunur');
    const long = JSON.stringify(Array.from({ length: 90_000 }, (_, i) => `ş${i}`));
    assert.ok(long.length > 2 * CHUNK);
    await saveLong(store, 'k', long);
    assert.equal(await readLong(store, 'k'), long);
    for (const v of rows.values()) assert.ok(Buffer.byteLength(v) < 1_000_000);
    await saveLong(store, 'k', '{"kısa":1}');
    assert.deepEqual([...rows.keys()], ['k']);
    assert.equal(await readLong(store, 'k'), '{"kısa":1}');
  });
  test('yarım yazılmış kopya kopya sayılmaz', async () => {
    const { rows, store } = phone();
    await saveLong(store, 'k', 'a'.repeat(CHUNK * 2), 'bir');
    // The app closed after the first row of the next copy.
    rows.set('k:0', `iki|${'b'.repeat(10)}`);
    assert.equal(await readLong(store, 'k'), null);
  });
});

describe('resimlere telefonda yer', () => {
  const { withPackage, withUrlCache } = createRequire(import.meta.url)(join(APP, 'plugins/with-image-cache.js')) as Record<string, (s: string) => string>;
  const safe = createRequire(import.meta.url)(join(APP, 'plugins/with-safe-text-input.js')) as { withPackage: (s: string) => string };
  const tar = gunzipSync(readFileSync(join(APP, 'node_modules/expo/template.tgz'))).toString('utf8');
  const file = (mark: string) => {
    const at = tar.indexOf(mark);
    assert.ok(at > 0, mark);
    return tar.slice(at, tar.indexOf('\0', at));
  };
  test('Android: kurulu Expo şablonunda listenin başına girer, yazı kutusununkiyle yan yana, bir kez', () => {
    for (const out of [withPackage(safe.withPackage(file('class MainApplication : Application()'))), safe.withPackage(withPackage(file('class MainApplication : Application()')))]) {
      assert.match(out, /add\(0, expo\.modules\.similarimagecache\.ImageCachePackage\(\)\)/);
      assert.match(out, /add\(0, expo\.modules\.similartextinput\.SafeTextInputPackage\(\)\)/);
      assert.equal(withPackage(out), out);
    }
    assert.throws(() => withPackage('class MainApplication'), /bulunamadı/);
    const plugins = JSON.parse(read('app.json')).expo.plugins as unknown[];
    assert.ok(plugins.includes('./plugins/with-image-cache'));
    assert.match(read('modules/similar-image-cache/android/src/main/java/expo/modules/similarimagecache/ImageCachePackage.kt'), /^class ImageCachePackage : BaseReactPackage\(\)/m);
  });
  test('iPhone: önbellek uygulama açılırken, başka hiçbir şeyden önce büyür', () => {
    const once = withUrlCache(file('class AppDelegate: ExpoAppDelegate'));
    assert.match(once, /-> Bool \{\s*URLCache\.shared = URLCache\(memoryCapacity: 20 \* 1024 \* 1024, diskCapacity: 300 \* 1024 \* 1024\)\s*let delegate/);
    assert.equal(withUrlCache(once), once);
    assert.throws(() => withUrlCache('class AppDelegate'), /bulunamadı/);
  });
  test("React Native'in resim modülü hâlâ değiştirilebilir biçimde", () => {
    // ImageCachePackage stands on these: the module's name, its setting, and that React Native's own doesn't override.
    const rn = read('node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/modules/fresco/FrescoModule.kt');
    assert.match(rn, /@ReactModule\(name = FrescoModule\.NAME, needsEagerInit = true\)/);
    assert.match(rn, /public fun getDefaultConfigBuilder\(context: ReactContext\): ImagePipelineConfig\.Builder/);
    assert.match(rn, /val pipelineConfig = config \?: getDefaultConfig\(reactContext\)/);
  });
});

describe('emoji panelinin durağan resimleri', () => {
  test('her animasyonun durağan resmi var ve animasyonun bugünkü halinden', () => {
    const dir = join(APP, 'assets/reactions/duygu');
    const made = JSON.parse(readFileSync(join(dir, 'stills.json'), 'utf8')) as Record<string, string>;
    const src = read('src/components/ReactionArt.tsx');
    const anims = [...src.matchAll(/reactions\/duygu\/([\w-]+)\.json'/g)].map((m) => m[1]);
    assert.ok(anims.length > 70);
    for (const id of new Set(anims)) {
      assert.ok(existsSync(join(dir, `${id}.webp`)), `${id}: durağan resmi yok (scripts/emoji-stills.mjs)`);
      const hash = crypto.createHash('sha256').update(readFileSync(join(dir, `${id}.json`), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
      assert.equal(made[id], hash, `${id}: animasyon değişti, durağan resmi eski (scripts/emoji-stills.mjs)`);
      assert.match(src, new RegExp(`reactions/duygu/${id}\\.webp'`), id);
    }
    assert.match(src, /play === 'still' && ANIM_STILL\[id\]/);
  });
});
