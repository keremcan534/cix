// The web coin store (server/api/web-store*.mjs, docs/WEB_MAGAZA.md) is never reached from the app: Google Play and
// the App Store don't allow an app to send people to a payment outside their billing. No address of the store's pages
// (/store, /store/package/<code>), none of its routes (/api/store/…), its session cookie or the mock's payment page
// may appear in the app's code, strings or config. (The in-app Coins Bank screen, coins-bank.tsx, is another thing:
// people who sell coins by message, not the web store.) Linking to it from the app is a decision for the owners,
// after the stores' rules are checked, not a change to this test.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, test } from 'node:test';

const APP = resolve(import.meta.dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

const PATTERNS: [string, RegExp][] = [
  // A web address whose path is /store or under it (Google Play's own pages excepted).
  ['web mağaza adresi', /https?:\/\/(?!play\.google\.com\/)[^\s'"`]*\/store(?=[/'"`?#\s]|$)/i],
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

describe('Uygulama web mağazasına bağlantı vermez', () => {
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
    ])
      assert.ok(t(s), s);
    for (const s of ["import { useApp } from '@/store';", 'https://play.google.com/store/account/subscriptions?package=x', 'Coins Bank hesabı', 'storeReview.requestReview()'])
      assert.ok(!t(s), s);
  });
});
