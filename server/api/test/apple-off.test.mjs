// Apple sign-in without APPLE_CLIENT_IDS: off (503) and not counted as a server failure. A remote APPLE_JWKS_URL is ignored.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { startApi } from './harness.mjs';

const h = startApi({ APPLE_CLIENT_IDS: ' , ', APPLE_JWKS_URL: 'https://evil.example.com/keys', ALERT_DISK_FREE_PCT: '0', ALERT_5XX_15M: '0', ALERT_CACHE_S: '0' });

describe('Apple ile giriş kapalı', () => {
  test('503, sağlık uyarısı yok; ayarlarda kapalı görünür', async () => {
    const [st, j] = await h.call('POST', '/api/auth/apple', { idToken: 'a.b.c', nonce: 'x'.repeat(32) });
    assert.equal(st, 503);
    assert.equal(j.error, 'Apple ile giriş henüz açık değil');
    const health = await (await fetch(`${h.base}/api/health`)).json();
    assert.deepEqual(health.warnings, []);
    const [, cfg] = await h.call('GET', '/api/config');
    assert.equal(cfg.signIn.apple, false);
  });
});
