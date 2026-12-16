// Hareketli görseller (Rütbe: hareketli profil fotoğrafı, dinamik oda kapağı; docs/RUTBE_MOTORU.md). The phone uploads
// a short video or a GIF (media.mjs kind 'animsrc'); this server reads it back, checks what it really is from its bytes
// (never from what the phone named), and makes from it a square, silent, looping animated WebP within the limits the
// live rule gives (seconds, kilobytes, pixels), plus a still JPEG of its first frame where one is wanted (an older app
// shows that one). The WebP made is checked again from its bytes (RIFF/WEBP with the animation flag, its canvas, the sum
// of its frames' durations) before it is stored. The source leaves the storage whatever happens.
//
// ffmpeg and ffprobe (FFMPEG / FFPROBE, as custom-gifts.mjs; the Dockerfile installs them) do the work, one conversion
// at a time (the API has one core), with a short queue; past it the person is asked to try again in a moment.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { HttpError, env } from './core.mjs';
import { downloadStored, keyOf, kindMax, removeFiles, verifyUpload, writeStored } from './media.mjs';

const FFMPEG = env.FFMPEG || 'ffmpeg';
const FFPROBE = env.FFPROBE || 'ffprobe';
/** Frames a second of what is made (first try; a file over the size cap is made again with fewer). */
const FPS = 15;
/** A source smaller than this on its shorter side is refused (it would look blurred on a profile). */
export const MIN_SOURCE_PX = 64;
const MAX_SOURCE_PX = 8192;

/** Runs a program; resolves with its exit code, stdout (up to `keep` bytes) and the end of stderr. Never through a shell. */
function run(cmd, args, { timeout = 60_000, keep = 1 << 20 } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      return resolve({ code: -1, out: Buffer.alloc(0), err: String(e?.message ?? e) });
    }
    // Conversions give way to the API's own work.
    if (child.pid) {
      try {
        os.setPriority(child.pid, 10);
      } catch {}
    }
    const out = [];
    let size = 0;
    let err = '';
    child.stdout.on('data', (d) => {
      if (size < keep) out.push(d);
      size += d.length;
    });
    child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    const t = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('error', (e) => {
      clearTimeout(t);
      resolve({ code: -1, out: Buffer.alloc(0), err: String(e?.message ?? e) });
    });
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ code: code ?? -1, out: Buffer.concat(out).subarray(0, keep), err });
    });
  });
}

let tools = null;
/** Whether ffmpeg (with the animated WebP encoder) and ffprobe run here (asked once). */
export const canAnimate = () =>
  (tools ??= Promise.all([run(FFMPEG, ['-hide_banner', '-encoders'], { timeout: 10_000, keep: 1 << 21 }), run(FFPROBE, ['-version'], { timeout: 10_000 })]).then(
    ([a, b]) => a.code === 0 && b.code === 0 && a.out.toString('utf8').includes('libwebp_anim'),
  ));

// --- What a file really is, from its bytes ------------------------------------------------------------------------
/** A source's kind from its first bytes: 'mp4' (MP4 / QuickTime), 'webm', 'gif', or null. */
export function sourceKind(head) {
  if (!Buffer.isBuffer(head) || head.length < 12) return null;
  if (head.subarray(0, 6).toString('latin1') === 'GIF87a' || head.subarray(0, 6).toString('latin1') === 'GIF89a') return 'gif';
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';
  // ISO media (MP4, QuickTime): a box whose type is one of these comes first.
  if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(head.subarray(4, 8).toString('latin1'))) return 'mp4';
  return null;
}

/**
 * A WebP read from its bytes: { animated, width, height, frames, ms } or null when it isn't one. `ms`: the sum of its
 * frames' durations (an animated one), 0 for a still one.
 */
export function webpInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 30) return null;
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return null;
  if (buf.readUInt32LE(4) + 8 > buf.length) return null;
  const u24 = (o) => buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16);
  let width = 0;
  let height = 0;
  let animated = false;
  let frames = 0;
  let ms = 0;
  for (let o = 12; o + 8 <= buf.length; ) {
    const type = buf.toString('latin1', o, o + 4);
    const size = buf.readUInt32LE(o + 4);
    const body = o + 8;
    if (body + size > buf.length) return null;
    if (type === 'VP8X' && size >= 10) {
      animated = (buf[body] & 0x02) !== 0;
      width = u24(body + 4) + 1;
      height = u24(body + 7) + 1;
    } else if (type === 'ANMF' && size >= 16) {
      frames += 1;
      ms += u24(body + 12);
    } else if (type === 'VP8 ' && size >= 10 && !width) {
      width = buf.readUInt16LE(body + 6) & 0x3fff;
      height = buf.readUInt16LE(body + 8) & 0x3fff;
    } else if (type === 'VP8L' && size >= 5 && !width) {
      const b = buf.readUInt32LE(body + 1);
      width = (b & 0x3fff) + 1;
      height = ((b >> 14) & 0x3fff) + 1;
    }
    o = body + size + (size & 1);
  }
  if (!width || !height) return null;
  return { animated: animated && frames > 0, width, height, frames, ms };
}

/** A still picture's type and size from its bytes (JPEG, PNG, WebP): { type, width, height, animated } or null. */
export function imageInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') {
    // An APNG (acTL before the first IDAT) moves: not a still picture.
    const idat = buf.indexOf('IDAT', 8, 'latin1');
    const actl = buf.indexOf('acTL', 8, 'latin1');
    return { type: 'image/png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), animated: actl > 0 && (idat < 0 || actl < idat) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let o = 2; o + 9 < buf.length; ) {
      if (buf[o] !== 0xff) return null;
      const marker = buf[o + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        o += 2;
        continue;
      }
      const len = buf.readUInt16BE(o + 2);
      // Start of frame (baseline, progressive …; not DHT 0xC4, JPG 0xC8, DAC 0xCC).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { type: 'image/jpeg', width: buf.readUInt16BE(o + 7), height: buf.readUInt16BE(o + 5), animated: false };
      o += 2 + len;
    }
    return null;
  }
  const w = webpInfo(buf);
  return w ? { type: 'image/webp', width: w.width, height: w.height, animated: w.animated } : null;
}

// --- One at a time ---------------------------------------------------------------------------------------------
const QUEUE_MAX = Math.max(1, Number(env.ANIM_QUEUE_MAX) || 3);
let running = 0;
const waiting = [];
async function slot(fn) {
  if (running >= 1) {
    if (waiting.length >= QUEUE_MAX) throw Object.assign(new HttpError(503, 'Şu an çok sayıda hareketli görsel hazırlanıyor; biraz sonra tekrar dene'), { extra: { code: 'busy' } });
    await new Promise((resolve) => waiting.push(resolve));
  }
  running += 1;
  try {
    return await fn();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

const temp = async (fn) => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'similar-anim-'));
  try {
    return await fn(dir);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
};
const bad = (message, code = 'bad_media') => Object.assign(new HttpError(400, message), { extra: { code } });
const kb = (n) => Math.ceil(n / 1024).toLocaleString('tr-TR');

/** ffprobe's video stream of `file`: { width, height, seconds } or a 400. */
async function probeVideo(file) {
  const r = await run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name:format=duration', '-of', 'json', file], { timeout: 30_000 });
  let j = null;
  try {
    j = r.code === 0 ? JSON.parse(r.out.toString('utf8')) : null;
  } catch {}
  const v = j?.streams?.[0];
  if (!v || !(v.width > 0) || !(v.height > 0)) throw bad('Video okunamadı: dosya bozuk ya da bu biçim desteklenmiyor. Başka bir video ya da GIF seç.');
  return { width: Number(v.width), height: Number(v.height), seconds: Number(j?.format?.duration) || 0 };
}

/**
 * The tries, best first: quality, frames a second and size. A file over the cap is made again with the next one; the
 * last are smaller so a busy clip still fits.
 */
const TRIES = [
  { q: 72, fps: FPS, scale: 1 },
  { q: 58, fps: 12, scale: 1 },
  { q: 45, fps: 10, scale: 1 },
  { q: 40, fps: 10, scale: 0.75 },
  { q: 30, fps: 8, scale: 0.6 },
];

/**
 * Makes an animated WebP (and, with `still`, a JPEG of its first frame) from the person's uploaded source `srcUrl`
 * (media kind 'animsrc', theirs). `limits`: { maxSeconds, maxKb, maxPx }. Stores what it made as `kind`/<uid>/… (and the
 * first frame as `still`/<uid>/… when `still` names a kind) and
 * resolves with { animUrl, stillUrl, width, height, ms, bytes }. Throws a 400 that says what to do for a file that
 * isn't a short video or GIF, or that can't be made to fit; a 503 when this server can't convert. The source is deleted.
 */
export async function makeAnimated(srcUrl, uid, { maxSeconds, maxKb, maxPx }, { kind, still = false }) {
  const key = typeof srcUrl === 'string' && srcUrl.length <= 500 ? keyOf(srcUrl, uid) : null;
  if (!key || !key.startsWith('animsrc/')) throw bad('Videoyu ya da GIF’i uygulamadan yükleyip tekrar dene', 'bad_upload');
  try {
    if (!(await canAnimate())) throw Object.assign(new HttpError(503, 'Hareketli görsel şu an hazırlanamıyor; biraz sonra tekrar dene'), { extra: { code: 'convert_off' } });
    await verifyUpload(srcUrl, 'animsrc');
    return await slot(() =>
      temp(async (dir) => {
        const src = path.join(dir, 'src');
        try {
          await downloadStored(key, src, kindMax('animsrc'));
        } catch (e) {
          if (/larger than allowed/.test(String(e?.message))) throw bad(`Dosya en fazla ${kb(kindMax('animsrc'))} KB olabilir`);
          if (/storage read 404/.test(String(e?.message))) throw bad('Dosya yüklenmemiş, tekrar dene', 'bad_upload');
          throw new HttpError(502, 'Depoya şu an ulaşılamıyor, biraz sonra tekrar dene');
        }
        const fd = await fs.promises.open(src, 'r');
        const head = Buffer.alloc(16);
        try {
          await fd.read(head, 0, 16, 0);
        } finally {
          await fd.close();
        }
        if (!sourceKind(head)) throw bad('Bu dosya bir video ya da GIF değil. Kısa bir video (MP4, MOV, WebM) ya da GIF seç.');
        const v = await probeVideo(src);
        const short = Math.min(v.width, v.height);
        if (short < MIN_SOURCE_PX) throw bad(`Görüntü çok küçük (${v.width} × ${v.height}); en az ${MIN_SOURCE_PX} piksel olmalı`);
        if (Math.max(v.width, v.height) > MAX_SOURCE_PX) throw bad(`Görüntü çok büyük (${v.width} × ${v.height})`);
        const cap = maxKb * 1024;
        const side = Math.min(maxPx, short);
        let made = null;
        for (const t of TRIES) {
          const px = Math.max(MIN_SOURCE_PX, Math.floor((side * t.scale) / 2) * 2);
          const out = path.join(dir, `out-${t.q}-${t.fps}-${px}.webp`);
          const r = await run(
            FFMPEG,
            ['-v', 'error', '-y', '-t', String(maxSeconds), '-i', src, '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf', `fps=${t.fps},crop='min(iw,ih)':'min(iw,ih)',scale=${px}:${px}:flags=lanczos,format=yuv420p`, '-frames:v', String(maxSeconds * t.fps), '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', String(t.q), '-compression_level', '4', '-loop', '0', '-f', 'webp', out],
            { timeout: 120_000, keep: 0 },
          );
          if (r.code !== 0) {
            console.error('animated webp ffmpeg', r.code, r.err.slice(-300));
            throw bad('Video okunamadı: dosya bozuk ya da bu biçim desteklenmiyor. Başka bir video ya da GIF seç.');
          }
          const buf = await fs.promises.readFile(out);
          if (buf.length <= cap) {
            made = buf;
            break;
          }
        }
        if (!made) throw bad(`Hareketli görsel ${kb(cap)} KB’a sığmadı. Daha kısa ya da daha sade bir video seç.`, 'too_big');
        // What was made, checked from its bytes like anything a phone sent.
        const info = webpInfo(made);
        if (!info?.animated || info.frames < 2) throw bad('Bu dosyada hareket yok. Kısa bir video ya da hareketli GIF seç.', 'not_animated');
        if (info.width > maxPx || info.height > maxPx) throw new Error(`animated webp ${info.width}x${info.height} over ${maxPx}`);
        if (info.ms > maxSeconds * 1000 + 250) throw new Error(`animated webp ${info.ms} ms over ${maxSeconds} s`);
        const name = `${Date.now().toString(36)}-${crypto.randomBytes(9).toString('base64url')}`;
        let stillBuf = null;
        if (still) {
          const jpg = path.join(dir, 'still.jpg');
          const r = await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-an', '-map_metadata', '-1', '-vf', `crop='min(iw,ih)':'min(iw,ih)',scale=${info.width}:${info.height}:flags=lanczos`, '-frames:v', '1', '-q:v', '3', '-f', 'image2', '-c:v', 'mjpeg', jpg], { timeout: 60_000, keep: 0 });
          stillBuf = r.code === 0 ? await fs.promises.readFile(jpg).catch(() => null) : null;
          if (imageInfo(stillBuf)?.type !== 'image/jpeg') throw new Error(`still frame failed ${r.code} ${r.err.slice(-200)}`);
        }
        const animUrl = await writeStored(`${kind}/${uid}/${name}.webp`, made, 'image/webp');
        const stillUrl = stillBuf ? await writeStored(`${still}/${uid}/${name}.jpg`, stillBuf, 'image/jpeg') : null;
        return { animUrl, stillUrl, width: info.width, height: info.height, ms: info.ms, bytes: made.length };
      }),
    );
  } finally {
    // The source is never kept: it was only the way in.
    removeFiles([srcUrl], uid);
  }
}

