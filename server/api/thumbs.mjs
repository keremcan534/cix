// Small gift pictures for phones. The panel's icons are kept up to 1024 px and 1 MB, and the gift box draws every one of
// them at 44 dp: 83 icons were 55 MB to download and about 4 MB of memory each once drawn (owners, 3 Dec 2026: the gift
// box opened late, the app got slow). The catalog names them with `?w=320` (thumbUrl); GET /api/media/f/<key>?w=320
// (index.mjs) sends a 320 px WebP made once (tools/thumb.py) and kept in this machine's temporary folder. When it can't
// be made (no Pillow, a storage that doesn't answer) the picture goes out as it is.
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { env } from './core.mjs';
import { readStored, sendFile } from './media.mjs';

export const THUMB_PX = 320;
const PYTHON = env.PYTHON || 'python3';
const TOOL = path.join(import.meta.dirname, 'tools', 'thumb.py');
const DIR = path.join(os.tmpdir(), 'similar-thumbs');
const MAX_BYTES = 10 * 1024 * 1024;
/** Only gift icons: their addresses come from staff, so nobody can make the server work on arbitrary pictures. */
const KEY = /^gifticon\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(png|webp)$/;
const isThumbKey = (key) => KEY.test(key);

/** A gift icon's address as a phone loads it: the small one, where it is a stored icon. */
export const thumbUrl = (url) => (typeof url === 'string' && !url.includes('?') && KEY.test(url.slice(Math.max(0, url.indexOf('gifticon/')))) ? `${url}?w=${THUMB_PX}` : url);
/** Whether GET /api/media/f/<key>?w= asks for a small picture this server makes. */
export const wantsThumb = (key, w) => w === String(THUMB_PX) && isThumbKey(key);

const making = new Map();
let running = 0;
const waiting = [];
/** Two at a time: a phone asks for every icon of the gift box at once. */
async function slot(fn) {
  if (running >= 2) await new Promise((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

const convert = (src, out) =>
  new Promise((resolve) => {
    let child;
    try {
      child = spawn(PYTHON, ['-I', TOOL, src, out, '--px', String(THUMB_PX)], { stdio: 'ignore', windowsHide: true });
    } catch {
      return resolve(false);
    }
    const t = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.on('error', () => (clearTimeout(t), resolve(false)));
    child.on('close', (code) => (clearTimeout(t), resolve(code === 0)));
    try {
      os.setPriority(child.pid, 10);
    } catch {}
  });

/** Icons that can't be made small are not tried again for a while. */
const failed = new Map();
const RETRY_MS = 10 * 60_000;

async function make(key, file) {
  const work = `${file}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    await fs.promises.mkdir(DIR, { recursive: true });
    await fs.promises.writeFile(`${work}.src`, await readStored(key, MAX_BYTES));
    if (!(await convert(`${work}.src`, `${work}.webp`))) return false;
    await fs.promises.rename(`${work}.webp`, file);
    return true;
  } catch {
    return false;
  } finally {
    await Promise.all([`${work}.src`, `${work}.webp`].map((f) => fs.promises.rm(f, { force: true }).catch(() => {})));
  }
}

async function thumbFile(key) {
  const file = path.join(DIR, `${crypto.createHash('sha256').update(`${THUMB_PX}:${key}`).digest('hex')}.webp`);
  if (fs.existsSync(file)) return file;
  if (Date.now() - (failed.get(key) ?? -Infinity) < RETRY_MS) return null;
  let job = making.get(key);
  if (!job) {
    job = slot(() => make(key, file)).finally(() => making.delete(key));
    making.set(key, job);
  }
  if (await job) return file;
  if (failed.size > 1000) failed.clear();
  failed.set(key, Date.now());
  return null;
}

/** GET or HEAD /api/media/f/<key>?w=320. */
export async function sendThumb(req, res, key) {
  const file = await thumbFile(key);
  const buf = file ? await fs.promises.readFile(file).catch(() => null) : null;
  if (res.destroyed) return;
  if (!buf) return sendFile(req, res, key);
  res.writeHead(200, {
    'Content-Type': 'image/webp',
    'Content-Length': String(buf.length),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.end(req.method === 'HEAD' ? undefined : buf);
}
