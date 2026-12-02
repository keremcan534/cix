"""Dans Pisti's own songs (server/api/fx/pist/*.mp3, docs/DANS_PISTI.md), made from nothing but sine, saw and noise: no
samples, no loops, no existing song. The melodies are written below; this file is the proof that they are ours.

  python pist-muzik.py OUT [song ...]      needs numpy, scipy and ffmpeg

Every song is a whole number of 16-beat loops and of seconds long, and what rings on past its end is laid over its start,
so it goes round without a gap and a dance of 16 beats stays on it (server/api/dance-rules.mjs LOOP_BEATS).
"""
import functools
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 48000
LOUDNESS = -14.0  # LUFS, as loud as people's own tracks


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def tt(d):
    return np.arange(int(d * SR)) / SR


def band(x, lo=None, hi=None, order=2):
    if lo and hi:
        s = butter(order, [lo, hi], "bandpass", fs=SR, output="sos")
    elif lo:
        s = butter(order, lo, "highpass", fs=SR, output="sos")
    else:
        s = butter(order, hi, "lowpass", fs=SR, output="sos")
    return sosfilt(s, x)


# chords: one a bar, four bars round (root, intervals). hook / answer: (beat, note, length in beats) over four bars.
# plan: the song's parts in bars; i intro, a hook, b answer (a second tune), d break (no drums), c both tunes together.
SONGS = {
    "gece-isiklari": dict(
        bpm=128, seconds=120, style="house", plan="i8 a8 b8 d8 a8 c8 d4 c8 b4",
        chords=[(57, (0, 3, 7, 10)), (53, (0, 4, 7, 11)), (48, (0, 4, 7, 11)), (55, (0, 4, 7, 9))],
        hook=[(0, 76, .5), (.75, 74, .25), (1, 72, .5), (1.75, 69, .5), (2.5, 72, .5), (3, 74, .75),
              (4, 76, .5), (4.75, 77, .25), (5, 76, .5), (5.75, 72, .5), (6.5, 69, .5), (7, 72, .75),
              (8, 79, .5), (8.75, 76, .25), (9, 74, .5), (9.75, 72, .5), (10.5, 74, .5), (11, 76, .75),
              (12, 74, .5), (12.75, 71, .25), (13, 74, .5), (13.75, 76, .5), (14.5, 79, .5), (15, 83, .75)],
        answer=[(0, 81, 1.5), (1.5, 79, .5), (2, 76, 1.5), (4, 77, 1.5), (5.5, 76, .5), (6, 72, 1.5),
                (8, 76, 1.5), (9.5, 79, .5), (10, 84, 1.5), (12, 83, 1), (13, 81, .5), (13.5, 79, .5), (14, 79, 1.5)]),
    "sicak-kum": dict(
        bpm=100, seconds=96, style="dembow", plan="i4 a8 b8 d4 a8 c8",
        chords=[(50, (0, 3, 7)), (46, (0, 4, 7)), (53, (0, 4, 7)), (48, (0, 4, 7))],
        hook=[(0, 69, .5), (.5, 72, .5), (1, 74, .75), (1.75, 72, .25), (2, 69, .5), (2.75, 67, .25), (3, 69, .75),
              (4, 70, .5), (4.5, 74, .5), (5, 77, .75), (5.75, 74, .25), (6, 72, .5), (6.75, 70, .25), (7, 69, .75),
              (8, 69, .5), (8.5, 72, .5), (9, 77, .75), (9.75, 76, .25), (10, 74, .5), (10.75, 72, .25), (11, 69, .75),
              (12, 67, .5), (12.5, 72, .5), (13, 76, .75), (13.75, 74, .25), (14, 72, .5), (14.75, 70, .25), (15, 69, .75)],
        answer=[(0, 77, .75), (.75, 76, .25), (1, 74, 1), (2.5, 72, .5), (3, 74, .75), (4, 74, .75), (4.75, 72, .25), (5, 70, 1),
                (6.5, 69, .5), (7, 70, .75), (8, 72, .75), (8.75, 74, .25), (9, 77, 1), (10.5, 76, .5), (11, 77, .75),
                (12, 79, .75), (12.75, 77, .25), (13, 76, 1), (14, 74, .5), (14.5, 72, .5), (15, 74, .75)]),
    "jole-disko": dict(
        bpm=120, seconds=112, style="disco", plan="i4 a8 b8 d4 a8 c8 b8 c8",
        chords=[(52, (0, 3, 7, 10)), (57, (0, 4, 7, 10)), (50, (0, 4, 7, 11)), (47, (0, 3, 7, 10))],
        hook=[(0, 76, .25), (.5, 79, .25), (1, 81, .5), (1.75, 79, .25), (2.25, 76, .25), (2.75, 74, .25), (3.25, 71, .5),
              (4, 73, .25), (4.5, 76, .25), (5, 81, .5), (5.75, 79, .25), (6.25, 76, .25), (6.75, 73, .25), (7.25, 76, .5),
              (8, 74, .25), (8.5, 78, .25), (9, 81, .5), (9.75, 83, .25), (10.25, 81, .25), (10.75, 78, .25), (11.25, 74, .5),
              (12, 71, .25), (12.5, 74, .25), (13, 78, .5), (13.75, 76, .25), (14.25, 74, .25), (14.75, 71, .25), (15.25, 74, .5)],
        answer=[(0, 83, .75), (.75, 81, .25), (1.5, 79, .5), (2, 76, 1), (3.5, 79, .5), (4, 81, .75), (4.75, 79, .25), (5.5, 76, .5), (6, 73, 1),
                (7.5, 76, .5), (8, 78, .75), (8.75, 81, .25), (9.5, 83, .5), (10, 86, 1), (11.5, 83, .5), (12, 81, .75), (12.75, 78, .25),
                (13.5, 76, .5), (14, 74, 1), (15.5, 71, .5)]),
    "neon-yagmuru": dict(
        bpm=112, seconds=120, style="synth", plan="i8 a8 b8 d8 a8 c8 b8",
        chords=[(54, (0, 3, 7)), (50, (0, 4, 7)), (57, (0, 4, 7)), (52, (0, 4, 7))],
        hook=[(0, 78, 1), (1, 81, .5), (1.5, 80, .5), (2, 76, 1.5), (3.5, 73, .5), (4, 74, 1), (5, 78, .5), (5.5, 76, .5), (6, 74, 1.5), (7.5, 73, .5),
              (8, 73, 1), (9, 76, .5), (9.5, 81, .5), (10, 80, 1.5), (11.5, 76, .5), (12, 75 + 1, 1), (13, 80, .5), (13.5, 78, .5), (14, 76, 1), (15, 73, 1)],
        answer=[(0, 85, 2), (2, 83, 1), (3, 81, 1), (4, 81, 2), (6, 78, 2), (8, 80, 2), (10, 81, 1), (11, 83, 1), (12, 80, 2), (14, 76, 1), (15, 78, 1)]),
    "seker-patlamasi": dict(
        bpm=140, seconds=96, style="euro", plan="i8 a8 b8 d8 a8 c8 b8",
        chords=[(48, (0, 4, 7)), (55, (0, 4, 7)), (57, (0, 3, 7)), (53, (0, 4, 7))],
        hook=[(0, 79, .5), (.5, 76, .5), (1, 79, .5), (1.5, 84, .5), (2.5, 83, .5), (3, 79, .75), (4, 79, .5), (4.5, 74, .5), (5, 79, .5), (5.5, 83, .5),
              (6.5, 81, .5), (7, 79, .75), (8, 76, .5), (8.5, 72, .5), (9, 76, .5), (9.5, 81, .5), (10.5, 79, .5), (11, 76, .75),
              (12, 77, .5), (12.5, 81, .5), (13, 84, .5), (13.5, 81, .5), (14, 79, .5), (14.5, 77, .5), (15, 74, .75)],
        answer=[(0, 84, 1), (1, 88, 1), (2, 86, .5), (2.5, 84, .5), (3, 79, 1), (4, 83, 1), (5, 86, 1), (6, 83, .5), (6.5, 81, .5), (7, 79, 1),
                (8, 81, 1), (9, 84, 1), (10, 88, .5), (10.5, 86, .5), (11, 84, 1), (12, 81, 1), (13, 84, 1), (14, 86, .5), (14.5, 84, .5), (15, 83, 1)]),
    "bahar-halayi": dict(
        bpm=105, seconds=128, style="halay", plan="i4 a8 b8 a8 d4 b8 c8 a8",
        chords=[(50, (0, 7)), (50, (0, 7)), (55, (0, 3, 7)), (50, (0, 4, 7))],
        hook=[(0, 69, .5), (.5, 70, .25), (.75, 69, .25), (1, 67, .5), (1.5, 66, .5), (2, 67, .5), (2.5, 69, .5), (3, 69, .75),
              (4, 70, .5), (4.5, 69, .25), (4.75, 67, .25), (5, 66, .5), (5.5, 67, .25), (5.75, 66, .25), (6, 63, .5), (6.5, 66, .5), (7, 62, .75),
              (8, 70, .5), (8.5, 72, .25), (8.75, 70, .25), (9, 69, .5), (9.5, 67, .5), (10, 70, .5), (10.5, 69, .25), (10.75, 67, .25), (11, 67, .75),
              (12, 69, .25), (12.25, 67, .25), (12.5, 66, .5), (13, 67, .25), (13.25, 66, .25), (13.5, 63, .5), (14, 62, .5), (14.5, 63, .25), (14.75, 66, .25), (15, 62, .75)],
        answer=[(0, 74, 1), (1, 72, .5), (1.5, 70, .5), (2, 69, .75), (2.75, 70, .25), (3, 69, 1), (4, 72, 1), (5, 70, .5), (5.5, 69, .5), (6, 67, .75),
                (6.75, 69, .25), (7, 67, 1), (8, 70, 1), (9, 69, .5), (9.5, 67, .5), (10, 66, .75), (10.75, 67, .25), (11, 69, 1),
                (12, 67, .5), (12.5, 66, .5), (13, 63, .5), (13.5, 66, .5), (14, 62, 1.5)]),
}


def make(out, name, song, seed):
    rng = np.random.default_rng(seed)
    beat = 60 / song["bpm"]
    parts = [(p[0], int(p[1:])) for p in song["plan"].split()]
    kinds = [(k, j, n) for k, n in parts for j in range(n)]
    bars = len(kinds)
    total = int(song["seconds"] * SR)
    assert abs(bars * 4 * beat - song["seconds"]) < 1e-6, (name, bars, bars * 4 * beat)
    n = total + int(4 * SR)
    dr, mu, wet, duck = np.zeros((n, 2)), np.zeros((n, 2)), np.zeros((n, 2)), np.ones(total)
    st = song["style"]
    four = st in ("house", "disco", "euro")

    def put(bus, x, t, g=1.0, pan=0.0):
        i = int(round(t * SR))
        x = x[: max(0, n - i)]
        bus[i : i + len(x), 0] += x * g * np.cos((pan + 1) * np.pi / 4) * 1.41
        bus[i : i + len(x), 1] += x * g * np.sin((pan + 1) * np.pi / 4) * 1.41

    def noise(t):
        return rng.standard_normal(len(t))

    once = functools.lru_cache(maxsize=None)

    @once
    def kick():
        t = tt(.36)
        f = 48 + 160 * np.exp(-t * 45)
        return np.tanh(1.6 * (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9) + .3 * noise(t) * np.exp(-t * 420)))

    @once
    def davul():  # the big drum's low stroke
        t = tt(.6)
        f = 62 + 70 * np.exp(-t * 30)
        return np.tanh(1.8 * (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6.5) + .25 * band(noise(t), 300, 2500) * np.exp(-t * 70)))

    @once
    def tek():  # its thin stick
        t = tt(.12)
        return band(noise(t), 1800, 6500) * np.exp(-t * 55) + .4 * np.sin(2 * np.pi * 420 * t) * np.exp(-t * 60)

    @once
    def clap(k=0):
        t = tt(.35)
        e = sum(np.where(t >= d, np.exp(-(t - d) * 60), 0) for d in (0, .011, .022)) * .4 + np.exp(-t * 14) * .5
        return band(noise(t), 900, 6500) * e

    @once
    def snare(gate=0):
        t = tt(.34 if gate else .22)
        x = .6 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 28)
        if gate:  # the long snare that stops dead
            return (x + band(noise(t), 900, 8000) * .8 * np.exp(-t * 5)) * np.minimum(1, (t[-1] - t) * 60)
        return x + band(noise(t), 1400, 8000) * np.exp(-t * 20)

    @once
    def hat(d):
        t = tt(d)
        return band(noise(t), 7500) * np.exp(-t * (3.2 / d))

    @once
    def bass(m, d):
        t = tt(d)
        f = hz(m)
        x = sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, 8))
        x = band(np.tanh(1.5 * x), hi=1200 if st in ("synth", "euro") else 900) + .7 * np.sin(2 * np.pi * f * t)
        return np.tanh(x) * np.minimum(1, t * 300) * np.minimum(1, (d - t) * 80) * np.exp(-t * 1.2)

    def saws(m, d, det=.006, k=7, hi=5000):
        t = tt(d)
        f = hz(m)
        ph = rng.random(k)
        x = sum(2 * ((f * (1 + det * (i / (k - 1) - .5) * 2) * t + ph[i]) % 1) - 1 for i in range(k)) / k ** .6
        return band(x, 150, hi)

    @once
    def pad(m, d):
        t = tt(d)
        return saws(m, d, .008, 7, 2600) * np.minimum(1, t * 5) * np.minimum(1, (d - t) * 6)

    @once
    def stab(m, d):
        t = tt(d + .2)
        return (saws(m, d + .2, .007, 5, 6500) * np.exp(-t * 16) + saws(m, d + .2, .005, 3, 1800) * np.exp(-t * 6)) * np.minimum(1, t * 400)

    @once
    def pluck(m):
        t = tt(.3)
        ph = hz(m) * t
        return band((2 * (ph % 1) - 1) * np.exp(-t * 13), 250, 4200) * np.minimum(1, t * 500)

    @once
    def lead(m, d, soft):
        t = tt(d * beat + .35)
        wob = .004 * np.sin(2 * np.pi * 5.5 * t) * np.clip(t * 4 - .6, 0, 1)
        if st == "halay":  # a reed: slides up into the note, shakes harder
            wob = .010 * np.sin(2 * np.pi * 6.2 * t) * np.clip(t * 5 - .4, 0, 1) - .03 * np.exp(-t * 55)
        ph = np.cumsum(hz(m) * (1 + wob)) / SR
        s = np.sin(2 * np.pi * ph)
        if soft:
            x = s + .25 * np.sin(4 * np.pi * ph) * np.exp(-t * 3)
        elif st in ("house", "synth", "euro"):
            x = sum(2 * ((ph * q) % 1) - 1 for q in ((.996, 1, 1.004) if st != "euro" else (.992, .997, 1, 1.003, 1.008))) / 2
        elif st == "dembow":
            x = s + .5 * np.sin(4 * np.pi * ph) * np.exp(-t * 5) + .25 * np.sin(6 * np.pi * ph) * np.exp(-t * 9) + .3 * np.sin(8 * np.pi * ph) * np.exp(-t * 14)
        elif st == "halay":
            x = np.tanh(2.2 * (np.where((ph % 1) < .22, 1.0, -.28) + .35 * np.sin(6 * np.pi * ph)))
            x = band(x, 500, 5200) + .5 * band(x, 1100, 2400)
        else:
            x = np.sign(s) * .5 + (2 * (ph % 1) - 1) * .5
        e = np.minimum(1, t * 200) * np.where(t < d * beat, np.exp(-t * (1.0 if st == "synth" else 1.8)), np.exp(-d * beat * (1.0 if st == "synth" else 1.8)) * np.exp(-(t - d * beat) * 13))
        return band(x, 200, 7000 if st in ("dembow", "euro") else 5200) * e

    def sing(tune, bar, tb, g, up=0, soft=False):
        for b, m, d in tune:
            if b // 4 != bar % 4:
                continue
            t0 = tb + (b % 4) * beat
            x = lead(m + up, d, soft)
            put(mu, x, t0, g)
            put(wet, x, t0, g * .5)
            put(wet, x, t0 + .75 * beat, g * .33, -.7)
            put(wet, x, t0 + 1.5 * beat, g * .17, .7)

    for bar, (kind, j, size) in enumerate(kinds):
        intro, brk = kind == "i", kind == "d"
        late = j >= size // 2
        last = j == size - 1
        nxt = kinds[(bar + 1) % bars][0]
        full = not intro and not brk
        tb = bar * 4 * beat
        root, iv = song["chords"][bar % 4]
        drums = not (brk and not late)  # people dance to it from the first bar
        # ---- drums
        for b in range(4):
            t0 = tb + b * beat
            if drums and (four or (st == "synth" and b % 2 == 0)):
                put(dr, kick(), t0, .95)
                if st == "synth":
                    put(dr, kick(), t0 + .75 * beat, .5) if b == 2 else None
            if drums and st == "dembow":
                put(dr, kick(), t0, .95)
            if drums and four | (st == "dembow"):
                i = int(t0 * SR)
                e = tt(beat * .9)[: total - i]
                duck[i : i + len(e)] = np.minimum(duck[i : i + len(e)], 1 - (.72 if st in ("house", "euro") else .45) * np.exp(-e * 9))
            if st == "dembow":
                if (full or late) and b % 2 == 0:
                    put(dr, snare(), t0 + .75 * beat, .42, .05)
                    put(dr, snare(), t0 + 1.5 * beat, .5, .05)
                for q in (0, .25, .5, .75):
                    put(dr, hat(.035), t0 + q * beat, (.16 if q == .5 else .1) * (.5 if brk else 1), .4 if q % .5 else -.3)
            elif st == "halay":
                if drums:
                    for q, g in {0: ((0, 1.0),), 1: ((.5, .55),), 2: ((0, .85), (.5, .5)), 3: ()}[b]:
                        put(dr, davul(), t0 + q * beat, g * (.75 if intro else .95))
                for q, g in {0: ((.5, .3), (.75, .18)), 1: ((0, .5), (.75, .2)), 2: ((.25, .2), (.75, .25)), 3: ((0, .5), (.5, .3), (.75, .3))}[b]:
                    put(dr, tek(), t0 + q * beat, g * (.6 if brk else 1), .25)
                if full and b % 2:
                    put(dr, clap(), t0, .42)
                if full and (kind == "c" or late):
                    put(dr, hat(.05), t0 + .5 * beat, .2, -.3)
            else:
                if b % 2 and full:
                    put(dr, snare(1) if st == "synth" else clap(), t0, .5 if st == "synth" else .6)
                    if st == "synth":
                        put(wet, snare(1), t0, .18)
                put(dr, hat(.13), t0 + beat / 2, .1 if brk else .32, .1)
                if full:
                    put(dr, hat(.04), t0 + .25 * beat, .15, -.35)
                    put(dr, hat(.04), t0 + .75 * beat, .15, .35)
        # ---- chords
        for k, s in enumerate(iv):
            m = root + s + 12
            if st == "halay":
                put(mu, pad(m - 12, 4 * beat), tb, .04, (k - 1) / 2)
                if full:
                    for q in (.5, 1.5, 2.5, 3.5):
                        put(mu, stab(m, .08), tb + q * beat, .08, (k - 1) / 3)
                continue
            put(mu, pad(m, 4 * beat), tb, .035 if st == "disco" else .055, (k - 1.5) / 2)
            put(wet, pad(m, 4 * beat), tb, .045 if brk else .03, (1.5 - k) / 2)
            if st in ("house", "euro") and (full or late):
                for q in ((0, .75, 1.5, 2.5, 3.25) if st == "house" else (0, .75, 1.5, 2, 2.75, 3.5)):
                    put(mu, stab(m, .18), tb + q * beat, .07 if brk else .12, (k - 1.5) / 3)
                    put(wet, stab(m, .18), tb + q * beat, .05)
            if st == "disco" and not (brk and not late):
                for q in (.5, 1, 1.75, 2.5, 3, 3.75):
                    put(mu, stab(m, .07), tb + q * beat, .11, .5 - k * .1)
            if st == "dembow" and (full or late):
                for q in (0, 1.5, 3):
                    put(mu, stab(m, .3), tb + q * beat, .07 if brk else .11, (k - 1) / 2)
                    put(wet, stab(m, .3), tb + q * beat, .06)
        if st in ("synth", "euro") and not (intro and not late):  # the running notes
            run = [root + s + 12 * o for o in (1, 2) for s in iv]
            for q in range(16):
                m = run[(q * 5) % len(run)] + (12 if q % 8 == 6 else 0)
                put(mu, pluck(m), tb + q * beat / 4, .1 if full else .13, .6 * np.sin(q))
                put(wet, pluck(m), tb + q * beat / 4, .05, -.6 * np.sin(q))
        # ---- bass
        if not brk and (full or (late and st != "halay") or st == "disco"):
            pat, d = {
                "house": ([(.5, 0), (.75, 0), (1.5, 0), (1.75, 12), (2.5, 0), (2.75, 0), (3.5, 7), (3.75, 12)], .24),
                "dembow": ([(0, 0), (.75, 0), (1.5, 0), (2, 0), (2.75, 7), (3.5, 0)], .42),
                "disco": ([(0, 0), (.5, 12), (1, 0), (1.5, 12), (2, 0), (2.5, 12), (3, 7), (3.5, 10)], .42),
                "synth": ([(q / 2, 12 if q in (3, 7) else 0) for q in range(8)], .44),
                "euro": ([(q + .5, 0) for q in range(4)] + [(q + .75, 12) for q in (1, 3)], .24),
                "halay": ([(0, 0), (1.5, 0), (2, 0), (2.5, 7), (3.5, 0)], .45),
            }[st]
            for q, o in pat:
                put(mu, bass(root - 24 + o + (12 if root < 50 else 0), beat * d), tb + q * beat, .42)
        # ---- tunes
        g = {"dembow": .2, "halay": .16, "synth": .16}.get(st, .17)
        if kind == "a":
            sing(song["hook"], bar, tb, g)
        elif kind == "b":
            sing(song["answer"], bar, tb, g)
        elif kind == "c":
            sing(song["hook"], bar, tb, g)
            sing(song["answer"], bar, tb, g * .55, 0 if st == "halay" else -12, soft=st != "halay")
        elif brk:
            sing(song["hook"] if st == "halay" else song["answer"], bar, tb, g * .9, soft=True)
        elif late:
            sing(song["hook"], bar, tb, g * .5, soft=True)
        # ---- into the next part: a riser and a roll; on it a crash and a boom
        if last and nxt in "abc" and kind in "id":
            t = tt(4 * beat)
            put(dr, band(noise(t), 1500, 11000) * (t / t[-1]) ** 2.6, tb, .26)
            for q in range(16):
                put(dr, tek() if st == "halay" else snare(), tb + q * beat / 4, .05 + .02 * q)
        elif last:
            for q in range(4):
                put(dr, tek() if st == "halay" else snare(), tb + (3 + q / 4) * beat, .16 + .08 * q, .2 * q - .3)
        if j == 0 and full:
            t = tt(2.2)
            put(dr, band(noise(t), 3500) * np.exp(-t * 2.2), tb, .26)
            put(dr, np.sin(2 * np.pi * np.cumsum(36 + 60 * np.exp(-t * 9)) / SR) * np.exp(-t * 3.5), tb, .45)

    def wrap(x):  # what rings on past the end goes over the start: the loop has no seam
        y = x[:total].copy()
        y[: n - total] += x[total:]
        return y

    t = tt(1.9)
    ir = np.stack([band(noise(t), 250, 7000) * np.exp(-t * 3.4) for _ in (0, 1)], 1) * .045
    send = wet + .25 * mu
    rev = np.stack([fftconvolve(send[:, c], ir[:, c])[:n] for c in (0, 1)], 1)
    mix = np.tanh((wrap(dr) + (wrap(mu) + wrap(rev)) * duck[:, None]) * 1.15)
    mix *= .89 / np.abs(mix).max()
    wav = out / f"{name}.wav"
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
    said = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(wav), "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
    loud = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", said)[-1])
    gain = LOUDNESS - loud
    mp3 = out / f"{name}.mp3"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav), "-af", f"volume={gain:.2f}dB", "-c:a", "libmp3lame", "-b:a", "112k", "-ar", str(SR), "-map_metadata", "-1", "-metadata", f"title={name}", str(mp3)], check=True)
    wav.unlink()
    print(name, song["bpm"], "BPM", bars, "bars", f"{loud:.1f} LUFS", f"{mp3.stat().st_size / 1e6:.2f} MB", flush=True)


if __name__ == "__main__":
    dest = Path(sys.argv[1])
    dest.mkdir(parents=True, exist_ok=True)
    for i, (k, v) in enumerate(SONGS.items()):
        if not sys.argv[2:] or k in sys.argv[2:]:
            make(dest, k, v, i + 3)
