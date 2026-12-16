/// <reference types="node" />
// Yüz doğrulaması Android sorunu (lib/verify-browser): the page opens in a browser that runs the camera step, Chrome
// first, never a phone maker's own browser when a good one is installed; what the server records as `client`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ANDROID_START_HINT, GOOD_BROWSERS, clientText, pickBrowser } from '@/lib/verify-browser';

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

test('ipucu Chrome ve kamera izni der', () => {
  assert.match(ANDROID_START_HINT, /Chrome/);
  assert.match(ANDROID_START_HINT, /kamera izni/);
});
