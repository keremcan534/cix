/// <reference types="node" />
// Güzellik ve filtre (docs/GUZELLIK.md): the settings the panel sends are the ones the native engine reads (the same
// order on both sides), every setting and look has its picture, the ready sets, what is kept on the phone and what an
// older choice becomes, the staff's switch, and whose effects a camera gets (a call's: the mask too).
import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import * as core from '@/lib/beauty-core';

register('./api-stub-hooks.mjs', import.meta.url);
register('./native-stub-hooks.mjs', import.meta.url);

const root = path.join(import.meta.dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const store = ((globalThis as { __asyncStore?: Map<string, string> }).__asyncStore ??= new Map<string, string>());
const sent: { values: number[]; look: number[]; strength: number }[] = [];
const zooms: number[] = [];
const native: Record<string, unknown> = {
  register: () => true,
  setZoom: (z: number) => void zooms.push(z),
  configure: (values: number[], look: number[], strength: number) => void sent.push({ values, look, strength }),
  registerMask: () => true,
};
(globalThis as { __nativeModules?: Record<string, unknown> }).__nativeModules = { SimilarBeauty: native };

let starts = 0;
const startApp = async (): Promise<typeof import('../src/lib/beauty.ts')> => {
  const m = await import(`../src/lib/beauty.ts?start=${++starts}`);
  await new Promise((r) => setTimeout(r, 0));
  return m;
};

const enumOf = (name: string, prefix: string) =>
  read('modules/similar-beauty/cpp/sb_params.h')
    .match(new RegExp(`enum ${name} \\{([^}]*)\\}`))![1]
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x.startsWith(prefix))
    .map((x) => x.slice(prefix.length));
const upper = (s: string) => s.replace(/([A-Z])/g, '_$1').toUpperCase();

test('ayarların sırası motorunkiyle aynı; her ayar bir kez gider', () => {
  assert.deepEqual(core.ENGINE_ORDER.map(upper), enumOf('SbParam', 'SB_').filter((x) => x !== 'PARAMS'));
  assert.deepEqual([...core.ENGINE_ORDER].sort(), core.ITEMS.map((i) => i.id).sort());
  assert.deepEqual(core.GRADE.map(upper), enumOf('SbGrade', 'SBG_'));
});

test('her ayarın simgesi, her filtrenin resmi var', () => {
  const art = read('src/components/beauty/art.ts');
  for (const i of core.ITEMS) {
    assert.match(art, new RegExp(`\\b${i.id}: require`), i.id);
    assert.ok(fs.existsSync(path.join(root, `assets/icons/beauty/${i.id}.png`)), i.id);
  }
  for (const l of core.LOOKS) {
    assert.ok(art.includes(`beauty/${l.id}.webp`), l.id);
    assert.ok(fs.existsSync(path.join(root, `assets/beauty/${l.id}.webp`)), l.id);
  }
  assert.equal(new Set(core.LOOKS.map((l) => l.name)).size, core.LOOKS.length, 'adlar ayrı');
});

test('değerler sınırında kalır, sıfır olan silinir; hazır setler aralığın içinde', () => {
  let s = core.withValue(core.EMPTY, 'smooth', 250);
  assert.equal(s.values.smooth, 100);
  assert.equal(core.withValue(s, 'smooth', -20).values.smooth, undefined, 'eksiye gitmez');
  assert.equal(core.withValue(s, 'chin', -180).values.chin, -100);
  s = core.withValue(s, 'smooth', Number.NaN);
  assert.deepEqual(s, core.EMPTY);
  for (const x of core.SETS) {
    const on = core.withSet(core.EMPTY, x.id);
    assert.deepEqual(on.values, x.values, x.id);
    assert.deepEqual(core.setOf(on), { id: x.id, strength: 100 });
    assert.equal(core.setOf(core.withSet(core.EMPTY, x.id, 60))?.id, x.id);
  }
  assert.equal(core.setOf(core.withValue(core.withSet(core.EMPTY, 'taze'), 'chin', 9)), null);
});

test('set filtreye dokunmaz; motora -1..1 gider, filtre yoksa boş', () => {
  const look = core.LOOKS[0].id;
  const s = core.withSet(core.withLook(core.EMPTY, look), 'dogal');
  assert.equal(s.look, look);
  const e = core.toEngine(s);
  assert.equal(e.values.length, core.ITEMS.length);
  assert.ok(e.values.every((v) => v >= -1 && v <= 1));
  assert.equal(e.look.length, core.GRADE.length);
  assert.equal(e.lookStrength, core.LOOK_STRENGTH / 100);
  assert.deepEqual(core.toEngine(core.EMPTY), { values: core.ITEMS.map(() => 0), look: [], lookStrength: 0 });
});

test('kayıt geri okunur; bozuk ya da tanınmayan parçalar atlanır', () => {
  const s = core.withLookStrength(core.withLook(core.withSet(core.EMPTY, 'sahne'), core.LOOKS[3].id), core.LOOKS[3].id, 35);
  assert.deepEqual(core.parseState(JSON.stringify(s)), s);
  assert.equal(core.parseState('{bozuk'), null);
  assert.equal(core.parseState(null), null);
  assert.deepEqual(core.parseState(JSON.stringify({ values: { smooth: 500, yok: 3, chin: 'x' }, look: 'yok' })), { values: { smooth: 100 }, look: null, strengths: {} });
});

test('ilk açılış: kadında Doğal, ötekilerde kapalı; eski düğmenin seçimi taşınır', async () => {
  store.clear();
  let m = await startApp();
  assert.ok(core.nothingOn(m.beautyNow()));
  m.beautyFor(true);
  assert.equal(core.setOf(m.beautyNow())?.id, 'dogal');
  store.set('similarclub:beauty:v1', '0');
  m = await startApp();
  m.beautyFor(true);
  assert.ok(core.nothingOn(m.beautyNow()), 'eskiden kapatan kapalı kalır');
  store.set('similarclub:beauty:v1', '3');
  assert.equal(core.setOf((await startApp()).beautyNow())?.id, 'isiltili');
});

test('seçim telefonda kalır; parmak kaydırıcıdayken yazılmaz; ekip kapatınca kameraya hiçbir şey gitmez, seçim durur', async () => {
  store.clear();
  const m = await startApp();
  const s = core.withValue(core.EMPTY, 'smooth', 50);
  m.changeBeauty(s, false);
  assert.equal(store.get('similarclub:beauty:v2'), undefined);
  assert.equal(sent.at(-1)!.values[0], 0.5, 'kamera hemen görür');
  m.changeBeauty(s);
  assert.deepEqual(core.parseState(store.get('similarclub:beauty:v2')!), s);
  m.switchBeauty(false);
  assert.ok(sent.at(-1)!.values.every((v) => v === 0));
  assert.deepEqual(m.beautyNow(), s);
  m.switchBeauty(true);
  assert.equal(sent.at(-1)!.values[0], 0.5);
});

test('kamera açıldığı an efektlerini alır: odada güzellik, aramada maske de; bir hata kamerayı durdurmaz', async () => {
  const got: string[][] = [];
  const track = () => ({ kind: 'video', _setVideoEffects: (n: string[]) => void got.push(n) });
  let next = track();
  const devices = { getUserMedia: async () => ({ getVideoTracks: () => [next] }) };
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: devices }, configurable: true });
  try {
    const fx = await import('@/lib/camera-effects');
    const { videoEffects } = await import('../modules/similar-beauty');
    fx.effectsOnNewCameras();
    fx.effectsOnNewCameras();
    await devices.getUserMedia();
    assert.deepEqual(got, [['similar-beauty']]);
    await devices.getUserMedia();
    assert.equal(got.length, 1, 'aynı kameraya iki kez takılmaz');
    let inCall = true;
    fx.callCamera(() => (inCall ? videoEffects() : null));
    next = track();
    await devices.getUserMedia();
    assert.deepEqual(got[1], ['similar-beauty', 'similar-mask']);
    inCall = false;
    next = { kind: 'video', _setVideoEffects: () => { throw new Error('yok'); } };
    await assert.doesNotReject(devices.getUserMedia());
  } finally {
    if (was) Object.defineProperty(globalThis, 'navigator', was);
  }
});

test('önizleme kamerası da efektlerini alır: panel seçimi gösterir, çıplak görüntüyü değil', async () => {
  // As the WebRTC library's registerGlobals does it: the library's own object and the global one are two, and only a
  // camera opened through the global one gets the effects.
  const got: string[][] = [];
  const library = { getUserMedia: async () => ({ getVideoTracks: () => [{ kind: 'video', _setVideoEffects: (n: string[]) => void got.push(n) }] }) };
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: library.getUserMedia.bind(library) } }, configurable: true });
  try {
    const { openCamera } = await import('@/lib/camera-effects');
    await openCamera({ audio: false, video: true });
    assert.deepEqual(got, [['similar-beauty']]);
    await openCamera({ audio: false, video: true });
    assert.equal(got.length, 2, 'yeniden açılan her kameraya');
  } finally {
    if (was) Object.defineProperty(globalThis, 'navigator', was);
  }
  // Nobody opens a camera past the effects, through the library's own object.
  const files = fs.readdirSync(path.join(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
  const past = files.filter((f) => /import \{[^}]*\bmediaDevices\b[^}]*\} from '@livekit\/react-native-webrtc'/.test(read(path.join('src', f))));
  assert.deepEqual(past, []);
});

test('uygulama yeniden açılınca seçimin tamamı kameraya gider: ayarlar, filtre ve gücü', async () => {
  store.clear();
  const m = await startApp();
  const s = core.withLookStrength(core.withLook(core.withValue(core.withSet(core.EMPTY, 'taze', 60), 'chin', -20), 'bal'), 'bal', 35);
  m.changeBeauty(s);
  const before = sent.at(-1);
  sent.length = 0;
  const again = await startApp();
  assert.deepEqual(again.beautyNow(), s);
  assert.deepEqual(sent.at(-1), before);
  again.beautyFor(true);
  assert.deepEqual(sent.at(-1), before, 'başka hesap da seçimi değiştirmez');
});

test('parmak kalkmadan biten kaydırma da saklanır', async () => {
  store.clear();
  const m = await startApp();
  const s = core.withValue(core.EMPTY, 'smooth', 70);
  m.changeBeauty(core.withValue(core.EMPTY, 'smooth', 69), false);
  m.changeBeauty(s, false);
  await new Promise((r) => setTimeout(r, m.KEEP_AFTER_MS + 50));
  assert.deepEqual((await startApp()).beautyNow(), s);
});

test('hazır setin gücü hatırlanır: sete yeniden dokununca bırakılan güçte gelir', () => {
  assert.equal(core.setStrength(core.EMPTY, 'taze'), 100);
  const s = core.withSetStrength(core.EMPTY, 'taze', 60);
  assert.deepEqual(s.values, core.withSet(core.EMPTY, 'taze', 60).values);
  const back = core.parseState(JSON.stringify(core.withSet(s, 'sahne')))!;
  assert.equal(core.setStrength(back, 'taze'), 60);
  assert.equal(core.setStrength(back, 'sahne'), 100);
  assert.equal(core.setStrength(core.withSetStrength(s, 'taze', 0), 'taze'), 100, 'sıfıra çekilen set dokununca yine görünür');
  assert.equal(core.setStrength(core.parseState('{"sets":{"taze":"x","sahne":900}}')!, 'taze'), 100);
});

test('iPhone ve Android aynı modelleri ve aynı motoru kullanır', () => {
  const pod = read('modules/similar-beauty/SimilarBeauty.podspec');
  assert.match(pod, /'cpp\/\*\*\/\*\.\{h,cpp\}'/);
  assert.match(pod, /models\/\*\.tflite/);
  assert.match(read('modules/similar-beauty/android/build.gradle'), /models/);
  const nets = read('modules/similar-beauty/cpp/sb_nets.cpp');
  for (const f of fs.readdirSync(path.join(root, 'modules/similar-beauty/models'))) if (f.endsWith('.tflite')) assert.ok(nets.includes(f.replace('.tflite', '')), f);
});

test('yakınlaştırma 1 ile 3 arasında; hatırlanır, filtre kapalıyken de gider; ekip kapatınca 1 olur', async () => {
  assert.deepEqual([0, 1, 1.24, 2.96, 9, Number.NaN].map((z) => core.zoomOf(core.withZoom(core.EMPTY, z))), [1, 1, 1.2, 3, 3, 1]);
  assert.deepEqual(core.withZoom(core.withZoom(core.EMPTY, 2), 1), core.EMPTY, '1× saklanmaz');
  assert.equal(core.zoomOf(core.parseState(JSON.stringify(core.withZoom(core.EMPTY, 2.5)))!), 2.5);
  assert.equal(core.zoomOf(core.parseState('{"zoom":"x"}')!), 1);
  assert.equal(core.zoomOf(core.withSet(core.withZoom(core.EMPTY, 2), 'taze')), 2, 'hazır set yakınlığı değiştirmez');
  store.clear();
  let m = await startApp();
  m.changeBeauty(core.withZoom(core.EMPTY, 2));
  assert.equal(zooms.at(-1), 2);
  assert.ok(sent.at(-1)!.values.every((v) => v === 0), 'güzellik açılmaz');
  m = await startApp();
  assert.equal(zooms.at(-1), 2, 'uygulama yeniden açılınca da');
  m.switchBeauty(false);
  assert.equal(zooms.at(-1), 1);
  m.switchBeauty(true);
  assert.equal(zooms.at(-1), 2);
});

test('yakınlaştırma iki telefonda da gönderilen görüntüyü keser, motor kapalıyken de', () => {
  const android = read('modules/similar-beauty/android/src/main/java/expo/modules/similarbeauty/BeautyEffect.java');
  const process = android.slice(android.indexOf('public VideoFrame process'));
  assert.ok(process.indexOf('zoomed(camera)') > 0 && process.indexOf('zoomed(camera)') < process.indexOf('BeautyEngine.on()'));
  assert.match(android, /cropAndScale\(/);
  const ios = read('modules/similar-beauty/ios/SBBeauty.mm');
  assert.match(ios, /made = \[self beautified:frame from:capturer\];[\s\S]*?made = \[self zoomed:made \?: frame\];[\s\S]*?return made;/);
  for (const f of ['android/src/main/java/expo/modules/similarbeauty/SimilarBeautyModule.kt', 'ios/SimilarBeautyModule.swift']) assert.match(read(`modules/similar-beauty/${f}`), /Function\("setZoom"\)/);
});
