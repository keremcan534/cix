// Zorunlu sürüm while there is no App Store page (features.mjs isIphone): Android is held by the minimum, an iPhone
// hears of none, since its 1.2.1 and 1.2.2 would show a window that can't be closed and leads to Google Play.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const PLAY = 'https://play.google.com/store/apps/details?id=com.similarclub.app';
const h = startApi({ APP_MIN_VERSION: '1.2.8', APP_UPDATE_URL: PLAY, APP_UPDATE_URL_IOS: '' });
const ask = async (ua) => {
  const c = await (await fetch(`${h.base}/api/config`, { headers: ua ? { 'user-agent': ua } : {} })).json();
  return [c.minVersion, c.updateUrl, c.updateUrlIos];
};

test('App Store sayfası yokken zorunlu sürüm iPhone’u kilitlemez, Android’i tutar', async () => {
  // As the phones ask on live (Caddy, 23 Dec 2026).
  for (const ua of ['okhttp/4.12.0', 'Mozilla/5.0 (Linux; Android 16; SM-S931B; wv) AppleWebKit/537.36', undefined]) assert.deepEqual(await ask(ua), ['1.2.8', PLAY, null], String(ua));
  for (const ua of ['SimilarClub/1 CFNetwork/3860.700.1 Darwin/25.6.0', 'SimilarClub/1 CFNetwork/3896.300.71.2.4 Darwin/27.3.0', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)'])
    assert.deepEqual(await ask(ua), [null, PLAY, null], ua);
});
