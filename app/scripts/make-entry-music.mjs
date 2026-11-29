// Oda giriş müzikleri (the owners, 29 Nov 2026: "sesleri sen üretebilirsin"): five short original tunes synthesised
// here, so no licence is needed. Writes app/assets/sounds/rutbe-giris-<key>.wav (22 050 Hz, mono, 16-bit, under 4
// seconds, soft: the loudest sample is about half of full scale, so they never cover the room's voices). The keys are
// the server's ENTRY_MUSICS (server/api/rank-catalog.mjs). Run from app/: node scripts/make-entry-music.mjs
import fs from 'node:fs';
import path from 'node:path';

const RATE = 22_050;
const OUT = path.join(import.meta.dirname, '..', 'assets', 'sounds');
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
/** A seeded random number generator (the same file every run). */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** A buffer of `seconds` and a way to add a voice into it. */
function track(seconds) {
  const buf = new Float32Array(Math.round(seconds * RATE));
  const add = (start, dur, voice) => {
    const a = Math.round(start * RATE);
    const n = Math.min(buf.length - a, Math.round(dur * RATE));
    for (let i = 0; i < n; i++) buf[a + i] += voice(i / RATE, dur);
  };
  return { buf, add };
}
/** Attack-decay envelope. */
const env = (t, dur, attack = 0.01, release = 0.25) => Math.min(1, t / attack) * Math.min(1, Math.max(0, (dur - t) / release));

// A bright brass-like tone (a few harmonics, a little vibrato).
const brass = (f, gain = 0.25) => (t, dur) => {
  const v = 1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t);
  let s = 0;
  for (let k = 1; k <= 6; k++) s += Math.sin(2 * Math.PI * f * k * v * t) / k ** 1.3;
  return gain * s * env(t, dur, 0.03, 0.15);
};
// A bell (inharmonic partials, long decay).
const bell = (f, gain = 0.22) => (t) => {
  const p = [1, 2.76, 5.4, 8.93];
  let s = 0;
  p.forEach((r, i) => (s += Math.sin(2 * Math.PI * f * r * t) * Math.exp(-t * (2.2 + i * 1.6)) / (i + 1)));
  return gain * s * Math.min(1, t / 0.003);
};
// A plucked string (Karplus–Strong), rendered once per note.
function pluck(f, dur, gain = 0.35, seed = 1) {
  const r = rng(seed);
  const n = Math.round(dur * RATE);
  const p = Math.max(2, Math.round(RATE / f));
  const line = Float32Array.from({ length: p }, () => r() * 2 - 1);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i % p;
    const next = (j + 1) % p;
    out[i] = line[j];
    line[j] = 0.996 * 0.5 * (line[j] + line[next]);
  }
  return (t) => gain * out[Math.min(n - 1, Math.round(t * RATE))];
}
const soft = (f, gain = 0.12) => (t, dur) => gain * Math.sin(2 * Math.PI * f * t) * env(t, dur, 0.4, 0.8);

const TUNES = {
  // Zafer: a short fanfare, C major, ending on a held chord.
  zafer: () => {
    const { buf, add } = track(3.6);
    const notes = [[0, 60, 0.18], [0.2, 64, 0.18], [0.4, 67, 0.18], [0.6, 72, 0.5], [1.15, 67, 0.16], [1.33, 72, 0.9]];
    for (const [at, m, d] of notes) add(at, d, brass(hz(m)));
    for (const m of [60, 64, 67, 72]) add(2.2, 1.35, brass(hz(m), 0.12));
    return buf;
  },
  // Kristal: bells coming down and up, high and light.
  kristal: () => {
    const { buf, add } = track(3.4);
    [84, 79, 76, 79, 84, 88].forEach((m, i) => add(i * 0.32, 2.2, bell(hz(m))));
    add(1.9, 1.5, bell(hz(91), 0.16));
    return buf;
  },
  // Saray: a harp running up a major scale to a chord.
  saray: () => {
    const { buf, add } = track(3.8);
    [55, 59, 62, 67, 71, 74, 79, 83].forEach((m, i) => add(i * 0.17, 2.0, pluck(hz(m), 2.0, 0.3, i + 3)));
    for (const [i, m] of [67, 71, 74, 79].entries()) add(1.55 + i * 0.03, 2.2, pluck(hz(m), 2.2, 0.22, 20 + i));
    return buf;
  },
  // Yıldız: a soft rising pad with sparkles.
  yildiz: () => {
    const { buf, add } = track(3.6);
    for (const m of [60, 67, 72]) add(0, 3.5, soft(hz(m)));
    const r = rng(7);
    for (let i = 0; i < 14; i++) add(0.2 + i * 0.22, 0.9, bell(hz(84 + Math.floor(r() * 12)), 0.08));
    return buf;
  },
  // Davul: a drum roll into a big hit with a cymbal.
  davul: () => {
    const { buf, add } = track(3.0);
    const r = rng(11);
    const tom = (f, gain) => (t) => gain * Math.sin(2 * Math.PI * f * t * (1 - 0.35 * Math.min(1, t * 6))) * Math.exp(-t * 9);
    const noise = (gain, decay) => (t) => gain * (r() * 2 - 1) * Math.exp(-t * decay);
    [0, 0.25, 0.5, 0.62, 0.74, 0.86, 0.95, 1.04, 1.12, 1.2].forEach((at, i) => add(at, 0.5, tom(i % 2 ? 140 : 110, 0.4)));
    add(1.35, 1.2, tom(60, 0.55));
    add(1.35, 1.6, noise(0.18, 2.6));
    return buf;
  },
};

/** Normalised to `peak`, faded out over the last 0.2 s, written as 16-bit PCM WAV. */
function wav(buf, file, peak = 0.5) {
  let max = 0;
  for (const x of buf) max = Math.max(max, Math.abs(x));
  const k = max ? peak / max : 1;
  const fade = Math.round(0.2 * RATE);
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
  fs.writeFileSync(file, Buffer.concat([h, pcm]));
}

fs.mkdirSync(OUT, { recursive: true });
for (const [key, make] of Object.entries(TUNES)) {
  const file = path.join(OUT, `rutbe-giris-${key}.wav`);
  wav(make(), file);
  console.log(path.basename(file), Math.round(fs.statSync(file).size / 1024), 'KB');
}
