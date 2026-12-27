// The panel's still picture of each animated sticker (components/ReactionArt ANIM): the animation's first frame as a
// 192 px WebP beside its JSON. The emoji panel draws a whole page of them at once; as animations standing on their first
// frame, opening it unpacked 5.4 MB of animation data on the phone. Run after adding or changing an animation:
//
//   node scripts/emoji-stills.mjs        (needs lottie-web and puppeteer-core somewhere node finds them, e.g.
//                                         TOOLS=<folder with node_modules>, and Chrome at CHROME)
//
// tests/emoji-stills.test.ts fails when an animation has no still, or was changed after its still was made (stills.json).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const DIR = path.join(import.meta.dirname, '..', 'assets', 'reactions', 'duygu');
const need = createRequire(path.join(process.env.TOOLS || import.meta.dirname, 'x.js'));
const puppeteer = need('puppeteer-core');
const PX = 192;
/** Animations that open empty: how far in their still is taken (0–1). */
const AT = JSON.parse(fs.readFileSync(path.join(DIR, 'stills-at.json'), 'utf8'));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const tab = await browser.newPage();
await tab.setContent('<canvas></canvas>');
await tab.addScriptTag({ path: need.resolve('lottie-web/build/player/lottie_canvas.js') });
const made = {};
for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.json') && !n.startsWith('stills'))) {
  const id = f.slice(0, -5);
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  // Drawn at four times the size and halved twice: clean edges.
  const url = await tab.evaluate(
    async (data, px, at) => {
      const big = document.createElement('canvas');
      big.width = big.height = px * 4;
      const anim = lottie.loadAnimation({ renderer: 'canvas', loop: false, autoplay: false, animationData: data, rendererSettings: { context: big.getContext('2d'), clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' } });
      if (!anim.isLoaded) await new Promise((r) => anim.addEventListener('DOMLoaded', r));
      anim.goToAndStop(at * (anim.totalFrames - 1), true);
      let from = big;
      for (const size of [px * 2, px]) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(from, 0, 0, size, size);
        from = c;
      }
      anim.destroy();
      return from.toDataURL('image/webp', 0.92);
    },
    JSON.parse(text),
    PX,
    AT[id] ?? 0,
  );
  fs.writeFileSync(path.join(DIR, `${id}.webp`), Buffer.from(url.split(',')[1], 'base64'));
  made[id] = crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
}
fs.writeFileSync(path.join(DIR, 'stills.json'), `${JSON.stringify(made, null, 1)}\n`);
await browser.close();
console.log(Object.keys(made).length, 'stills');
