/// <reference types="node" />
// iPhone-only faults found in the iOS review of 14 Dec 2026: sheets opened while another closes, a refused mic that
// went unseen, a Güzellik button with no filter behind it, recording beside a call, a silent ringing call, keyboards
// covering fields in modals, a game left by an edge swipe, and the forced update sending iPhones to Google Play.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { micDenied } from '@/lib/mic-denied';
import { mustWaitForSheet } from '@/lib/sheet-gap-core';

const SRC = resolve(import.meta.dirname, '..', 'src');
const src = (f: string) => readFileSync(resolve(SRC, f), 'utf8');

describe('iPhone denetimi', () => {
  test('pencere pencereyi beklemeli: iPhone’da biri kapanmadan diğeri açılmaz', () => {
    assert.equal(mustWaitForSheet('ios', 'menu', 'music'), true);
    assert.equal(mustWaitForSheet('ios', null, 'music'), false, 'açık pencere yokken hemen');
    assert.equal(mustWaitForSheet('ios', 'menu', null), false, 'kapatmak hemen');
    assert.equal(mustWaitForSheet('ios', 'menu', 'menu'), false);
    assert.equal(mustWaitForSheet('android', 'menu', 'music'), false, 'Android üst üste açar');
    // The sheets whose buttons open something else wait for themselves to close.
    for (const f of ['components/ActionSheet.tsx', 'components/room/menu.tsx', 'components/room/quick-controls.tsx']) assert.match(src(f), /afterSheet\(/, f);
    assert.match(src('components/room/live-room.tsx'), /const \[panel, setPanel\] = useSheetState</);
  });

  test('reddedilen mikrofon görülür (telefonun WebRTC’si düz nesneyle reddeder)', () => {
    assert.equal(micDenied({ name: 'SecurityError', message: 'Permission denied.' }), true);
    assert.equal(micDenied(Object.assign(new Error('x'), { name: 'NotAllowedError' })), true);
    assert.equal(micDenied({ message: 'Permission denied' }), true);
    assert.equal(micDenied(new Error('network down')), false);
    assert.equal(micDenied(undefined), false);
    assert.match(src('lib/livekit-engine.ts'), /if \(micDenied\(e\)\)/);
    assert.match(src('components/room/session-ui.tsx'), /Linking\.openSettings\(\)/, 'odada Ayarlar düğmesi');
  });

  test('Güzellik düğmesi yalnız filtre olan telefonda; görüşmede ses kaydı yok', () => {
    assert.match(src('components/call-stage.tsx'), /\{hasBeauty && <Tool icon="sparkles"/);
    for (const f of ['components/voice-intro.tsx', 'components/family-chat-live.tsx']) assert.match(src(f), /if \(voiceAudio\.held\(\) > 0\) return showAlert\('Görüşmedesin'/, f);
  });

  test('gelen arama iPhone’da da titreşir; oyun kenardan kaydırınca kapanmaz', () => {
    const ring = src('components/incoming-call.tsx');
    assert.match(ring, /Platform\.OS !== 'ios'\) return;[\s\S]*setInterval\(buzz, IOS_BUZZ_MS\)/);
    assert.match(src('app/_layout.tsx'), /<Stack\.Screen name="oyun" options=\{\{ gestureEnabled: false \}\} \/>/);
    // A frame inside the game loads (iPhone asks for those too); only an address that opens another app doesn't.
    assert.match(src('components/api-game-view.tsx'), /if \(r\.isTopFrame === false\) return !leavesApp\(r\.url\);/);
  });

  test('klavye pencere içindeki alanları kapatmaz', () => {
    assert.match(src('components/relationship.tsx'), /<KeyboardAvoid style=\{\{ flex: 1 \}\}>/);
    assert.match(src('components/room/room-screen.tsx'), /<KeyboardAvoid style=\{\{ flex: 1 \}\}>/);
    assert.match(src('app/oda/[id].tsx'), /<KeyboardAvoid style=\{\{ flex: 1, backgroundColor: colors\.bg \}\}>/);
    assert.match(src('components/room/owner.tsx'), /automaticallyAdjustKeyboardInsets/);
  });

  test('zorunlu güncelleme iPhone’u yalnız App Store sayfasına gönderir', () => {
    const rc = src('components/remote-control.tsx');
    assert.match(rc, /if \(Platform\.OS === 'ios' && !config\.updateUrlIos\) return null;/);
    assert.match(rc, /Platform\.OS === 'ios' \? config\.updateUrlIos : config\.updateUrl/);
  });

  test('iPad: yalnız iPhone uygulaması (dikey ekran, iPad incelemesi yok)', () => {
    const app = JSON.parse(readFileSync(resolve(SRC, '..', 'app.json'), 'utf8')).expo;
    assert.equal(app.ios.supportsTablet, false);
  });

  test("iPhone bildirimi Apple anahtarıyla kaydolur ('apns')", () => {
    assert.match(src('lib/push.ts'), /Platform\.OS === 'ios' \? 'apns' : 'fcm'/);
  });

  test('hediye videosu oynamazsa iPhone hediyeyi çizimli efektle gösterir', () => {
    const fx = src('components/fx/video-fx.tsx');
    assert.match(fx, /const videosWork = \(\) => alphaVideoAvailable && videoFails < VIDEO_FAILS;/);
    for (const f of ['giftVideoOf', 'entryVideoOf']) assert.match(fx, new RegExp(`export const ${f} = [^\\n]*videosWork\\(\\)`), f);
    assert.match(fx, /onError=\{failed\}/);
    assert.match(fx, /playing \? done\.current\(\) : failed\(\)/, 'hiç hazır olmayan da sayılır');
  });

  test('hareketli çerçeve, Hareketli halka, bağ ve İlişki kalbi iPhone’da expo-image ile oynar', () => {
    const mi = src('components/moving-image.tsx');
    assert.match(mi, /export const MOVES_WITH_EXPO_IMAGE = Platform\.OS === 'ios';/);
    assert.match(mi, /<ExpoImage [^\n]*autoplay/);
    assert.match(src('components/fx/frame-art.tsx'), /<MovingImage source=\{art\.motion!\}/);
    assert.match(src('components/room/voice-wave.tsx'), /<MovingImage source=\{source\}/);
    assert.match(src('components/bond-mark.tsx'), /<MovingImage source=\{\{ uri \}\}/);
    assert.match(src('components/kalp-heart.tsx'), /<MovingImage source=\{uri \? \{ uri \} : artOf\(level\)\[0\]\}/);
    const pkg = JSON.parse(readFileSync(resolve(SRC, '../package.json'), 'utf8'));
    assert.ok(pkg.dependencies['expo-image'], 'expo-image bağımlılıklarda');
  });

  test('hareketli çerçeve açılana kadar sabit çerçeve durur (odaya dönünce fotoğraflar çerçevesiz, küçük kalıyordu)', () => {
    const fa = src('components/fx/frame-art.tsx');
    assert.match(src('components/moving-image.tsx'), /<ExpoImage [^\n]*onDisplay=\{onDisplay\}/);
    assert.match(fa, /const waits = MOVES_WITH_EXPO_IMAGE && moving && shownArt !== art;/, 'yalnız iPhone’da');
    assert.match(fa, /\{\(!moving \|\| waits\) && \(\s*<Animated\.Image\s+key="still"/);
    assert.match(fa, /<MovingImage source=\{art\.motion!\} key="moving" [^\n]*onDisplay=\{onShown\}/);
    assert.match(fa, /<SheetFrame key="moving" [^\n]*onShown=\{MOVES_WITH_EXPO_IMAGE \? onShown : undefined\}/);
    assert.match(fa, /if \(!moving && shownArt\) setShownArt\(null\);/, 'durup yeniden oynayınca da');
    assert.match(fa, /setTimeout\(onShown, SHOWN_LATEST_MS\)/, 'yüklendi haberi gelmezse en geç 1,5 sn sonra kalkar');
  });

  test('ağdan gelen fotoğraf iPhone’da saydam kalmaz (yüklendi haberi gelmese de görünür)', () => {
    const ph = src('components/photo.tsx');
    assert.match(ph, /export const FADES_IN = Platform\.OS !== 'ios';/);
    assert.match(ph, /new Animated\.Value\(reduceMotion \|\| !FADES_IN \? 1 : 0\)/);
    assert.match(ph, /setTimeout\(show, FADE_LATEST_MS\)/, 'yüklendi haberi gelmezse en geç 1,5 sn sonra görünür');
  });

  test("react-native hiçbir yerde sonradan yüklenmez (iPhone'da doğrulama açılmıyordu)", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(resolve(d, f)).isDirectory() ? walk(resolve(d, f)) : /\.tsx?$/.test(f) ? [resolve(d, f)] : []));
    const bad = walk(SRC).filter((f) => /import\(\s*['"]react-native['"]\s*\)/.test(readFileSync(f, 'utf8')));
    assert.deepEqual(bad, []);
    assert.match(src('lib/live/verify.ts'), /import \{ AppState, Linking(, Platform)? \} from 'react-native';/);
  });

  test('iPhone: her odada mikrofon ilk açılınca bir kez kapatılıp açılır (oda değişince mik sessiz kalıyordu)', () => {
    const lk = src('lib/livekit-engine.ts');
    assert.match(lk, /if \(Platform\.OS !== 'ios' \|\| woken\.has\(r\)\) return;/);
    assert.match(lk, /await track\.mute\(\);\s*if \(room === r && s\.publishing\) await track\.unmute\(\);/);
    assert.match(lk, /cfg\.onMicStarted\?\.\(\);\s*void wakeMic\(r\);/);
  });
});
