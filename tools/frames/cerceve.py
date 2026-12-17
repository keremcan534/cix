#!/usr/bin/env python3
"""Frame generator: a frame's spec in, the app-ready pictures out (see README.md).

    python cerceve.py build specs.json out/ [--only sf107,sf210] [--jobs 6]

A spec (one per frame, a JSON list):
    {"id": "sf107", "name": "Grifon",
     "still": "path/to/still.png",          the painted picture (PNG/WebP, square, transparent)
     "motion": "path/to/motion.webp",       its moving version, if it has one (its own animation is kept)
     "hint": [0.5, 0.565],                  where its hole's centre was said to be (shares of the sides), optional
     "guess": 0.261,                        the hole's radius as said before (a share of the side), optional
     "motif": "auto" | one of fx.MOTIFS,    what moves in the air round it
     "tier": "auto" | 1..5,                 how much light: 1 a little, 5 the most
     "palette": "auto" | ["#hex", ...],     the light's colours (auto: the picture's own)
     "speed": 1,                            turns of the light a loop
     "price": 2500, "minVip": 0}            (auto tier only)

What comes out per frame, in out/<id>/:
    still.png    STILL_PX square: the painted picture, hole centred, its radius HOLE of the side
    motion.webp  MOTION_PX square animated WebP, the same geometry, ≤ MAX_BYTES, loops seamlessly
    meta.json    {hole, at, reach, motion: {frames, ms, bytes, quality}, ring: {...}, notes}

Every frame gets the same geometry: the ring's inner line is fitted (geometry.ring_circle), its centre moved to the
picture's middle (an older app, which centres the photo and reads only `hole`, then places it as exactly as a new
one) and the picture cropped tight round the ornament (hole at most HOLE). In the app the photo is always the hole's
size, so the ring sits on the photo the same way on every frame. Inside the hole only what is drawn in most frames stays (an ornament the artist hung over
the edge); a spark or a bolt that crossed the face for a few frames is cleared.
"""
import argparse
import io
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageFilter, ImageSequence

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fx  # noqa: E402
from geometry import DRAWN, alpha_lasting, intrusion, reach, ring_circle  # noqa: E402

# The hole's radius as a share of the side: as big as the ornament lets it (the picture cropped tight round it, the
# hole in the middle), at most HOLE. A tight picture keeps the most pixels for the art, and an app that caps the
# picture's square (an older one: 1.8 × the face) doesn't shrink the photo under it.
HOLE = 0.27
STILL_PX = 640
MOTION_PX = 448
MAX_BYTES = 1_450_000
FRAME_MS = 67  # 15 a second, as the team's moving frames
LOOP_MS = 3000
EDGE = 0.985  # the hole that is kept clear, as a share of the ring's radius (the photo reaches TUCK under the ring)

# What the name says about the motif (Turkish names, lower case, any part of the name).
MOTIF_WORDS = [
    (('alev', 'ateş', 'anka', 'ejder', 'imparator alevi', 'phoenix', 'kor', 'güneş', 'hidra', 'kerberos', 'minotor'), 'embers'),
    (('deniz', 'okyanus', 'inci', 'yunus', 'mercan', 'denizatı', 'kraken', 'atlantis', 'safir akıntı', 'sedef', 'balık', 'kova'), 'bubbles'),
    (('aşk', 'kalp', 'sevgili', 'yakut buluşması', 'sonsuz bağ', 'anneler', 'kitty'), 'hearts'),
    (('gül', 'sakura', 'çiçek', 'lotus', 'kelebek', 'bahar', 'pembe', 'kadınlar', 'kristal bahçe', 'gelin'), 'petals'),
    (('buz', 'kar', 'yılbaşı', 'frost', 'kristal'), 'snow'),
    (('ay', 'gece', 'kandil', 'kadir', 'miraç', 'regaip', 'berat', 'mevlid', 'ramazan', 'yıldız', 'galata', 'kuromi', 'baykuş'), 'stars'),
    (('zümrüt', 'defne', 'zeytin', 'geyik', 'yaprak', 'başak'), 'leaves'),
]


def auto_motif(name):
    n = name.lower().replace('İ', 'i')
    for words, m in MOTIF_WORDS:
        if any(w in n for w in words):
            return m
    return 'dust'


def auto_tier(spec):
    p, vip = spec.get('price') or 0, spec.get('minVip') or 0
    if vip >= 7 or p >= 2500 or spec.get('rank'):
        return 5
    if vip >= 4 or p >= 1500:
        return 4
    if vip >= 1 or p >= 1000:
        return 3
    if p >= 500:
        return 2
    return 2 if p == 0 else 1


def premul(im):
    a = np.asarray(im.convert('RGBA'), dtype=np.float32) / 255
    a[..., :3] *= a[..., 3:4]
    return a


def unpremul_img(a):
    a = np.clip(a, 0, 1)
    rgb = a[..., :3] / np.maximum(a[..., 3:4], 1e-6)
    out = np.dstack([rgb, a[..., 3:4]])
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA')


# The app's own moving frames play from a sheet (app components/fx/frame-art SHEET): 26 frames of 288 px, a clear 2 px
# round each, 6 to a row, 85 ms each.
SHEET = {'px': 288, 'gutter': 2, 'cols': 6, 'frames': 26, 'ms': 85}


def read_sheet(path, L=SHEET):
    im = Image.open(path).convert('RGBA')
    cell = L['px'] + 2 * L['gutter']
    out = []
    for i in range(L['frames']):
        x, y = (i % L['cols']) * cell + L['gutter'], (i // L['cols']) * cell + L['gutter']
        out.append(im.crop((x, y, x + L['px'], y + L['px'])))
    return out


def write_sheet(frames, path, L=SHEET, quality=82):
    cell = L['px'] + 2 * L['gutter']
    rows = -(-len(frames) // L['cols'])
    sheet = Image.new('RGBA', (L['cols'] * cell, rows * cell), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        f = f.resize((L['px'], L['px']), Image.LANCZOS)
        sheet.paste(f, ((i % L['cols']) * cell + L['gutter'], (i // L['cols']) * cell + L['gutter']))
    sheet.save(path, 'WEBP', quality=quality, alpha_quality=90, method=6)


def load(spec):
    if spec.get('procedural'):
        # Drawn from the spec alone (procedural.py): its own frames, one loop.
        import procedural
        n = SHEET['frames'] if spec.get('out') == 'app' else round(LOOP_MS / FRAME_MS)
        ms = SHEET['ms'] if spec.get('out') == 'app' else FRAME_MS
        # A little smaller than HOLE: room round the ring for flames and a crown (then cropped tight like the rest).
        frames = procedural.frames(spec, 0.22, MOTION_PX, n)
        spec.setdefault('guess', 0.22)
        return frames[0], frames, [ms] * n
    still = Image.open(spec['still']).convert('RGBA')
    frames, durs = [], []
    if spec.get('sheet'):
        frames = read_sheet(spec['sheet'])
        return still, frames, [SHEET['ms']] * len(frames)
    # A motion that only turns the whole picture left and right (owners, 17 Dec 2026: "resmi sağa sola eğmek
    # hareketlendirme demek değil") is dropped: the painted still gets the light on its stones instead.
    if spec.get('motion') and os.path.exists(spec['motion']) and not spec.get('sway'):
        im = Image.open(spec['motion'])
        for i, f in enumerate(ImageSequence.Iterator(im)):
            frames.append(f.convert('RGBA'))
            durs.append(f.info.get('duration') or FRAME_MS)
        durs = anmf_durations(spec['motion']) or durs
    return still, frames, durs


def anmf_durations(path):
    """Per-frame durations (ms) of an animated WebP, read from its ANMF chunks (Pillow doesn't always say)."""
    import struct
    b = open(path, 'rb').read()
    i, d = 12, []
    while i < len(b) - 8:
        tag, n = b[i:i + 4], struct.unpack('<I', b[i + 4:i + 8])[0]
        if tag == b'ANMF':
            d.append(int.from_bytes(b[i + 8 + 12:i + 8 + 15], 'little') or FRAME_MS)
        i += 8 + n + (n & 1)
    return d


def place(im, cx, cy, k, side):
    """`im` scaled by k round (cx, cy), which lands on the middle of a `side` square (premultiplied resample)."""
    src = im.convert('RGBa')
    c = (side - 1) / 2
    # Output (u, v) reads input (cx + (u - c) / k, cy + (v - c) / k).
    inv = 1 / k
    data = (inv, 0, cx - c * inv, 0, inv, cy - c * inv)
    if k < 0.9:
        # Shrinking a lot: resize first with a proper filter, the affine step then only moves it.
        w = max(1, round(src.width * k))
        src = src.resize((w, w), Image.LANCZOS)
        f = w / im.width
        cx, cy, k = cx * f, cy * f, k / f
        inv = 1 / k
        data = (inv, 0, cx - c * inv, 0, inv, cy - c * inv)
    out = src.transform((side, side), Image.AFFINE, data, resample=Image.BICUBIC)
    out = out.convert('RGBA')
    if k > 1.08:
        out = out.filter(ImageFilter.UnsharpMask(radius=1.2, percent=45, threshold=2))
    return out


def geometry_of(spec, still, frames, painted=None):
    """The ring's circle in the source's pixels and the scale/hole the output uses."""
    src = still
    # A moving one is measured on its frames (what plays), the still one on itself.
    if frames:
        src = frames[0]
    a = alpha_lasting(src, frames)
    S = src.width
    hint = spec.get('hint')
    cx, cy, r = ring_circle(a, tuple(hint) if hint else None, spec.get('guess'))
    covered = False
    if frames and painted is not None and painted.size == src.size:
        # A moving version that keeps something over the face most of the loop (Kerberos' heads) hides the ring's
        # line: the painted still one shows it. Its ring then, and nothing of the moving one stays on the face.
        pa = np.asarray(painted.getchannel('A'), dtype=np.float32) / 255
        px, py, pr = ring_circle(pa, tuple(hint) if hint else None, spec.get('guess'))
        if 0.08 * S < pr < 0.42 * S and r < 0.75 * pr:
            cx, cy, r, a, covered = px, py, pr, pa, True
    # A design without a ring (an animal's head with feathers round it) keeps what was said before.
    ringless = r < 0.08 * S or r > 0.42 * S
    if ringless and spec.get('guess'):
        h = hint or (0.5, 0.5)
        cx, cy, r = h[0] * (S - 1), h[1] * (S - 1), spec['guess'] * S
    L, R, U, D = reach(a, cx, cy)
    far = max(L, R, U, D) / r
    hole = min(HOLE, 0.495 / far)  # tight: the farthest ornament just inside the picture
    return dict(src=src, size=S, cx=cx, cy=cy, r=r, hole=hole, far=far, ringless=ringless, covered=covered,
                intrusion=intrusion(a, cx, cy, r), lasting=a)


def frame_spec(spec, still):
    s = dict(spec)
    if s.get('motif', 'auto') == 'auto':
        s['motif'] = auto_motif(spec.get('name', ''))
    if s.get('tier', 'auto') == 'auto':
        s['tier'] = auto_tier(spec)
    s.setdefault('speed', 1)
    if s.get('palette') == 'auto':
        s['palette'] = None
    return s


def encode(frames, durs, max_bytes=MAX_BYTES):
    """Animated WebP under max_bytes: the best quality that fits (alpha a little lower, it shows less)."""
    best = None
    for q in (86, 82, 78, 74, 70, 65, 60, 55, 50):
        buf = io.BytesIO()
        frames[0].save(buf, 'WEBP', save_all=True, append_images=frames[1:], duration=durs, loop=0,
                       quality=q, alpha_quality=max(60, q - 8), method=6, minimize_size=True)
        best = (buf.getvalue(), q)
        if len(best[0]) <= max_bytes:
            return best
    return best


def build_one(spec, outdir):
    out = os.path.join(outdir, spec['id'])
    os.makedirs(out, exist_ok=True)
    still, frames, durs = load(spec)
    painted = still
    if frames:
        # What plays is the design: the still picture is its first frame (an older still one can be another design).
        still = frames[0]
    g = geometry_of(spec, still, frames, painted)
    s = frame_spec(spec, still)
    if not frames and spec.get('tier', 'auto') == 'auto':
        # A frame that never moved before (owners, 17 Dec 2026: "hareketsiz ve kötü standart üretilmiş çerçeveler"):
        # all its life comes from the light, so it gets plenty.
        s['tier'] = max(s['tier'], 4)
    notes = []
    # The still picture: the painted one, placed.
    kS = g['hole'] * STILL_PX / g['r'] * (still.width / g['size'])
    still_img = place(still, g['cx'] * still.width / g['size'], g['cy'] * still.width / g['size'], kS, STILL_PX)
    # The moving one: its own frames (or the still one) placed, then the light.
    base_src = frames if frames else [still]
    if not frames:
        n = round(LOOP_MS / FRAME_MS)
        durs = [FRAME_MS] * n
    app = spec.get('out') == 'app'
    if app:
        # The sheet's timeline: SHEET frames at SHEET ms; the design's own frames picked by time.
        src_t = np.cumsum([0] + durs[:-1]) / max(1, sum(durs))
        pick = [int(np.searchsorted(src_t, i / SHEET['frames'], side='right') - 1) for i in range(SHEET['frames'])]
        base_src = [base_src[min(len(base_src) - 1, max(0, k))] for k in pick] if frames else base_src
        durs = [SHEET['ms']] * SHEET['frames']
        frames = frames and base_src
    total = sum(durs)
    kM = g['hole'] * MOTION_PX / g['r']
    fs = g['size']
    placed = [premul(place(f, g['cx'] * f.width / fs, g['cy'] * f.width / fs, kM * f.width / fs, MOTION_PX)) for f in base_src]
    # What stays drawn inside the hole: the lasting picture, placed.
    lasting = Image.fromarray((g['lasting'] * 255).astype(np.uint8), 'L')
    lp = lasting.convert('RGBA')
    lp.putalpha(lasting)
    lasting_p = np.asarray(place(lp, g['cx'], g['cy'], kM, MOTION_PX).getchannel('A'), np.float32) / 255
    still_p = premul(place(still, g['cx'] * still.width / fs, g['cy'] * still.width / fs, kM * still.width / fs, MOTION_PX))
    hole_px = g['hole'] * MOTION_PX
    c = (MOTION_PX - 1) / 2
    yy, xx = np.mgrid[0:MOTION_PX, 0:MOTION_PX].astype(np.float32)
    rr = np.hypot(xx - c, yy - c)
    disc = rr < hole_px * EDGE
    # Inside the hole only the lasting ornament stays; what only passes over the face fades out over the last px.
    feather = np.clip((rr - (hole_px * EDGE - 3)) / 3, 0, 1)
    # The drawn box (of every frame and the still), the light keeps inside it.
    union = still_p[..., 3].copy()
    for p in placed:
        union = np.maximum(union, p[..., 3])
    ys, xs = np.nonzero(union >= DRAWN)
    box = (float(xs.min()), float(ys.min()), float(xs.max() + 1), float(ys.max() + 1))
    scene = fx.Scene(still_p, hole_px, box, s, seed=sum(map(ord, spec['id'])))
    images = []
    clip_in = np.where(disc, np.maximum(lasting_p >= 0.5, feather), 1.0).astype(np.float32)
    t_at = 0
    for i, p in enumerate(placed if frames else placed * len(durs)):
        t = t_at / total
        t_at += durs[i]
        p = p * clip_in[..., None]
        f = scene.frame(p, t)
        f *= clip_in[..., None]
        images.append(unpremul_img(f))
    data, q = encode(images, durs)
    with open(os.path.join(out, 'motion.webp'), 'wb') as fh:
        fh.write(data)
    still_img.save(os.path.join(out, 'still.png'), optimize=True)
    if app:
        # In the app: a small still WebP and the sheet.
        still_img.resize((MOTION_PX, MOTION_PX), Image.LANCZOS).save(os.path.join(out, 'still.webp'), 'WEBP', quality=90, alpha_quality=95, method=6)
        write_sheet(images, os.path.join(out, 'sheet.webp'))
    # Reach from the hole's centre, as shares of the side (as tools/frame-reach.py measures, after the light).
    allA = np.max(np.stack([np.asarray(im.getchannel('A')) for im in images]), 0)
    ys, xs = np.nonzero(allA >= 12)
    reach_ = {'x': round(float(max(c - xs.min(), xs.max() + 1 - c) / MOTION_PX), 3),
              'top': round(float((c - ys.min()) / MOTION_PX), 3), 'bottom': round(float((ys.max() + 1 - c) / MOTION_PX), 3)}
    notes += spec.get('notes', [])
    if spec.get('sway'):
        notes.append('eski hareket resmi sağa sola sallıyordu: yerine taş/desen ışığı')
    if g['covered']:
        notes.append('eski hareketli yüzü kapatıyordu: yüz açıldı')
    if g['ringless']:
        notes.append('halkasız tasarım: eski delik ölçüsü kullanıldı')
    if g['intrusion'] > 0.12:
        notes.append(f'süs deliğe taşıyor ({g["intrusion"]:.0%})')
    if len(data) > MAX_BYTES:
        notes.append('dosya sınırın üstünde')
    meta = {
        'id': spec['id'], 'name': spec.get('name'), 'hole': round(g['hole'], 4), 'at': {'x': 0.5, 'y': 0.5}, 'reach': reach_,
        'still': {'px': STILL_PX, 'bytes': os.path.getsize(os.path.join(out, 'still.png'))},
        'motion': {'px': MOTION_PX, 'frames': len(images), 'ms': total, 'bytes': len(data), 'quality': q, 'own': bool(frames)},
        'ring': {'src_px': g['size'], 'cx': round(g['cx'] / g['size'], 4), 'cy': round(g['cy'] / g['size'], 4), 'r': round(g['r'] / g['size'], 4),
                 'far': round(g['far'], 3), 'intrusion': round(g['intrusion'], 3)},
        'spec': {'motif': s['motif'], 'tier': s['tier'], 'speed': s['speed'], 'gems': len(scene.gems)},
        'notes': notes,
    }
    with open(os.path.join(out, 'meta.json'), 'w', encoding='utf8') as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)
    return meta


def _job(a):
    spec, outdir = a
    try:
        m = build_one(spec, outdir)
        return f"{spec['id']:10} {m['motion']['bytes'] // 1024:5} KB q{m['motion']['quality']} {m['spec']['motif']:8} t{m['spec']['tier']} hole {m['hole']:.3f} {'; '.join(m['notes'])}"
    except Exception as e:  # one bad picture doesn't stop the rest
        import traceback
        return f"{spec['id']:10} HATA {e}\n{traceback.format_exc()}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['build'])
    ap.add_argument('specs')
    ap.add_argument('out')
    ap.add_argument('--only')
    ap.add_argument('--jobs', type=int, default=max(1, (os.cpu_count() or 2) - 2))
    a = ap.parse_args()
    specs = json.load(open(a.specs, encoding='utf8'))
    if a.only:
        want = set(a.only.split(','))
        specs = [s for s in specs if s['id'] in want]
    with ProcessPoolExecutor(a.jobs) as ex:
        for line in ex.map(_job, [(s, a.out) for s in specs]):
            print(line, flush=True)


if __name__ == '__main__':
    main()
