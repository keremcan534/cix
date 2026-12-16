// The coin top-up's cash sound (owners, 16 Dec 2026: a money sound when coins arrive): a short "cha-ching" made here
// from sine partials and filtered noise, so no licence is needed. Writes app/assets/sounds/kasa.wav (44 100 Hz, mono,
// 16-bit, under a second; the notification channel "Jeton yükleme" and the open app play it: lib/coin-sound,
// lib/push). Peak about 70 % of full scale: a notification, louder than the room entry tunes but never harsh.
// Run from app/: node scripts/make-coin-sound.mjs
import fs from 'node:fs';
import path from 'node:path';

const RATE = 44_100;
const SECONDS = 0.95;
const OUT = path.join(import.meta.dirname, '..', 'assets', 'sounds', 'kasa.wav');

/** A seeded random number generator (the same file every run). */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const rand = rng(1604);
const buf = new Float32Array(Math.round(SECONDS * RATE));
const add = (start, dur, voice) => {
  const a = Math.round(start * RATE);
  const n = Math.min(buf.length - a, Math.round(dur * RATE));
  for (let i = 0; i < n; i++) buf[a + i] += voice(i / RATE);
};

// "Cha": the drawer's metal click, a short burst of bright noise (a one-pole high-pass), falling fast.
{
  let last = 0;
  let prev = 0;
  add(0, 0.07, (t) => {
    const x = rand() * 2 - 1;
    const hp = 0.82 * (prev + x - last);
    last = x;
    prev = hp;
    return hp * Math.exp(-t * 70) * 0.55;
  });
}

// "Ching": two bell strikes, the second a little higher, each a few inharmonic partials ringing down.
const bell = (f, gain) => (t) => {
  const partials = [
    [1, 1, 5.5],
    [2.32, 0.5, 8],
    [3.94, 0.28, 11],
    [5.41, 0.16, 15],
  ];
  let v = 0;
  for (const [m, a, d] of partials) v += a * Math.sin(2 * Math.PI * f * m * t) * Math.exp(-t * d);
  // A soft 3 ms attack, so the strike clicks without a pop.
  return v * Math.min(1, t / 0.003) * gain;
};
add(0.06, 0.85, bell(1568, 0.55)); // G6
add(0.19, 0.75, bell(2093, 0.7)); // C7

// Coins settling: a handful of tiny high clinks after the bell.
for (let i = 0; i < 7; i++) {
  const at = 0.12 + rand() * 0.38;
  const f = 3800 + rand() * 2600;
  add(at, 0.09, (t) => Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 55) * (0.12 + rand() * 0.02));
}

/** Normalised to `peak`, faded out over the last 0.15 s, written as 16-bit PCM WAV. */
function wav(file, peak = 0.7) {
  let max = 0;
  for (const x of buf) max = Math.max(max, Math.abs(x));
  const k = max ? peak / max : 1;
  const fade = Math.round(0.15 * RATE);
  const pcm = Buffer.alloc(buf.length * 2);
  for (let i = 0; i < buf.length; i++) {
    const f = i > buf.length - fade ? (buf.length - i) / fade : 1;
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * k * f)) * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([h, pcm]));
}

wav(OUT);
console.log(`${path.relative(process.cwd(), OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
