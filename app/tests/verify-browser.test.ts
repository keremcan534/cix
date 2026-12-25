/// <reference types="node" />
// Yüz doğrulaması Android sorunu (lib/verify-browser): the page opens in a browser that runs the camera step, Chrome
// first, never a phone maker's own browser when a good one is installed; what the server records as `client`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import {
  ANDROID_START_HINT,
  EMPTY_PAGE,
  GOOD_BROWSERS,
  IOS_START_HINT,
  VERIFY_RETURN,
  VERIFY_WEB_TEXT,
  VERIFY_WEB_UA,
  afterLoad,
  clientText,
  closeWait,
  emptiesFirst,
  pageFor,
  pageNav,
  pickBrowser,
  verifyInApp,
  verifyUa,
} from '@/lib/verify-browser';

test('tarayıcı: varsayılan iyiyse o, değilse yüklü ilk iyi tarayıcı, hiçbiri yoksa telefonun seçimi', () => {
  // A Xiaomi with Mi Browser as default and Chrome installed: Chrome.
  assert.equal(pickBrowser({ defaultBrowserPackage: 'com.mi.globalbrowser', browserPackages: ['com.mi.globalbrowser', 'com.android.chrome'], servicePackages: ['com.android.chrome'] }), 'com.android.chrome');
  // Samsung Internet as the default: kept.
  assert.equal(pickBrowser({ defaultBrowserPackage: 'com.sec.android.app.sbrowser', browserPackages: ['com.sec.android.app.sbrowser', 'com.android.chrome'] }), 'com.sec.android.app.sbrowser');
  // Chrome seen only as a Custom Tabs service (package visibility): still found.
  assert.equal(pickBrowser({ defaultBrowserPackage: 'com.heytap.browser', browserPackages: [], servicePackages: ['com.android.chrome'] }), 'com.android.chrome');
  // Only Firefox and the maker's browser: Firefox.
  assert.equal(pickBrowser({ browserPackages: ['com.heytap.browser', 'org.mozilla.firefox'] }), 'org.mozilla.firefox');
  // A Huawei without Chrome: nothing to choose, the phone decides.
  assert.equal(pickBrowser({ defaultBrowserPackage: 'com.huawei.browser', browserPackages: ['com.huawei.browser'] }), undefined);
  // Malformed answers never throw.
  for (const bad of [null, undefined, {}, { browserPackages: 'x' }, { browserPackages: [1, null] }]) assert.equal(pickBrowser(bad as never), undefined);
  assert.equal(GOOD_BROWSERS[0], 'com.android.chrome');
});

test('client: platform, sürüm, tarayıcı; bozuk değer düz kalır', () => {
  assert.equal(clientText('android', '1.2.5', 'com.android.chrome'), 'android 1.2.5 com.android.chrome');
  assert.equal(clientText('android', null, undefined), 'android ? default');
  assert.equal(clientText('ios', '1.2.5', undefined), 'ios 1.2.5');
  assert.equal(clientText('android', '1.2.5; drop', 'bad pkg!'), 'android ? default');
  assert.ok(clientText('android', '1.2.5', 'a'.repeat(50)).length <= 80);
  assert.match(clientText('android', '1.2.5', 'com.android.chrome'), /^[a-z0-9][a-z0-9 ._-]{0,79}$/i, 'the server takes it as it is');
});

test('ipucu kamera iznini nereden açacağını der', () => {
  assert.match(ANDROID_START_HINT, /kamera iznini/);
  assert.match(ANDROID_START_HINT, /Ayarlar/);
});

test('uygulama penceresi: dönüş adresi kapatır, yalnız https yüklenir, başka şema engellenir', () => {
  assert.equal(VERIFY_RETURN, 'similarclub://kimlik-dogrulama');
  assert.equal(pageNav('similarclub://kimlik-dogrulama?verificationSessionId=x&status=Approved'), 'back');
  assert.equal(pageNav('similarclub://kimlik-dogrulama'), 'back');
  assert.equal(pageNav('https://verify.didit.me/session/abc'), 'load');
  assert.equal(pageNav('about:blank'), 'load');
  for (const bad of ['http://verify.didit.me/x', 'intent://scan#Intent;end', 'file:///sdcard/x', 'similarclub://cuzdan', 'javascript:alert(1)', '']) assert.equal(pageNav(bad), 'block', bad);
  assert.match(VERIFY_WEB_UA, /Android .* Chrome\/\d+.* Mobile Safari/);
});

test('pencerenin bütün yazıları Türkçe', () => {
  const english = /\b(camera|permission|denied|error|failed|retry|close|loading|open|settings|browser|not available)\b/i;
  for (const [k, v] of Object.entries(VERIFY_WEB_TEXT)) assert.doesNotMatch(v, english, k);
  assert.match(VERIFY_WEB_TEXT.camera, /kamera izni/);
});

test('Android: kamera izni oturumdan önce istenir, sayfa uygulamanın penceresinde, Türkçe dil sunucudan', () => {
  const screen = readFileSync(new URL('../src/app/kimlik-dogrulama.tsx', import.meta.url), 'utf8');
  const begin = screen.slice(screen.indexOf('const begin'), screen.indexOf('const withdraw'));
  assert.ok(begin.indexOf('cameraAllowed()') > 0 && begin.indexOf('cameraAllowed()') < begin.indexOf('startVerify('), 'izin önce');
  assert.match(begin, /setWeb\(/);
  assert.match(screen, /<VerifyWeb /);
  const web = readFileSync(new URL('../src/components/verify-web.tsx', import.meta.url), 'utf8');
  for (const prop of ['mediaCapturePermissionGrantType="grant"', 'mediaPlaybackRequiresUserAction={false}', 'allowsInlineMediaPlayback', 'domStorageEnabled', 'userAgent={verifyUa(Platform.OS, Platform.Version)}']) assert.ok(web.includes(prop), prop);
  const server = readFileSync(new URL('../../server/api/verify.mjs', import.meta.url), 'utf8');
  assert.match(server, /language: 'tr'/);
});

test('iPhone: kamera izni sorulur ve sayfa uygulamanın penceresinde açılır (izin hiç sorulmuyordu, 22 Aralık 2026)', () => {
  assert.equal(verifyInApp('ios'), true);
  assert.equal(verifyInApp('android'), true);
  assert.equal(verifyInApp('web'), false);
  const screen = readFileSync(new URL('../src/app/kimlik-dogrulama.tsx', import.meta.url), 'utf8');
  const begin = screen.slice(screen.indexOf('const begin'), screen.indexOf('const withdraw'));
  assert.match(begin, /const inApp = verifyInApp\(Platform\.OS\);\s*if \(inApp && !\(await cameraAllowed\(\)\)\) return;/);
  // The text iPhone shows with the question: without it the app would be closed by iOS when it asks.
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  const picker = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')[1];
  assert.match(picker.cameraPermission, /doğrulama/);
  assert.match(IOS_START_HINT, /Ayarlar › .*Similar Club › Kamera/);
});

test('iPhone sayfaya kendini Safari olarak tanıtır, Android sade Chrome olarak', () => {
  assert.equal(verifyUa('ios', '26.1'), 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1');
  assert.match(verifyUa('ios', '18.5.1'), /iPhone OS 18_5 like .* Version\/18\.5 /);
  for (const bad of [undefined, 34, '', 'x; y']) assert.match(verifyUa('ios', bad), /iPhone OS 18_5 like/);
  assert.equal(verifyUa('android', 34), VERIFY_WEB_UA);
});

test('dönüş adresi pencereye ulaşır; iPhone sayfanın kendi çerçevelerini de sorar', () => {
  // react-native-webview hands an address outside originWhitelist to the phone and never asks us: the way back
  // (similarclub://) didn't close the window. Everything goes through pageNav instead.
  const web = readFileSync(new URL('../src/components/verify-web.tsx', import.meta.url), 'utf8');
  assert.match(web, /originWhitelist=\{\['\*'\]\}/);
  assert.match(web, /pageNav\(r\.url, r\.isTopFrame !== false\)/);
  for (const u of ['about:srcdoc', 'about:blank', 'blob:https://verify.didit.me/1', 'https://x.example/f']) assert.equal(pageNav(u, false), 'load', u);
  for (const u of ['http://x.example', 'intent://a', 'file:///a', 'tel:1', 'similarclub://cuzdan']) assert.equal(pageNav(u, false), 'block', u);
  assert.equal(pageNav('blob:https://verify.didit.me/1'), 'block');
});

test('Android: pencere kapanmadan önce sayfa boşaltılır (kamera açıkken yok edilince uygulama kapanıyordu, 26 Aralık 2026)', () => {
  const page = 'https://verify.didit.me/session/abc';
  // Open: the provider's page, and no timer runs whatever finishes loading.
  assert.equal(pageFor(page, 'open'), page);
  assert.equal(closeWait('open'), null);
  assert.equal(afterLoad('open', page), 'open');
  assert.equal(afterLoad('open', EMPTY_PAGE), 'open');
  // Closing: the empty page is loaded; the provider's page finishing late doesn't count as emptied, nor does a bad event.
  assert.equal(pageFor(page, 'emptying'), 'about:blank');
  for (const late of [page, VERIFY_RETURN, '', undefined, null]) assert.equal(afterLoad('emptying', late), 'emptying');
  assert.equal(afterLoad('emptying', EMPTY_PAGE), 'empty');
  assert.equal(afterLoad('empty', page), 'empty');
  assert.equal(pageFor(page, 'empty'), 'about:blank');
  // Emptied: the camera gets its time to stop (it took up to 0.35 s). Nothing answered: still gone, soon.
  const [emptied, stuck] = [closeWait('empty')!, closeWait('emptying')!];
  assert.ok(emptied >= 600 && emptied < stuck && stuck <= 1500);
  // iPhone closes at once, and so does a window whose page never loaded (it has no WebView by then).
  assert.equal(emptiesFirst('android', false), true);
  assert.equal(emptiesFirst('android', true), false);
  assert.equal(emptiesFirst('ios', false), false);
});

test('pencerenin her kapanışı aynı yoldan: X, geri tuşu ve sayfanın dönüş adresi', () => {
  const web = readFileSync(new URL('../src/components/verify-web.tsx', import.meta.url), 'utf8');
  assert.match(web, /onRequestClose=\{close\}/);
  assert.match(web, /<Pressable onPress=\{close\}/);
  assert.match(web, /if \(nav === 'back'\) \{\s*close\(\);/);
  // Only `gone` tells the screen, which then takes the WebView away.
  assert.equal(web.match(/onClose\(\)/g)?.length, 1);
  assert.match(web, /source=\{\{ uri: pageFor\(url, phase\) \}\}/);
});
