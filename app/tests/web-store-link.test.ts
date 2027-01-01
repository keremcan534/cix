// The web coin store (server/api/web-store*.mjs, docs/WEB_MAGAZA.md) has no address in the app. Since 16 Dec 2026
// Jeton Yükle can offer the card ("Kredi kartı" tab, lib/live/billing-choice), but only through a switch the owners
// turn on in the panel (Coins Bank › Ayarlar › Uygulamada kredi kartı, off by default; the store setting appLinks) once
// the app is enrolled in Google Play's billing choice program for Türkiye, and only through that program's flow (Play's
// token, its information screen, then the payment in the app's own window: tests/card-store.test.ts). Even then every
// address comes from the server with the order: no address of the store's pages (/store, /store/package/<code>, the website's
// https://similarclub.online/magaza; the app's own /magaza screen is the in-app shop, not it), none of its routes
// (/api/store/…), its session cookie or the mock's payment page may appear in the app's code, strings or config. (The
// in-app Coins Bank screen, coins-bank.tsx, is another thing: people who sell coins by message, not the web store.)
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, test } from 'node:test';

const APP = resolve(import.meta.dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

const PATTERNS: [string, RegExp][] = [
  // A web address whose path is /store or under it (Google Play's own pages excepted).
  ['web mağaza adresi', /https?:\/\/(?!play\.google\.com\/)[^\s'"`]*\/store(?=[/'"`?#\s]|$)/i],
  // The website's address of the store (https://similarclub.online/magaza): a web address whose path is /magaza.
  ['web sitesindeki mağaza adresi', /https?:\/\/[^\s'"`]*\/magaza(?=[/'"`?#\s]|$)/i],
  // A path written as '/store' or '/store/…' (the app's own '@/store' module is not one).
  ['mağaza yolu', /['"`]\/store(\/[A-Za-z0-9/_-]*)?['"`?#]/],
  ['mağaza API’si', /\/api\/store\//],
  ['mağaza oturumu', /\bsc_store\b/],
  ['test ödeme sayfası', /mock-checkout/],
  ['paket bağlantısı', /store\/package/],
  ['mağaza adresi ayarı', /STORE_PUBLIC_URL/],
];

const hitsIn = (files: string[]) => {
  const hits: string[] = [];
  for (const f of files)
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const [what, re] of PATTERNS) if (re.test(line)) hits.push(`${relative(APP, f)}:${i + 1}: ${what}`);
      });
  return hits;
};

describe('Uygulamada web mağazasının adresi yok (ödeme sayfasını açıksa sunucu verir)', () => {
  test('kaynak kodda (yazılar ve yorumlar dahil)', () => {
    assert.deepEqual(hitsIn(walk(join(APP, 'src')).filter((x) => /\.(ts|tsx|js|json)$/.test(x))), []);
  });

  test('uygulama ayarında', () => {
    assert.deepEqual(hitsIn(['app.json', 'package.json'].map((f) => join(APP, f))), []);
  });

  test('desenler gerçekten yakalar (kendi sınaması)', () => {
    const t = (s: string) => PATTERNS.some(([, re]) => re.test(s));
    for (const s of [
      'Linking.openURL("https://130-61-230-94.sslip.io/store")',
      "openURL('https://similarclub.online/store/package/500')",
      "fetch(`${API}/api/store/catalog`)",
      "router.push('/store/history')",
      'cookie: sc_store=abc',
      "openURL('https://similarclub.online/magaza/app?t=x')",
      'https://similarclub.online/magaza',
    ])
      assert.ok(t(s), s);
    for (const s of ["import { useApp } from '@/store';", 'https://play.google.com/store/account/subscriptions?package=x', 'Coins Bank hesabı', 'storeReview.requestReview()', "router.push('/magaza')", "router.push({ pathname: '/magaza', params: { hediye: id } })"])
      assert.ok(!t(s), s);
  });
});
