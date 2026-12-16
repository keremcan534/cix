// Web mağazası at its own address (STORE_PUBLIC_URL, docs/WEB_MAGAZA.md › Adres): a page asked for at another of this
// server's addresses (the old sslip.io one) goes there with its path and query, and nothing remembers the move (302,
// no-store); at the store's own address the page answers; the files, the order pages a payment started at the old
// address comes back to, and the API stay where they are.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { startApi } from './harness.mjs';

const STORE = 'https://magaza.example.com';
// Written with a slash at the end, as a person might: the address is the same.
const h = startApi({ STORE_PUBLIC_URL: `${STORE}/` });

/** { status, location, cache } of a GET sent to this API with the Host header a browser at `host` sends. */
function get(path, host) {
  return new Promise((resolve, reject) => {
    const u = new URL(h.base);
    const req = http.request({ host: u.hostname, port: u.port, path, method: 'GET', headers: { host } }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location ?? '', cache: res.headers['cache-control'] ?? '' }));
    });
    req.on('error', reject);
    req.end();
  });
}

const OLD = '130-61-230-94.sslip.io';

describe('Web mağazası kendi adresinde', () => {
  test('eski adresteki sayfa mağazanın adresine gider, yolu ve sorgusuyla; tarayıcı bunu hatırlamaz', async () => {
    for (const path of ['/store', '/store/', '/store/package/p1000?lang=en', '/store/login?next=%2Fstore%2Fhistory', '/store/legal/iade', '/store/history']) {
      const r = await get(path, OLD);
      assert.equal(r.status, 302, path);
      assert.equal(r.location, `${STORE}${path}`, path);
      assert.equal(r.cache, 'no-store', path);
    }
  });

  test('mağazanın kendi adresinde sayfa açılır (adın büyük küçük harfi fark etmez)', async () => {
    for (const host of ['magaza.example.com', 'MAGAZA.Example.com']) {
      const r = await get('/store', host);
      assert.equal(r.status, 200, host);
      assert.equal(r.location, '', host);
    }
  });

  test('dosyalar, sipariş sayfaları ve API eski adreste kalır', async () => {
    assert.equal((await get('/store/assets/store.css', OLD)).status, 200);
    assert.equal((await get('/store/og/tier-1.jpg', OLD)).status, 200);
    // Not signed in at the old address: its own sign-in page, which then moves (the order page itself stays).
    for (const path of ['/store/order/SC-ABC1234567', '/store/receipt/SC-ABC1234567']) {
      const r = await get(path, OLD);
      assert.equal(r.status, 303, path);
      assert.match(r.location, /^\/store\/login\?next=/, path);
    }
    const api = await get('/api/store/order?no=SC-ABC1234567', OLD);
    assert.notEqual(api.status, 302);
    assert.equal(api.location, '');
  });
});
