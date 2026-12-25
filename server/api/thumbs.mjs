// Small pictures for phones.
//
// People's photos and room covers (PHOTO): a list draws dozens of 640-800 px photos at 40-90 dp. The app asks for
// `?w=320` where it draws one small (app lib/small-photo; an older app never does and gets the photo as before): the
// shorter side becomes 320 px, the phone's own data in the file (place, camera) is left out. A moving picture, one over
// 4096 x 4096 or a kind Pillow isn't given goes out as it is. A deleted file's small copy is deleted with it.
//
// Gift icons. The panel's icons are kept up to 1024 px and 1 MB, and the gift box draws every one of
// them at 44 dp: 83 icons were 55 MB to download and about 4 MB of memory each once drawn (owners, 3 Dec 2026: the gift
// box opened late, the app got slow). The catalog names them with `?w=320` (thumbUrl); GET /api/media/f/<key>?w=320
// (index.mjs) sends a 320 px WebP made once (tools/thumb.py) and kept in THUMBS_DIR (compose.yaml: a volume, so a
// deploy doesn't empty it), else this machine's temporary folder. When it can't be made (no Pillow, a storage that
// doesn't answer) the picture goes out as it is.
//
// Shop frames (FRAME, `?w=640`). A frame's still picture is a PNG up to 1024 px: 176 of them were 37 MB (26 Dec 2026),
// up to 587 KB each, and Çarşı draws a page of them. The catalog names them with `?w=640` (frameUrl): the same picture
// as a WebP, no bigger than 640 px a side (it is drawn at 200 dp at most) at a quality the eye can't tell from the PNG, a third
// of the bytes or less.
//
// Every icon and frame in the catalog has its small copy made ahead (warmThumbs, startThumbWarm): the first phone to
// ask after an upload or on a new volume doesn't wait for it.
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { env } from './core.mjs';
import { keyOf, onFilesRemoved, readStored, sendFile } from './media.mjs';

export const THUMB_PX = 320;
/** A shop frame's (FRAME): it is drawn large too, so it keeps its size and only sheds the PNG's weight. */
export const FRAME_PX = 640;
const PYTHON = env.PYTHON || 'python3';
const TOOL = path.join(import.meta.dirname, 'tools', 'thumb.py');
const TMP_DIR = path.join(os.tmpdir(), 'similar-thumbs');
/** The folder for the small copies: `want` (THUMBS_DIR) when this process can write in it, else the temporary
 *  folder (a volume mounted with another owner must not leave every phone with whole photos and icons). */
export function thumbsDir(want = env.THUMBS_DIR) {
  if (!want) return TMP_DIR;
  try {
    fs.mkdirSync(want, { recursive: true });
    fs.accessSync(want, fs.constants.W_OK);
    return want;
  } catch (e) {
    console.error('thumbs folder not writable, using the temporary one', e?.code ?? e?.name);
    return TMP_DIR;
  }
}
const DIR = thumbsDir();
const MAX_BYTES = 10 * 1024 * 1024;
/** Gift icons: staff's own files. */
const KEY = /^gifticon\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(png|webp)$/;
/** Photos people upload that lists draw small: an avatar, a room's card picture (HEIC isn't read here). */
const PHOTO = /^(avatar|roomcover)\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(jpg|png|webp)$/;
/** The shop's still pictures: a frame's, an entry effect's shelf icon. */
const FRAME = /^shopframe\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,80}\.(png|webp)$/;
const PHOTO_BYTES = 5 * 1024 * 1024;
const isThumbKey = (key) => KEY.test(key) || PHOTO.test(key) || FRAME.test(key);
const pxOf = (key) => (FRAME.test(key) ? FRAME_PX : THUMB_PX);

/** A gift icon's address as a phone loads it: the small one, where it is a stored icon. */
export const thumbUrl = (url) => (typeof url === 'string' && !url.includes('?') && KEY.test(url.slice(Math.max(0, url.indexOf('gifticon/')))) ? `${url}?w=${THUMB_PX}` : url);
/** A shop frame's still picture (or an entry effect's icon) as a phone loads it: its light copy. */
export const frameUrl = (url) => (typeof url === 'string' && !url.includes('?') && FRAME.test(url.slice(Math.max(0, url.indexOf('shopframe/')))) ? `${url}?w=${FRAME_PX}` : url);
/** Whether GET /api/media/f/<key>?w= asks for a small picture this server makes. */
export const wantsThumb = (key, w) => isThumbKey(key) && w === String(pxOf(key));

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

const convert = (src, out, key) =>
  new Promise((resolve) => {
    let child;
    try {
      child = spawn(PYTHON, ['-I', TOOL, src, out, '--px', String(pxOf(key)), ...(PHOTO.test(key) ? ['--photo'] : FRAME.test(key) ? ['--frame'] : [])], { stdio: 'ignore', windowsHide: true });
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
  const photo = PHOTO.test(key);
  const work = `${file}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    await fs.promises.mkdir(DIR, { recursive: true });
    await fs.promises.writeFile(`${work}.src`, await readStored(key, photo ? PHOTO_BYTES : MAX_BYTES));
    if (!(await convert(`${work}.src`, `${work}.webp`, key))) return false;
    await fs.promises.rename(`${work}.webp`, file);
    // The first one a process makes too: the folder outlives the process (THUMBS_DIR), which may never make 500.
    if (++made % PRUNE_EVERY === 1) void prune();
    return true;
  } catch {
    return false;
  } finally {
    await Promise.all([`${work}.src`, `${work}.webp`].map((f) => fs.promises.rm(f, { force: true }).catch(() => {})));
  }
}

/** The folder keeps at most this many small pictures (about 15 KB each); the ones made longest ago go first. */
const KEEP = 20_000;
const PRUNE_EVERY = 500;
/** A small copy (fileOf), and the two files of one being made (make: the stored file, Pillow's output). Only these
 *  names are ever removed here: THUMBS_DIR is a setting, and a folder named in it by mistake keeps its own files. */
const COPY = /^[0-9a-f]{64}\.webp$/;
const WORK = /^[0-9a-f]{64}\.webp\.[0-9a-f]{12}\.(src|webp)$/;
/** A copy being made is a read and at most a 20 s conversion old. One older was left by a process stopped mid-copy (a
 *  deploy gives 15 s and doesn't wait for conversions); in THUMBS_DIR it would stay, up to 10 MB a file, for good. */
const LEFTOVER_MS = 60 * 60_000;
let made = 0;
async function prune() {
  try {
    const names = await fs.promises.readdir(DIR);
    const aged = (list) => Promise.all(list.map(async (n) => ({ n, at: (await fs.promises.stat(path.join(DIR, n)).catch(() => null))?.mtimeMs ?? 0 })));
    for (const { n, at } of await aged(names.filter((n) => WORK.test(n)))) {
      if (Date.now() - at > LEFTOVER_MS) await fs.promises.rm(path.join(DIR, n), { force: true });
    }
    const copies = names.filter((n) => COPY.test(n));
    if (copies.length <= KEEP) return;
    const all = await aged(copies);
    all.sort((a, b) => a.at - b.at);
    for (const { n } of all.slice(0, all.length - KEEP)) await fs.promises.rm(path.join(DIR, n), { force: true });
  } catch (e) {
    console.error('thumb prune', e?.code ?? e?.name);
  }
}

// Kept across deploys: a change to what tools/thumb.py makes needs a new name here, or the old copies stay.
const fileOf = (key) => path.join(DIR, `${crypto.createHash('sha256').update(`${pxOf(key)}:${key}`).digest('hex')}.webp`);
// A photo its owner removed, or a deleted account's: its small copy goes too (one being made just then as well).
// Only a process running this code removes copies in THUMBS_DIR. The deploy's own rollback runs the image that ran
// before it, which has this code once this has been deployed (and before, the volume is new and empty). Code without
// THUMBS_DIR brought back by hand would leave there the copies of photos deleted meanwhile, served again once this
// returns: empty the volume (docker volume rm similar_thumbs) before bringing this back.
onFilesRemoved(async (keys) => {
  for (const key of keys.filter(isThumbKey)) {
    await making.get(key)?.catch(() => {});
    await fs.promises.rm(fileOf(key), { force: true }).catch(() => {});
  }
});

const LATE = Symbol('late');
const WAIT_MS = 1000;
/** Past this many waiting, a photo isn't put in the line: it goes out whole. */
const QUEUE_MAX = 200;
async function thumbFile(key) {
  const file = fileOf(key);
  // An icon has nothing to stand in for it (whole ones are up to 1 MB each); a photo or a frame goes out whole meanwhile.
  const photo = !KEY.test(key);
  if (fs.existsSync(file)) return file;
  if (Date.now() - (failed.get(key) ?? -Infinity) < RETRY_MS) return null;
  let job = making.get(key);
  if (!job && photo && waiting.length >= QUEUE_MAX) return null;
  if (!job) {
    job = slot(() => make(key, file)).finally(() => making.delete(key));
    void job.then((ok) => {
      if (ok) return;
      if (failed.size > 1000) failed.clear();
      failed.set(key, Date.now());
    });
    making.set(key, job);
  }
  // A photo a screen waits for goes out whole when its small copy isn't ready soon (a photo nobody asked for small yet:
  // a new upload, a list of them at once, or every one on a new volume); the copy is there for the next one.
  const done = photo ? await Promise.race([job, sleep(WAIT_MS, LATE, { ref: false })]) : await job;
  return done === true ? file : null;
}

/** The whole file sent under the small copy's address is kept for as long as a failed copy waits for its next try,
 *  not for good: an HTTP cache (a browser, iOS) would keep the whole photo there and never ask for the small one.
 *  Android's image cache keeps what it got whatever this says, so the copies outlive deploys (THUMBS_DIR). */
const WHOLE_CACHE = `public, max-age=${RETRY_MS / 1000}`;
/**
 * Makes the small copies these stored pictures (gift icons, shop frames) don't have yet, one after another, so they never take both
 * places from a phone that waits. How many it made.
 */
export async function warmThumbs(urls, go = () => true) {
  let n = 0;
  for (const url of urls) {
    if (!go()) break;
    const key = typeof url === 'string' ? keyOf(url) : null;
    if (!key || !(KEY.test(key) || FRAME.test(key))) continue;
    const file = fileOf(key);
    if (fs.existsSync(file) || Date.now() - (failed.get(key) ?? -Infinity) < RETRY_MS) continue;
    let job = making.get(key);
    if (!job) {
      job = slot(() => make(key, file)).finally(() => making.delete(key));
      making.set(key, job);
    }
    if (await job) n++;
    else failed.set(key, Date.now());
  }
  return n;
}
let warmTimer = null;
let warming = false;
/** Keeps the catalog's pictures ready: `urls()` gives them now; looked at soon after the start, then every minute. */
export function startThumbWarm(urls, everyMs = 60_000) {
  if (warmTimer) return;
  warmTimer = setInterval(async () => {
    if (warming) return;
    warming = true;
    try {
      await warmThumbs(urls(), () => warmTimer !== null);
    } catch (e) {
      console.error('thumb warm', e?.code ?? e?.name);
    } finally {
      warming = false;
    }
  }, everyMs);
  warmTimer.unref();
}
export function stopThumbWarm() {
  clearInterval(warmTimer);
  warmTimer = null;
}
/** GET or HEAD /api/media/f/<key>?w=320 (a shop frame: ?w=640). */
export async function sendThumb(req, res, key) {
  const file = await thumbFile(key);
  const buf = file ? await fs.promises.readFile(file).catch(() => null) : null;
  if (res.destroyed) return;
  if (!buf) return sendFile(req, res, key, { cache: WHOLE_CACHE });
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
