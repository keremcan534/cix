// Web mağazası end to end in a real browser (Chromium through Playwright), on a phone-sized screen with WhatsApp's
// in-app browser's user agent: open the store, sign in with the code the app shows, pick a package, accept the terms,
// pay on the mock's page, come back to a credited order, its receipt and the history. No page may scroll sideways
// (375 and 320 px wide), log an error or break the Content-Security-Policy. Skipped where Playwright and its Chromium
// aren't installed (CI's server job): run it where they are (docs/WEB_MAGAZA.md › Testler).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { startApi } from './harness.mjs';
import { SECRET, buyer, codeOf, coinsOf, setStore, staffOf } from './web-store-kit.mjs';

let playwright = null;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {}

const WHATSAPP_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 WhatsApp/2.24.25.78';

const h = playwright ? startApi({ STORE_MOCK_SECRET: SECRET, STORE_RECONCILE_MS: '0', STORE_SETTINGS_CACHE_MS: '0', RATE_STORE_ORDERS: '1000', RATE_STORE_LOGIN: '1000' }) : null;

describe('Web mağazası tarayıcıda (telefon, WhatsApp içi tarayıcı)', { skip: playwright ? false : 'Playwright yok' }, () => {
  test('mağazayı aç, giriş yap, paket seç, öde, makbuzu gör', { timeout: 120_000 }, async () => {
    let browser;
    try {
      browser = await playwright.chromium.launch();
    } catch (e) {
      // Playwright without its browser: nothing to run here.
      return void console.error('Chromium açılamadı, test atlandı:', e.message.split('\n')[0]);
    }
    try {
      const admin = await staffOf(h);
      await setStore(h, admin, { enabled: true, risk: { holdScore: 500, blockScore: 600 } });
      const ada = await buyer(h, 'Ada Yılmaz');

      const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, userAgent: WHATSAPP_ANDROID, isMobile: true, hasTouch: true, locale: 'tr-TR', deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const problems = [];
      page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
      page.on('pageerror', (e) => problems.push(`page: ${e.message}`));
      page.on('requestfailed', (r) => problems.push(`istek: ${r.url()} ${r.failure()?.errorText}`));
      /** The page doesn't scroll sideways at its width, nor at 320 px (the smallest phones). */
      const fits = async (where) => {
        for (const width of [375, 320]) {
          await page.setViewportSize({ width, height: 740 });
          const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          assert.ok(over <= 0, `${where}: ${width} px genişlikte ${over} px yana taşıyor`);
        }
        await page.setViewportSize({ width: 375, height: 740 });
      };

      // Home: packages, and nothing over the edge.
      await page.goto(`${h.base}/store`);
      assert.equal(await page.getAttribute('html', 'lang'), 'tr');
      assert.equal(await page.locator('.packs li').count(), 5);
      await fits('ana sayfa');

      // A package's link as WhatsApp would open it: signed out, a sign-in button that comes back here.
      await page.goto(`${h.base}/store/package/1000`);
      await fits('paket');
      await page.click('a.btn[href^="/store/login"]');
      await page.waitForURL(/\/store\/login\?next=/);
      await fits('giriş');
      await page.fill('input[name="publicNo"]', ada.no);
      await page.click('.login-start button[type="submit"]');
      await page.waitForSelector('.login-verify:not([hidden])');
      // The masked name before the code: the person sees it's their account.
      assert.equal((await page.textContent('.login-verify .acct-name')).trim(), 'A** Y*****');
      await page.fill('input[name="code"]', await codeOf(h, ada.user.id));
      await page.click('.login-verify button[type="submit"]');
      await page.waitForURL(`${h.base}/store/package/1000`);
      await fits('paket (girişli)');

      // Without the two consents: nothing is sent.
      await page.click('form.buy button[type="submit"]');
      await page.waitForSelector('form.buy .form-error:not([hidden])');
      assert.equal(await h.sql.query('SELECT 1 FROM store_orders').then((r) => r.rowCount), 0);
      await page.check('input[name="terms"]');
      await page.check('input[name="instant"]');
      await page.click('form.buy button[type="submit"]');
      // The mock's "payment page": buttons only, no card field.
      await page.waitForURL(/\/store\/mock-checkout\//);
      await fits('ödeme (test)');
      assert.equal(await page.locator('input[autocomplete^="cc-"]').count(), 0);
      await page.click('button[data-outcome="paid"]');
      await page.waitForURL(/\/store\/order\/SC-/);
      await page.waitForSelector('.state-ok', { timeout: 15_000 });
      await fits('sipariş');
      assert.equal(await coinsOf(h, ada.user.id), 1000);

      await page.click('a[href^="/store/receipt/"]');
      await page.waitForURL(/\/store\/receipt\/SC-/);
      assert.match(await page.textContent('.slip-amount'), /1\.000 jeton/);
      await fits('makbuz');
      await page.goto(`${h.base}/store/history`);
      assert.equal(await page.locator('.orders li').count(), 1);
      await fits('geçmiş');

      // English, kept for the next page.
      await page.click('a.top-link[hreflang="en"]');
      await page.waitForURL(/lang=en/);
      assert.equal(await page.getAttribute('html', 'lang'), 'en');
      await page.goto(`${h.base}/store`);
      assert.equal(await page.getAttribute('html', 'lang'), 'en');
      await fits('home (en)');

      // A legal page, long text on a narrow screen.
      await page.goto(`${h.base}/store/legal/mesafeli-satis?lang=tr`);
      await fits('mesafeli satış');

      assert.deepEqual(problems, []);
    } finally {
      await browser.close();
    }
  });
});
