// Makes the web store's link preview pictures (Open Graph, 1200×630 JPEG) into store-web/og/: tier-0.jpg for the
// store, tier-1..9.jpg for a package by its size (web-store-pages.mjs tierOf). No price or amount on them: a price
// staff change in the panel never leaves an old picture behind; WhatsApp shows the amount and price from the page's
// title under the picture. Run by hand after the art changes (needs Playwright's Chromium):
//   cd server/api && node tools/store-og.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const DIR = path.join(import.meta.dirname, '..', 'store-web');
const data = (rel, type) => `data:${type};base64,${fs.readFileSync(path.join(DIR, rel)).toString('base64')}`;

const fonts = `
@font-face { font-family: U; src: url(${data('fonts/unbounded-latin.woff2', 'font/woff2')}); font-weight: 500 800; }
@font-face { font-family: U; src: url(${data('fonts/unbounded-tr.woff2', 'font/woff2')}); font-weight: 500 800; unicode-range: U+011E-011F, U+0130-0131, U+015E-015F; }
@font-face { font-family: O; src: url(${data('fonts/onest-latin.woff2', 'font/woff2')}); font-weight: 400 700; }
@font-face { font-family: O; src: url(${data('fonts/onest-tr.woff2', 'font/woff2')}); font-weight: 400 700; unicode-range: U+011E-011F, U+0130-0131, U+015E-015F; }`;

function page(tier) {
  const art = tier === 0 ? data('img/coin.webp', 'image/webp') : data(`img/pack-${tier}.webp`, 'image/webp');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${fonts}
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; background: #140a22; color: #f6efff; font-family: O, sans-serif; }
  .bg { position: absolute; inset: 0; background:
      radial-gradient(60% 80% at 78% 40%, rgba(246, 189, 96, .22), transparent 60%),
      radial-gradient(90% 90% at 100% 0%, rgba(126, 64, 196, .55), transparent 62%),
      radial-gradient(70% 70% at 0% 100%, rgba(86, 34, 140, .5), transparent 60%); }
  .rim { position: absolute; inset: 28px; border: 2px solid rgba(246, 189, 96, .28); border-radius: 36px; }
  .text { position: absolute; left: 84px; top: 92px; width: 560px; }
  .brand { display: flex; align-items: center; gap: 16px; }
  .brand img { width: 56px; height: 56px; }
  .brand b { font: 650 34px U, sans-serif; letter-spacing: -.01em; }
  .brand span { color: #bca9d9; font-size: 24px; margin-left: 4px; }
  h1 { margin-top: 64px; font: 700 64px/1.06 U, sans-serif; letter-spacing: -.03em; }
  p { margin-top: 26px; color: #bca9d9; font-size: 28px; line-height: 1.4; }
  .art { position: absolute; right: 90px; top: 115px; width: 400px; height: 400px; filter: drop-shadow(0 30px 60px rgba(246, 189, 96, .4)); image-rendering: auto; }
  </style></head><body><div class="bg"></div><div class="rim"></div>
  <div class="text">
    <div class="brand"><img src="${data('img/logo.webp', 'image/webp')}"><b>SimilarClub</b><span>Coins Bank</span></div>
    <h1>Jetonlar doğrudan hesabına</h1>
    <p>Ödeme, ödeme kuruluşunun sayfasında. Onaylanınca jetonlar SimilarClub hesabına yüklenir.</p>
  </div>
  <img class="art" src="${art}"></body></html>`;
}

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
fs.mkdirSync(path.join(DIR, 'og'), { recursive: true });
for (let tier = 0; tier <= 9; tier++) {
  await tab.setContent(page(tier), { waitUntil: 'load' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: path.join(DIR, 'og', `tier-${tier}.jpg`), type: 'jpeg', quality: 86 });
}
await browser.close();
console.log('store-web/og: tier-0..9.jpg');
