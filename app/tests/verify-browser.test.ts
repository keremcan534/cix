/// <reference types="node" />
// Yüz doğrulaması Android sorunu (lib/verify-browser): the page opens in a browser that runs the camera step, Chrome
// first, never a phone maker's own browser when a good one is installed; what the server records as `client`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import { ANDROID_START_HINT, GOOD_BROWSERS, VERIFY_RETURN, VERIFY_WEB_TEXT, VERIFY_WEB_UA, clientText, pageNav, pickBrowser } from '@/lib/verify-browser';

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
  for (const prop of ['mediaCapturePermissionGrantType="grant"', 'mediaPlaybackRequiresUserAction={false}', 'allowsInlineMediaPlayback', 'domStorageEnabled', 'userAgent={VERIFY_WEB_UA}']) assert.ok(web.includes(prop), prop);
  const server = readFileSync(new URL('../../server/api/verify.mjs', import.meta.url), 'utf8');
  assert.match(server, /language: 'tr'/);
});
