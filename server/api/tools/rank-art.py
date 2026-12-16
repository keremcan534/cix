"""Rütbe Emojileri and Rütbe Hediyeleri pictures, drawn here (original art: shapes and gradients in code, no one
else's pictures), so they can be drawn again at will (docs/RUTBE_MOTORU.md › Rütbe emojileri ve hediyeleri).

Writes small looping animated WebP files:

    server/api/art/rank-emoji/<id>.webp   20 emoji, 128 px (server/api/rank-emoji.mjs RANK_EMOJI, in that order)
    server/api/art/rank-gifts/<id>.webp   10 gifts, 256 px (rank-gift-seed.mjs's icons)

The server sends them itself (art.mjs, GET /api/fx/art/...): nothing is uploaded to the storage. The visual language is
the app's: gold, rose and night blue; a regal theme that gets richer from Şövalye (1) towards Dük (5): more sparkles,
a stronger glow, rays at the top. Codex ile güzelleştirilebilir: a nicer still drawn elsewhere can replace a file as
long as it keeps its name, its size and stays a looping WebP (a test checks the names and sizes).

Run from the repository's root (needs Pillow and numpy):

    python3 server/api/tools/rank-art.py            # all of them
    python3 server/api/tools/rank-art.py tac kale   # only these ids
"""

import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = os.path.join(ROOT, 'server', 'api', 'art')
SS = 3  # drawn this many times larger, then made smaller (smooth edges)
QUALITY = 62
FRAMES = 12
FRAME_MS = 100

# Palettes, light to dark (4 stops: highlight, body, shade, rim).
GOLD = [(255, 244, 200), (246, 208, 120), (214, 158, 70), (138, 88, 30)]
ROSE = [(255, 198, 222), (255, 126, 179), (214, 60, 120), (120, 20, 64)]
NIGHT = [(140, 176, 255), (70, 104, 200), (38, 52, 118), (16, 20, 52)]
SILVER = [(255, 255, 255), (214, 224, 240), (150, 166, 196), (80, 92, 122)]
RUBY = [(255, 170, 180), (236, 50, 80), (160, 16, 44), (80, 6, 22)]
SAPPHIRE = [(190, 225, 255), (70, 150, 255), (30, 70, 190), (12, 28, 90)]
EMERALD = [(190, 255, 214), (60, 200, 130), (20, 120, 76), (8, 60, 36)]
GREEN = [(200, 240, 170), (110, 190, 90), (50, 120, 56), (20, 60, 30)]
CRYSTAL = [(240, 252, 255), (170, 225, 255), (110, 160, 235), (50, 70, 150)]
STONE = [(236, 230, 250), (190, 182, 220), (126, 116, 168), (60, 52, 96)]
PARCH = [(255, 246, 222), (244, 222, 176), (206, 170, 112), (120, 90, 50)]
FLAME = [(255, 255, 220), (255, 214, 110), (255, 140, 50), (180, 60, 20)]
VIOLET = [(230, 200, 255), (184, 146, 255), (120, 80, 210), (56, 30, 110)]
OUTLINE = (42, 20, 50, 255)

# Glow colour and sparkle count by tier (1 Şövalye … 5 Dük).
GLOW = {1: (255, 126, 179), 2: (150, 200, 255), 3: (255, 200, 110), 4: (184, 146, 255), 5: (255, 228, 150)}
SPARKS = {1: 2, 2: 3, 3: 4, 4: 5, 5: 7}


def lerp(a, b, t):
    return a + (b - a) * t


def rot(points, angle, cx=0.0, cy=0.0):
    c, s = math.cos(angle), math.sin(angle)
    return [(cx + x * c - y * s, cy + x * s + y * c) for x, y in points]


def quad(p0, p1, p2, n=16):
    """Points of a quadratic curve."""
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in (i / n for i in range(n + 1))]


def star_pts(cx, cy, r_out, r_in, n=5, turn=0.0):
    pts = []
    for i in range(n * 2):
        r = r_out if i % 2 == 0 else r_in
        a = -math.pi / 2 + turn + i * math.pi / n
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def leaf_pts(cx, cy, length, width, angle, n=10):
    """A lens-shaped leaf from (cx, cy) along `angle`."""
    pts = []
    for i in range(n + 1):
        t = i / n
        pts.append((t * length, math.sin(t * math.pi) * width / 2))
    for i in range(n, -1, -1):
        t = i / n
        pts.append((t * length, -math.sin(t * math.pi) * width / 2))
    return rot(pts, angle, cx, cy)


class Canvas:
    """One frame being drawn at W × W, coordinates 0..1."""

    def __init__(self, w):
        self.w = w
        self.img = Image.new('RGBA', (w, w), (0, 0, 0, 0))
        ys = np.arange(w, dtype=np.float32)[:, None]
        self.ys = np.repeat(ys, w, axis=1)

    def P(self, pts):
        return [(x * self.w, y * self.w) for x, y in pts]

    def mask(self, *parts):
        """A mask of the parts: ('poly', pts) | ('ell', cx, cy, rx, ry) | ('rect', x0, y0, x1, y1, r) | ('line', pts,
        width) | ('pie', cx, cy, r, a0, a1); a part whose first item starts with '-' is cut out."""
        m = Image.new('L', (self.w, self.w), 0)
        d = ImageDraw.Draw(m)
        W = self.w
        for part in parts:
            kind = part[0]
            cut = kind.startswith('-')
            kind = kind.lstrip('-')
            v = 0 if cut else 255
            if kind == 'poly':
                d.polygon(self.P(part[1]), fill=v)
            elif kind == 'ell':
                _, cx, cy, rx, ry = part
                d.ellipse([(cx - rx) * W, (cy - ry) * W, (cx + rx) * W, (cy + ry) * W], fill=v)
            elif kind == 'rect':
                _, x0, y0, x1, y1, r = part
                d.rounded_rectangle([x0 * W, y0 * W, x1 * W, y1 * W], radius=r * W, fill=v)
            elif kind == 'line':
                _, pts, width = part
                d.line(self.P(pts), fill=v, width=max(1, int(width * W)), joint='curve')
                for x, y in pts[:: max(1, len(pts) - 1)]:
                    rr = width / 2
                    d.ellipse([(x - rr) * W, (y - rr) * W, (x + rr) * W, (y + rr) * W], fill=v)
            elif kind == 'pie':
                _, cx, cy, r, a0, a1 = part
                d.pieslice([(cx - r) * W, (cy - r) * W, (cx + r) * W, (cy + r) * W], a0, a1, fill=v)
        return m

    def fill(self, pal, *parts, outline=True, rim=True, flat=False):
        """Paints the parts with a top-to-bottom gradient of `pal`, a darker rim and a dark outline under them."""
        m = self.mask(*parts)
        self.paint(m, pal, outline=outline, rim=rim, flat=flat)
        return m

    def paint(self, m, pal, outline=True, rim=True, flat=False):
        box = m.getbbox()
        if not box:
            return
        W = self.w
        if outline:
            grow = m.filter(ImageFilter.GaussianBlur(W * 0.012)).point(lambda v: 255 if v > 18 else 0)
            dark = Image.new('RGBA', (W, W), OUTLINE)
            self.img.alpha_composite(Image.composite(dark, Image.new('RGBA', (W, W), (0, 0, 0, 0)), grow))
        x0, y0, x1, y1 = box
        a = np.asarray(m, dtype=np.float32)[y0:y1, x0:x1] / 255
        t = np.clip((self.ys[y0:y1, x0:x1] - y0) / max(1, y1 - y0), 0, 1)
        p = [np.array(c, dtype=np.float32) for c in pal]
        if flat:
            col = np.broadcast_to(p[1], (y1 - y0, x1 - x0, 3)).copy()
        else:
            # highlight at the top, body in the middle, shade at the bottom
            t1 = np.clip(t / 0.45, 0, 1)[..., None]
            t2 = np.clip((t - 0.45) / 0.55, 0, 1)[..., None]
            col = np.where(t[..., None] < 0.45, p[0] * (1 - t1) + p[1] * t1, p[1] * (1 - t2) + p[2] * t2)
        if rim:
            pad = int(W * 0.03)
            sub = m.crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad)).filter(ImageFilter.GaussianBlur(W * 0.014))
            inner = np.asarray(sub, dtype=np.float32)[pad:pad + (y1 - y0), pad:pad + (x1 - x0)] / 255
            r = np.clip((1 - inner) * 2.2, 0, 1)[..., None]
            col = col * (1 - r * 0.7) + p[3] * (r * 0.7)
        out = np.dstack([col, a * 255]).clip(0, 255).astype(np.uint8)
        layer = Image.new('RGBA', (W, W), (0, 0, 0, 0))
        layer.paste(Image.fromarray(out, 'RGBA'), (x0, y0))
        self.img.alpha_composite(layer)

    def gloss(self, cx, cy, rx, ry, alpha=0.55):
        """A soft white highlight."""
        W = self.w
        m = self.mask(('ell', cx, cy, rx, ry)).filter(ImageFilter.GaussianBlur(W * 0.01))
        white = Image.new('RGBA', (W, W), (255, 255, 255, 0))
        white.putalpha(m.point(lambda v: int(v * alpha)))
        self.img.alpha_composite(white)

    def gem(self, cx, cy, r, pal):
        self.fill(pal, ('ell', cx, cy, r, r))
        self.gloss(cx - r * 0.3, cy - r * 0.35, r * 0.35, r * 0.25, 0.85)

    def lines(self, color, pts, width):
        """A plain line (no gradient), for details on top."""
        W = self.w
        d = ImageDraw.Draw(self.img)
        d.line(self.P(pts), fill=color, width=max(1, int(width * W)), joint='curve')


# --- The pieces ----------------------------------------------------------------------------------------------------
def shield_pts(cx, cy, w, h):
    top = quad((cx - w / 2, cy - h / 2 + h * 0.06), (cx, cy - h / 2 - h * 0.04), (cx + w / 2, cy - h / 2 + h * 0.06))
    right = quad((cx + w / 2, cy - h / 2 + h * 0.06), (cx + w / 2, cy + h * 0.18), (cx, cy + h / 2))
    left = quad((cx, cy + h / 2), (cx - w / 2, cy + h * 0.18), (cx - w / 2, cy - h / 2 + h * 0.06))
    return top + right[1:] + left[1:]


def shield(c, cx, cy, w, h, face=NIGHT, rim=GOLD, emblem=True):
    c.fill(rim, ('poly', shield_pts(cx, cy, w, h)))
    c.fill(face, ('poly', shield_pts(cx, cy + h * 0.01, w * 0.78, h * 0.8)), outline=False)
    if emblem:
        c.fill(GOLD, ('poly', star_pts(cx, cy - h * 0.02, w * 0.2, w * 0.085)), outline=False)
    c.gloss(cx - w * 0.2, cy - h * 0.28, w * 0.12, h * 0.06, 0.5)


def sword(c, cx, cy, length, angle, blade=SILVER, hilt=GOLD, grip=ROSE):
    L = length
    blade_pts = [(-L * 0.045, -L * 0.18), (L * 0.045, -L * 0.18), (L * 0.045, L * 0.52), (0, L * 0.62), (-L * 0.045, L * 0.52)]
    c.fill(blade, ('poly', rot(blade_pts, angle, cx, cy)))
    c.lines((255, 255, 255, 170), rot([(0, -L * 0.15), (0, L * 0.55)], angle, cx, cy), L * 0.012)
    c.fill(grip, ('poly', rot([(-L * 0.035, -L * 0.42), (L * 0.035, -L * 0.42), (L * 0.035, -L * 0.2), (-L * 0.035, -L * 0.2)], angle, cx, cy)))
    c.fill(hilt, ('poly', rot([(-L * 0.2, -L * 0.22), (L * 0.2, -L * 0.22), (L * 0.17, -L * 0.16), (-L * 0.17, -L * 0.16)], angle, cx, cy)))
    px, py = rot([(0, -L * 0.46)], angle, cx, cy)[0]
    c.fill(hilt, ('ell', px, py, L * 0.06, L * 0.06))


def rose(c, cx, cy, r, pal=ROSE, stem=True, leaf=GREEN):
    if stem:
        c.fill(leaf, ('line', quad((cx, cy + r * 0.6), (cx + r * 0.25, cy + r * 1.6), (cx - r * 0.05, cy + r * 2.4)), r * 0.16))
        c.fill(leaf, ('poly', leaf_pts(cx + r * 0.1, cy + r * 1.45, r * 0.9, r * 0.45, -0.5)))
        c.fill(leaf, ('poly', leaf_pts(cx + r * 0.05, cy + r * 1.75, r * 0.8, r * 0.4, math.pi + 0.45)))
    c.fill(pal, ('ell', cx, cy, r, r * 0.92))
    c.fill(pal, ('ell', cx - r * 0.45, cy + r * 0.2, r * 0.55, r * 0.5), ('ell', cx + r * 0.45, cy + r * 0.2, r * 0.55, r * 0.5))
    c.fill(pal, ('ell', cx, cy - r * 0.1, r * 0.6, r * 0.5))
    dark = tuple(pal[3]) + (200,)
    for k, (a0, rr) in enumerate([(0.0, 0.42), (2.0, 0.3), (4.0, 0.18)]):
        pts = [(cx + math.cos(a0 + i * 0.25) * r * rr * (1 - i / 30), cy - r * 0.1 + math.sin(a0 + i * 0.25) * r * rr * 0.8 * (1 - i / 30)) for i in range(18)]
        c.lines(dark, pts, r * 0.05)
    c.gloss(cx - r * 0.35, cy - r * 0.45, r * 0.3, r * 0.16, 0.6)


def crown(c, cx, cy, w, h, body=GOLD, gems=(RUBY, SAPPHIRE, EMERALD), points=5, pearls=True):
    top = cy - h / 2
    base = cy + h / 2
    pts = [(cx - w / 2, base), (cx - w / 2, top + h * 0.25)]
    for i in range(points):
        x = cx - w / 2 + w * (i + 0.5) / points
        pts.append((x - w / (points * 2) * 0.55, top + h * 0.5))
        pts.append((x, top if i % 2 == 0 or points < 4 else top + h * 0.12))
        pts.append((x + w / (points * 2) * 0.55, top + h * 0.5))
    pts += [(cx + w / 2, top + h * 0.25), (cx + w / 2, base)]
    c.fill(body, ('poly', pts))
    c.fill(body, ('rect', cx - w * 0.54, base - h * 0.26, cx + w * 0.54, base + h * 0.04, h * 0.06))
    for i in range(3):
        g = gems[i % len(gems)]
        c.gem(cx + (i - 1) * w * 0.3, base - h * 0.11, h * 0.08, g)
    if pearls:
        for i in range(points):
            x = cx - w / 2 + w * (i + 0.5) / points
            y = top if i % 2 == 0 or points < 4 else top + h * 0.12
            c.fill(SILVER, ('ell', x, y, h * 0.065, h * 0.065))
    c.gloss(cx - w * 0.25, cy, w * 0.12, h * 0.08, 0.45)


def laurel(c, cx, cy, r, pal=GOLD, ribbon=ROSE):
    for side in (-1, 1):
        for i in range(7):
            a = math.pi / 2 + side * (0.35 + i * 0.32)
            x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
            tangent = a + side * math.pi / 2 + side * 0.35
            c.fill(pal, ('poly', leaf_pts(x, y, r * 0.42, r * 0.2, tangent)))
    c.fill(ribbon, ('poly', [(cx - r * 0.28, cy + r * 0.92), (cx + r * 0.28, cy + r * 0.92), (cx + r * 0.36, cy + r * 1.18), (cx + r * 0.16, cy + r * 1.08), (cx, cy + r * 1.2), (cx - r * 0.16, cy + r * 1.08), (cx - r * 0.36, cy + r * 1.18)]))


def trophy(c, cx, cy, s, pal=GOLD):
    bowl = [(cx - s * 0.34, cy - s * 0.4)] + quad((cx - s * 0.34, cy - s * 0.4), (cx - s * 0.3, cy + s * 0.12), (cx, cy + s * 0.14))[1:] + quad((cx, cy + s * 0.14), (cx + s * 0.3, cy + s * 0.12), (cx + s * 0.34, cy - s * 0.4))[1:]
    c.fill(pal, ('line', quad((cx - s * 0.32, cy - s * 0.32), (cx - s * 0.6, cy - s * 0.3), (cx - s * 0.26, cy - s * 0.02)), s * 0.07))
    c.fill(pal, ('line', quad((cx + s * 0.32, cy - s * 0.32), (cx + s * 0.6, cy - s * 0.3), (cx + s * 0.26, cy - s * 0.02)), s * 0.07))
    c.fill(pal, ('poly', bowl))
    c.fill(pal, ('rect', cx - s * 0.06, cy + s * 0.12, cx + s * 0.06, cy + s * 0.3, 0))
    c.fill(pal, ('rect', cx - s * 0.24, cy + s * 0.28, cx + s * 0.24, cy + s * 0.38, s * 0.03))
    c.fill(NIGHT, ('rect', cx - s * 0.3, cy + s * 0.36, cx + s * 0.3, cy + s * 0.46, s * 0.03))
    c.fill(ROSE, ('poly', star_pts(cx, cy - s * 0.16, s * 0.13, s * 0.055)), outline=False)
    c.gloss(cx - s * 0.18, cy - s * 0.25, s * 0.06, s * 0.13, 0.6)


def seal(c, cx, cy, r, pal=RUBY, mark=GOLD):
    wavy = [(cx + math.cos(a) * r * (1 + 0.07 * math.sin(a * 9)), cy + math.sin(a) * r * (1 + 0.07 * math.sin(a * 9))) for a in (i * math.pi * 2 / 90 for i in range(90))]
    c.fill(pal, ('poly', wavy))
    c.fill(pal, ('ell', cx, cy, r * 0.72, r * 0.72), outline=False)
    crown(c, cx, cy - r * 0.02, r * 0.85, r * 0.62, body=mark, gems=(pal,), points=3, pearls=False)


def banner(c, cx, cy, s, t, pal=ROSE):
    c.fill(GOLD, ('rect', cx - s * 0.38, cy - s * 0.44, cx - s * 0.32, cy + s * 0.46, s * 0.02))
    c.fill(GOLD, ('ell', cx - s * 0.35, cy - s * 0.46, s * 0.05, s * 0.05))
    pts_top, pts_bot = [], []
    for i in range(21):
        u = i / 20
        wave = math.sin(u * math.pi * 1.6 - t * math.pi * 2) * s * 0.05 * u
        x = cx - s * 0.32 + u * s * 0.7
        pts_top.append((x, cy - s * 0.4 + wave))
        pts_bot.append((x, cy + s * 0.08 + wave))
    tail = [(pts_bot[-1][0] - s * 0.12, (pts_top[-1][1] + pts_bot[-1][1]) / 2)]
    c.fill(pal, ('poly', pts_top + tail + pts_bot[::-1]))
    mid = pts_top[10]
    c.fill(GOLD, ('poly', star_pts(mid[0] - s * 0.02, mid[1] + s * 0.24, s * 0.11, s * 0.045)), outline=False)


def castle(c, cx, cy, s, pal=STONE, roof=ROSE, t=0.0):
    base = cy + s * 0.42
    # side towers
    for side in (-1, 1):
        x = cx + side * s * 0.3
        c.fill(pal, ('rect', x - s * 0.1, cy - s * 0.12, x + s * 0.1, base, 0))
        c.fill(roof, ('poly', [(x - s * 0.13, cy - s * 0.1), (x + s * 0.13, cy - s * 0.1), (x, cy - s * 0.38)]))
        flag = [(x, cy - s * 0.38), (x, cy - s * 0.5), (x + side * s * 0.1, cy - s * 0.46 + math.sin(t * math.pi * 2 + side) * s * 0.012)]
        c.fill(GOLD, ('poly', flag), outline=False)
    # keep
    c.fill(pal, ('rect', cx - s * 0.2, cy - s * 0.2, cx + s * 0.2, base, 0))
    for i in range(4):
        x = cx - s * 0.2 + i * s * 0.4 / 3
        c.fill(pal, ('rect', x - s * 0.035, cy - s * 0.28, x + s * 0.035, cy - s * 0.18, 0), outline=False)
    c.fill(NIGHT, ('poly', [(cx - s * 0.09, base), (cx - s * 0.09, cy + s * 0.18)] + quad((cx - s * 0.09, cy + s * 0.18), (cx, cy + s * 0.06), (cx + s * 0.09, cy + s * 0.18))[1:] + [(cx + s * 0.09, base)]), outline=False)
    c.fill(GOLD, ('ell', cx, cy - s * 0.04, s * 0.05, s * 0.05), outline=False)


def scepter(c, cx, cy, s, t, head=SAPPHIRE):
    ang = -0.55
    c.fill(GOLD, ('poly', rot([(-s * 0.035, -s * 0.2), (s * 0.035, -s * 0.2), (s * 0.03, s * 0.5), (-s * 0.03, s * 0.5)], ang, cx, cy)))
    for k in (-0.05, 0.18, 0.42):
        c.fill(GOLD, ('poly', rot([(-s * 0.06, k * s), (s * 0.06, k * s), (s * 0.06, k * s + s * 0.04), (-s * 0.06, k * s + s * 0.04)], ang, cx, cy)))
    hx, hy = rot([(0, -s * 0.33)], ang, cx, cy)[0]
    c.fill(head, ('ell', hx, hy, s * 0.14, s * 0.14))
    c.fill(GOLD, ('poly', star_pts(hx, hy, s * 0.1, s * 0.042, turn=t * math.pi * 2 / 5)), outline=False)
    c.gloss(hx - s * 0.05, hy - s * 0.06, s * 0.04, s * 0.03, 0.8)


def ring(c, cx, cy, s, band=GOLD, stone=CRYSTAL):
    c.fill(band, ('ell', cx, cy + s * 0.1, s * 0.3, s * 0.3), ('-ell', cx, cy + s * 0.1, s * 0.22, s * 0.22))
    diamond(c, cx, cy - s * 0.24, s * 0.42, stone)


def diamond(c, cx, cy, s, pal=CRYSTAL):
    top = [(cx - s * 0.5, cy - s * 0.12), (cx - s * 0.28, cy - s * 0.38), (cx + s * 0.28, cy - s * 0.38), (cx + s * 0.5, cy - s * 0.12)]
    c.fill(pal, ('poly', top + [(cx, cy + s * 0.5)]))
    edge = (255, 255, 255, 190)
    c.lines(edge, [(cx - s * 0.5, cy - s * 0.12), (cx + s * 0.5, cy - s * 0.12)], s * 0.02)
    for a, b in [((cx - s * 0.28, cy - s * 0.38), (cx - s * 0.12, cy - s * 0.12)), ((cx + s * 0.28, cy - s * 0.38), (cx + s * 0.12, cy - s * 0.12)), ((cx - s * 0.12, cy - s * 0.12), (cx, cy + s * 0.5)), ((cx + s * 0.12, cy - s * 0.12), (cx, cy + s * 0.5)), ((cx - s * 0.5, cy - s * 0.12), (cx, cy + s * 0.5)), ((cx + s * 0.5, cy - s * 0.12), (cx, cy + s * 0.5))]:
        c.lines((255, 255, 255, 110), [a, b], s * 0.012)
    c.gloss(cx - s * 0.18, cy - s * 0.26, s * 0.12, s * 0.06, 0.8)


def heart_pts(cx, cy, s):
    pts = []
    for i in range(80):
        a = i / 80 * math.pi * 2
        x = 16 * math.sin(a) ** 3
        y = -(13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))
        pts.append((cx + x * s / 34, cy + y * s / 34))
    return pts


def winged_heart(c, cx, cy, s, t):
    flap = math.sin(t * math.pi * 2) * 0.12
    for side in (-1, 1):
        for i in range(4):
            ang = (math.pi if side < 0 else 0) + side * (-0.6 + i * 0.32 + flap)
            c.fill(GOLD, ('poly', leaf_pts(cx + side * s * 0.18, cy - s * 0.04, s * (0.42 - i * 0.05), s * 0.14, ang)))
    c.fill(ROSE, ('poly', heart_pts(cx, cy + s * 0.04, s * 0.62)))
    c.gloss(cx - s * 0.12, cy - s * 0.08, s * 0.07, s * 0.05, 0.8)


def lantern(c, cx, cy, s, t, glass=FLAME):
    flick = 0.85 + 0.15 * math.sin(t * math.pi * 4)
    W = c.w
    glow = c.mask(('ell', cx, cy + s * 0.05, s * 0.36 * flick, s * 0.36 * flick)).filter(ImageFilter.GaussianBlur(W * 0.05))
    warm = Image.new('RGBA', (W, W), (255, 190, 90, 0))
    warm.putalpha(glow.point(lambda v: int(v * 0.55)))
    c.img.alpha_composite(warm)
    c.fill(GOLD, ('line', quad((cx - s * 0.1, cy - s * 0.36), (cx, cy - s * 0.52), (cx + s * 0.1, cy - s * 0.36)), s * 0.035))
    c.fill(GOLD, ('poly', [(cx - s * 0.2, cy - s * 0.24), (cx + s * 0.2, cy - s * 0.24), (cx + s * 0.1, cy - s * 0.36), (cx - s * 0.1, cy - s * 0.36)]))
    c.fill(glass, ('poly', [(cx - s * 0.2, cy - s * 0.22), (cx + s * 0.2, cy - s * 0.22), (cx + s * 0.24, cy + s * 0.28), (cx - s * 0.24, cy + s * 0.28)]))
    for x in (-0.07, 0.07):
        c.fill(GOLD, ('poly', [(cx + s * (x - 0.012), cy - s * 0.22), (cx + s * (x + 0.012), cy - s * 0.22), (cx + s * (x * 1.2 + 0.012), cy + s * 0.28), (cx + s * (x * 1.2 - 0.012), cy + s * 0.28)]), outline=False)
    c.fill(GOLD, ('rect', cx - s * 0.3, cy + s * 0.26, cx + s * 0.3, cy + s * 0.36, s * 0.03))
    c.fill(FLAME, ('poly', leaf_pts(cx, cy + s * 0.14, s * 0.22 * flick, s * 0.1, -math.pi / 2)), outline=False)


def orb(c, cx, cy, s, pal=SAPPHIRE):
    c.fill(pal, ('ell', cx, cy, s * 0.36, s * 0.36))
    c.fill(GOLD, ('rect', cx - s * 0.36, cy - s * 0.04, cx + s * 0.36, cy + s * 0.04, 0), outline=False)
    c.fill(GOLD, ('ell', cx, cy, s * 0.04, s * 0.36), outline=False)
    c.fill(GOLD, ('poly', star_pts(cx, cy - s * 0.46, s * 0.12, s * 0.05)))
    c.gloss(cx - s * 0.14, cy - s * 0.16, s * 0.1, s * 0.07, 0.75)


def throne(c, cx, cy, s):
    c.fill(GOLD, ('poly', [(cx - s * 0.3, cy + s * 0.1), (cx - s * 0.3, cy - s * 0.3)] + quad((cx - s * 0.3, cy - s * 0.3), (cx, cy - s * 0.62), (cx + s * 0.3, cy - s * 0.3))[1:] + [(cx + s * 0.3, cy + s * 0.1)]))
    c.fill(ROSE, ('poly', [(cx - s * 0.2, cy + s * 0.06), (cx - s * 0.2, cy - s * 0.26)] + quad((cx - s * 0.2, cy - s * 0.26), (cx, cy - s * 0.48), (cx + s * 0.2, cy - s * 0.26))[1:] + [(cx + s * 0.2, cy + s * 0.06)]), outline=False)
    c.gem(cx, cy - s * 0.42, s * 0.05, SAPPHIRE)
    c.fill(ROSE, ('rect', cx - s * 0.34, cy + s * 0.02, cx + s * 0.34, cy + s * 0.16, s * 0.05))
    c.fill(GOLD, ('rect', cx - s * 0.36, cy + s * 0.14, cx + s * 0.36, cy + s * 0.22, s * 0.02))
    for x in (-0.3, 0.3):
        c.fill(GOLD, ('rect', cx + s * (x - 0.04), cy + s * 0.2, cx + s * (x + 0.04), cy + s * 0.44, s * 0.015))


def fan(c, cx, cy, s, t):
    open_ = 0.92 + 0.08 * math.sin(t * math.pi * 2)
    n = 9
    span = 150 * open_
    for i in range(n):
        a0 = -90 - span / 2 + i * span / n
        a1 = a0 + span / n
        c.fill(ROSE if i % 2 == 0 else GOLD, ('pie', cx, cy + s * 0.3, s * 0.62, a0, a1), outline=False)
    c.fill(ROSE, ('pie', cx, cy + s * 0.3, s * 0.62, -90 - span / 2, -90 + span / 2), ('-ell', cx, cy + s * 0.3, s * 0.2, s * 0.2), rim=True)
    for i in range(n):
        a = math.radians(-90 - span / 2 + (i + 0.5) * span / n)
        c.lines((214, 158, 70, 255), [(cx + math.cos(a) * s * 0.18, cy + s * 0.3 + math.sin(a) * s * 0.18), (cx + math.cos(a) * s * 0.6, cy + s * 0.3 + math.sin(a) * s * 0.6)], s * 0.02)
        c.fill(SILVER, ('ell', cx + math.cos(a) * s * 0.6, cy + s * 0.3 + math.sin(a) * s * 0.6, s * 0.035, s * 0.035), outline=False)
    c.fill(GOLD, ('ell', cx, cy + s * 0.3, s * 0.07, s * 0.07))


def scroll(c, cx, cy, s):
    c.fill(PARCH, ('rect', cx - s * 0.36, cy - s * 0.3, cx + s * 0.36, cy + s * 0.3, s * 0.02))
    for y in (-0.3, 0.3):
        c.fill(PARCH, ('rect', cx - s * 0.42, cy + s * (y - 0.06), cx + s * 0.42, cy + s * (y + 0.06), s * 0.06))
    for k in range(4):
        y = cy - s * 0.16 + k * s * 0.08
        c.lines((150, 110, 60, 170), [(cx - s * 0.24, y), (cx + s * (0.24 if k < 3 else 0.05), y)], s * 0.014)


def rays(c, cx, cy, r_in, r_out, n, t, color=(255, 230, 160), alpha=0.5):
    W = c.w
    m = Image.new('L', (W, W), 0)
    d = ImageDraw.Draw(m)
    for i in range(n):
        a = t * math.pi * 2 / n + i * math.pi * 2 / n
        w = math.pi / n * 0.45
        pts = [(cx + math.cos(a - w) * r_in, cy + math.sin(a - w) * r_in), (cx + math.cos(a) * r_out, cy + math.sin(a) * r_out), (cx + math.cos(a + w) * r_in, cy + math.sin(a + w) * r_in)]
        d.polygon([(x * W, y * W) for x, y in pts], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(W * 0.006))
    layer = Image.new('RGBA', (W, W), color + (0,))
    layer.putalpha(m.point(lambda v: int(v * alpha)))
    c.img.alpha_composite(layer)


# --- The 20 emoji (Rütbe Emojileri), in the order they open: tier quotas 3 / 6 / 10 / 15 / 20 ------------------------
def e_kalkan(c, t):
    shield(c, 0.5, 0.5, 0.6, 0.7)


def e_kilic(c, t):
    sword(c, 0.5, 0.5, 0.78, 0.62)
    sword(c, 0.5, 0.5, 0.78, -0.62)


def e_gul(c, t):
    rose(c, 0.5, 0.34, 0.2)


def e_yildiz(c, t):
    rays(c, 0.5, 0.5, 0.18, 0.44, 10, t, alpha=0.45)
    c.fill(GOLD, ('poly', star_pts(0.5, 0.52, 0.36, 0.15)))
    c.fill(GOLD, ('poly', star_pts(0.5, 0.52, 0.17, 0.07)), outline=False, flat=True)
    c.gloss(0.42, 0.4, 0.06, 0.04, 0.7)


def e_defne(c, t):
    laurel(c, 0.5, 0.48, 0.3)
    c.fill(GOLD, ('poly', star_pts(0.5, 0.47, 0.12, 0.05)))


def e_kupa(c, t):
    trophy(c, 0.5, 0.52, 0.72)


def e_muhur(c, t):
    c.fill(RUBY, ('poly', [(0.4, 0.62), (0.47, 0.62), (0.43, 0.88), (0.38, 0.82), (0.33, 0.86)]))
    c.fill(RUBY, ('poly', [(0.53, 0.62), (0.6, 0.62), (0.67, 0.86), (0.62, 0.82), (0.57, 0.88)]))
    seal(c, 0.5, 0.46, 0.3)


def e_sancak(c, t):
    banner(c, 0.52, 0.5, 0.8, t)


def e_kale(c, t):
    castle(c, 0.5, 0.52, 0.8, t=t)


def e_asa(c, t):
    scepter(c, 0.52, 0.52, 0.82, t)


def e_yuzuk(c, t):
    ring(c, 0.5, 0.55, 0.72)


def e_elmas(c, t):
    diamond(c, 0.5, 0.5, 0.66)


def e_kalp(c, t):
    winged_heart(c, 0.5, 0.5, 0.82, t)


def e_fener(c, t):
    lantern(c, 0.5, 0.52, 0.82, t)


def e_arma(c, t):
    laurel(c, 0.5, 0.55, 0.34, pal=GREEN, ribbon=ROSE)
    shield(c, 0.5, 0.56, 0.42, 0.48, face=ROSE, emblem=True)
    crown(c, 0.5, 0.24, 0.34, 0.18, points=3)


def e_kure(c, t):
    orb(c, 0.5, 0.56, 0.78)


def e_taht(c, t):
    throne(c, 0.5, 0.52, 0.84)


def e_tac(c, t):
    crown(c, 0.5, 0.52, 0.66, 0.46)


def e_hanedan(c, t):
    rays(c, 0.5, 0.42, 0.14, 0.42, 12, t, alpha=0.35)
    sword(c, 0.5, 0.6, 0.6, 0.7)
    sword(c, 0.5, 0.6, 0.6, -0.7)
    laurel(c, 0.5, 0.6, 0.26)
    crown(c, 0.5, 0.36, 0.44, 0.3)


def e_gorkem(c, t):
    rays(c, 0.5, 0.5, 0.16, 0.48, 16, t, alpha=0.55)
    rays(c, 0.5, 0.5, 0.12, 0.34, 8, -t, color=(255, 190, 220), alpha=0.4)
    crown(c, 0.5, 0.5, 0.6, 0.42, gems=(RUBY, SAPPHIRE, EMERALD))
    c.fill(GOLD, ('poly', star_pts(0.5, 0.2, 0.08, 0.035)))


# id, tier it opens at by default (3/6/10/15/20), drawing
EMOJI = [
    ('rutbe-kalkan', 1, e_kalkan),
    ('rutbe-kilic', 1, e_kilic),
    ('rutbe-gul', 1, e_gul),
    ('rutbe-yildiz', 2, e_yildiz),
    ('rutbe-defne', 2, e_defne),
    ('rutbe-kupa', 2, e_kupa),
    ('rutbe-muhur', 3, e_muhur),
    ('rutbe-sancak', 3, e_sancak),
    ('rutbe-kale', 3, e_kale),
    ('rutbe-asa', 3, e_asa),
    ('rutbe-yuzuk', 4, e_yuzuk),
    ('rutbe-elmas', 4, e_elmas),
    ('rutbe-kalp', 4, e_kalp),
    ('rutbe-fener', 4, e_fener),
    ('rutbe-arma', 4, e_arma),
    ('rutbe-kure', 5, e_kure),
    ('rutbe-taht', 5, e_taht),
    ('rutbe-tac', 5, e_tac),
    ('rutbe-hanedan', 5, e_hanedan),
    ('rutbe-gorkem', 5, e_gorkem),
]


# --- The 10 gifts (Rütbe Hediyeleri), two per tier; the Dük's two are its own catalog -------------------------------
def g_altin_gul(c, t):
    rose(c, 0.5, 0.36, 0.2, pal=GOLD, leaf=EMERALD)


def g_sovalye_kalkani(c, t):
    sword(c, 0.5, 0.5, 0.86, 0.7)
    sword(c, 0.5, 0.5, 0.86, -0.7)
    shield(c, 0.5, 0.52, 0.52, 0.6, face=ROSE)


def g_gumus_kilic(c, t):
    sword(c, 0.5, 0.5, 0.92, 0.7, blade=SILVER, hilt=SILVER, grip=NIGHT)


def g_vikont_muhuru(c, t):
    scroll(c, 0.5, 0.44, 0.84)
    seal(c, 0.62, 0.62, 0.17, pal=RUBY)


def g_yildiz_asasi(c, t):
    rays(c, 0.38, 0.32, 0.1, 0.3, 10, t, alpha=0.4)
    c.fill(GOLD, ('poly', rot([(-0.03, -0.05), (0.03, -0.05), (0.025, 0.55), (-0.025, 0.55)], -0.55, 0.5, 0.48)))
    hx, hy = rot([(0, -0.16)], -0.55, 0.5, 0.48)[0]
    c.fill(GOLD, ('poly', star_pts(hx, hy, 0.2, 0.085, turn=t * math.pi * 2 / 5)))
    c.gem(hx, hy, 0.05, SAPPHIRE)


def g_saray_feneri(c, t):
    lantern(c, 0.5, 0.52, 0.86, t)


def g_markiz_yelpazesi(c, t):
    fan(c, 0.5, 0.5, 0.8, t)


def g_kristal_kale(c, t):
    castle(c, 0.5, 0.52, 0.84, pal=CRYSTAL, roof=VIOLET, t=t)


def g_duk_taci(c, t):
    c.fill(ROSE, ('rect', 0.2, 0.62, 0.8, 0.8, 0.06))
    c.fill(GOLD, ('ell', 0.2, 0.8, 0.03, 0.05), ('ell', 0.8, 0.8, 0.03, 0.05), outline=False)
    crown(c, 0.5, 0.44, 0.62, 0.42)


def g_similar_hanedani(c, t):
    rays(c, 0.5, 0.42, 0.14, 0.48, 14, t, alpha=0.5)
    castle(c, 0.5, 0.6, 0.66, pal=STONE, roof=ROSE, t=t)
    crown(c, 0.5, 0.2, 0.36, 0.22)


GIFTS = [
    ('altin-gul', 1, g_altin_gul),
    ('sovalye-kalkani', 1, g_sovalye_kalkani),
    ('gumus-kilic', 2, g_gumus_kilic),
    ('vikont-muhuru', 2, g_vikont_muhuru),
    ('yildiz-asasi', 3, g_yildiz_asasi),
    ('saray-feneri', 3, g_saray_feneri),
    ('markiz-yelpazesi', 4, g_markiz_yelpazesi),
    ('kristal-kale', 4, g_kristal_kale),
    ('duk-taci', 5, g_duk_taci),
    ('similar-hanedani', 5, g_similar_hanedani),
]


# --- Frames ----------------------------------------------------------------------------------------------------------
def sparkle_layer(w, tier, t, seed):
    rng = np.random.default_rng(seed)
    m = Image.new('RGBA', (w, w), (0, 0, 0, 0))
    d = ImageDraw.Draw(m)
    for i in range(SPARKS[tier]):
        a = rng.uniform(0, math.pi * 2)
        rr = rng.uniform(0.3, 0.44)
        x, y = 0.5 + math.cos(a) * rr, 0.5 + math.sin(a) * rr
        phase = i / SPARKS[tier] + rng.uniform(0, 0.2)
        v = max(0.0, math.sin((t + phase) * math.pi * 2)) ** 2
        if v < 0.05:
            continue
        size = (0.035 + 0.02 * (tier / 5)) * v
        pts = star_pts(x, y, size, size * 0.28, n=4)
        d.polygon([(px * w, py * w) for px, py in pts], fill=(255, 250, 225, int(255 * v)))
    return m


def frame(draw, tier, t, size, seed, move):
    w = size * SS
    c = Canvas(w)
    draw(c, t)
    art = c.img
    alpha = art.getchannel('A')
    # the shine: a soft light band that crosses once per loop
    box = alpha.getbbox()
    if box:
        a = np.asarray(alpha, dtype=np.float32) / 255
        ys, xs = np.mgrid[0:w, 0:w].astype(np.float32) / w
        pos = -0.4 + 2.0 * t
        band = np.exp(-(((xs + ys) / 2 - pos) ** 2) / 0.004) * a * (0.35 + 0.06 * tier)
        light = np.zeros((w, w, 4), dtype=np.uint8)
        light[..., :3] = 255
        light[..., 3] = (band * 255).clip(0, 255).astype(np.uint8)
        art.alpha_composite(Image.fromarray(light, 'RGBA'))
    # the glow behind, breathing
    # (a gift breathes and bobs; an emoji keeps still but for its light, so its file stays small)
    pulse = 0.5 + 0.5 * math.sin(t * math.pi * 2) if move else 0.5
    small = alpha.resize((w // 4, w // 4), Image.BILINEAR).filter(ImageFilter.GaussianBlur(w / 4 * 0.06))
    glow_a = small.resize((w, w), Image.BILINEAR).point(lambda v: int(min(255, v * (0.5 + 0.25 * pulse) * (0.8 + tier * 0.12))))
    glow = Image.new('RGBA', (w, w), GLOW[tier] + (0,))
    glow.putalpha(glow_a)
    out = Image.new('RGBA', (w, w), (0, 0, 0, 0))
    out.alpha_composite(glow)
    # a gentle bob
    dy = int(math.sin(t * math.pi * 2) * w * 0.015) if move else 0
    out.alpha_composite(art, (0, dy) if dy >= 0 else (0, 0), (0, 0) if dy >= 0 else (0, -dy))
    out.alpha_composite(sparkle_layer(w, tier, t, seed))
    return out.convert('RGBa').resize((size, size), Image.LANCZOS).convert('RGBA')


def write(kind, ident, tier, draw, size, seed):
    move = kind == 'rank-gifts'
    frames = [frame(draw, tier, i / FRAMES, size, seed, move) for i in range(FRAMES)]
    path = os.path.join(OUT, kind, f'{ident}.webp')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=FRAME_MS, loop=0, quality=QUALITY, method=6, lossless=False, allow_mixed=False, minimize_size=True, kmax=4)
    print(f'{kind}/{ident}.webp {os.path.getsize(path) // 1024} KB')


def main(only):
    for i, (ident, tier, draw) in enumerate(EMOJI):
        if not only or ident in only or ident.removeprefix('rutbe-') in only:
            write('rank-emoji', ident, tier, draw, 128, i + 1)
    for i, (ident, tier, draw) in enumerate(GIFTS):
        if not only or ident in only:
            write('rank-gifts', ident, tier, draw, 256, 100 + i)


if __name__ == '__main__':
    main(set(sys.argv[1:]))
