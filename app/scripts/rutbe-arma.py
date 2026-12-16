"""Rütbe armaları (docs/AILE_SISTEMI_PLAN.md, docs/RUTBE_MOTORU.md › Gelişmiş Aile arması): the family emblems a Rütbe
right opens (RANK_FAMILY_EMBLEM), drawn here in the family emblems' style (assets/icons: a glossy cartoon with a darker
outline of its own colour, soft gradients and white highlights, on a transparent ground), in the app's gold, rose and
night blue, richer toward Dük. Original art, made in code; Codex ile güzelleştirilebilir (same file names, 192 px).

Run from app/ (Python 3 with Pillow and numpy):

    python -I scripts/rutbe-arma.py [preview dir]

Writes assets/icons/rutbe-arma-<id>.png (192 px) for each id of server/api/family-rules.mjs RANK_FAMILY_EMBLEMS:
  kalkan  Şövalye Kalkanı  a night-blue shield, gold rim, a sword down its middle
  gul     Vikont Gülü      a rose of layered petals on gold leaves
  kale    Kont Kalesi      a night-blue tower with gold battlements, a lit gate and a rose pennant
  yildiz  Markiz Yıldızı   an eight-pointed gold star round a night-blue disc and a rose gem
  tac     Dük Tacı         a jewelled crown over a laurel wreath
  gunes   Dük Güneşi       a sunburst round a crowned night-blue medallion, pearls and a rose gem
With a preview dir: preview.png, every emblem on the family shield's colours at the sizes the app draws them.

Deterministic: no randomness, so a rerun writes the same files.
"""

import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 4  # drawn this many times bigger, then made smaller (smooth edges)
N = 192
HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)

GOLD = ('#FFF1BF', '#F6C453', '#B9770E')  # light, middle, deep
GOLD_LINE = '#7A4A06'
ROSE = ('#FFC2DC', '#F0468E', '#8E1550')
ROSE_LINE = '#5E0B34'
NIGHT = ('#5B7FD6', '#1E2F6B', '#0B1433')
NIGHT_LINE = '#060B1E'
SILVER = ('#FFFFFF', '#D9E2F0', '#8C9AB3')
SILVER_LINE = '#4A556B'


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


class Pic:
    def __init__(self, n=N):
        self.n = n
        self.img = Image.new('RGBA', (n * S, n * S), (0, 0, 0, 0))

    def mask(self):
        return Image.new('L', self.img.size, 0)

    def paint(self, mask, fill, alpha=1.0):
        if isinstance(fill, str):
            fill = hexrgb(fill)
        if isinstance(fill, tuple):
            layer = Image.new('RGBA', self.img.size, fill + (255,))
        else:
            arr = np.dstack([np.clip(fill, 0, 255).astype(np.uint8), np.full(fill.shape[:2], 255, np.uint8)])
            layer = Image.fromarray(arr, 'RGBA')
        a = np.asarray(mask, dtype=np.float32) * alpha
        layer.putalpha(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'L'))
        self.img = Image.alpha_composite(self.img, layer)

    def out(self, size):
        return self.img.convert('RGBa').resize((size, size), Image.LANCZOS).convert('RGBA')


def grid():
    n = N * S
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / S
    return x, y


def linear(x0, y0, x1, y1, c0, c1, c2=None):
    """A colour from c0 at (x0, y0) to c1 at (x1, y1) (through c1 to c2 when three are given)."""
    x, y = grid()
    dx, dy = x1 - x0, y1 - y0
    t = np.clip(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1)[..., None]
    cs = [np.array(hexrgb(c), np.float32) for c in ((c0, c1) if c2 is None else (c0, c1, c2))]
    if len(cs) == 2:
        return cs[0] + (cs[1] - cs[0]) * t
    lo = cs[0] + (cs[1] - cs[0]) * np.clip(t * 2, 0, 1)
    return np.where(t < 0.5, lo, cs[1] + (cs[2] - cs[1]) * np.clip(t * 2 - 1, 0, 1))


def radial(cx, cy, r, inner, outer):
    x, y = grid()
    t = np.clip(np.hypot(x - cx, y - cy) / r, 0, 1)[..., None]
    a, b = np.array(hexrgb(inner), np.float32), np.array(hexrgb(outer), np.float32)
    return a + (b - a) * t


def m_of(fn):
    m = Image.new('L', (N * S, N * S), 0)
    fn(ImageDraw.Draw(m))
    return m


def ell(d, cx, cy, rx, ry, fill=255):
    d.ellipse([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], fill=fill)


def poly(d, pts, fill=255):
    d.polygon([(x * S, y * S) for x, y in pts], fill=fill)


def rect(d, x0, y0, x1, y1, r=0, fill=255):
    d.rounded_rectangle([x0 * S, y0 * S, x1 * S, y1 * S], radius=r * S, fill=fill)


def grow(m, px):
    k = int(px * S) * 2 + 1
    return m.filter(ImageFilter.MaxFilter(k if k % 2 else k + 1)) if px > 0 else m


def inter(a, b):
    return Image.fromarray(np.minimum(np.asarray(a), np.asarray(b)))


def minus(a, b):
    return Image.fromarray(np.clip(np.asarray(a, np.int16) - np.asarray(b, np.int16), 0, 255).astype(np.uint8))


def union(*ms):
    out = np.asarray(ms[0])
    for m in ms[1:]:
        out = np.maximum(out, np.asarray(m))
    return Image.fromarray(out)


def blur(m, r):
    return m.filter(ImageFilter.GaussianBlur(r * S))


def part(pic, m, fill, line, width=3.0, shine=0.38, shade=0.22):
    """A glossy piece: its outline (a darker colour), its fill, a soft light on its upper left and a shade below."""
    pic.paint(grow(m, width), line)
    pic.paint(m, fill)
    box = m.getbbox()
    if not box:
        return
    x0, y0, x1, y1 = (v / S for v in box)
    w, h = x1 - x0, y1 - y0
    light = m_of(lambda d: ell(d, x0 + w * 0.36, y0 + h * 0.22, w * 0.42, h * 0.3))
    pic.paint(inter(m, blur(light, max(1.5, w * 0.06))), '#FFFFFF', shine)
    dark = m_of(lambda d: ell(d, x0 + w * 0.6, y1 + h * 0.1, w * 0.7, h * 0.42))
    pic.paint(inter(m, blur(dark, max(1.5, w * 0.08))), '#000000', shade)


def gold(y0, y1):
    return linear(0, y0, 0, y1, *GOLD)


def gem(pic, cx, cy, r, tone=ROSE, line=ROSE_LINE):
    """A round cut gem with a glint."""
    m = m_of(lambda d: ell(d, cx, cy, r, r))
    pic.paint(grow(m, max(1.2, r * 0.28)), GOLD_LINE)
    pic.paint(grow(m, max(0.8, r * 0.18)), GOLD[1])
    pic.paint(m, radial(cx - r * 0.3, cy - r * 0.35, r * 1.5, tone[0], tone[2]))
    pic.paint(m_of(lambda d: ell(d, cx - r * 0.35, cy - r * 0.38, r * 0.32, r * 0.24)), '#FFFFFF', 0.9)


def pearl(pic, cx, cy, r):
    m = m_of(lambda d: ell(d, cx, cy, r, r))
    pic.paint(grow(m, 0.9), '#8A6A3A')
    pic.paint(m, radial(cx - r * 0.35, cy - r * 0.4, r * 1.6, '#FFFFFF', '#E8D9C2'))


def sparkle(pic, cx, cy, r, alpha=0.95):
    w = r * 0.26
    m = m_of(lambda d: poly(d, [(cx, cy - r), (cx + w, cy - w), (cx + r, cy), (cx + w, cy + w), (cx, cy + r), (cx - w, cy + w), (cx - r, cy), (cx - w, cy - w)]))
    pic.paint(blur(m, 0.8), '#FFF6D8', alpha * 0.6)
    pic.paint(m, '#FFFFFF', alpha)


def star_pts(cx, cy, r_out, r_in, n, rot=-90):
    pts = []
    for i in range(n * 2):
        r = r_out if i % 2 == 0 else r_in
        a = math.radians(rot + i * 180 / n)
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts


def leaf_pts(x0, y0, x1, y1, width, steps=24):
    """A pointed leaf from (x0, y0) to (x1, y1), `width` across at its widest."""
    dx, dy = x1 - x0, y1 - y0
    ln = math.hypot(dx, dy)
    nx, ny = -dy / ln, dx / ln
    side_a, side_b = [], []
    for i in range(steps + 1):
        t = i / steps
        w = math.sin(math.pi * t) * width / 2
        px, py = x0 + dx * t, y0 + dy * t
        side_a.append((px + nx * w, py + ny * w))
        side_b.append((px - nx * w, py - ny * w))
    return side_a + side_b[::-1]


# ---------------------------------------------------------------------------------------------------------------
def shield_pts(cx, top, w, h):
    """A heater shield: flat top, straight sides, curving to a point."""
    pts = [(cx - w / 2, top), (cx + w / 2, top)]
    for i in range(1, 25):
        t = i / 24
        x = cx + w / 2 * math.cos(t * math.pi / 2) ** 0.85
        y = top + h * 0.42 + h * 0.58 * math.sin(t * math.pi / 2)
        pts.append((x, y))
    pts.append((cx, top + h))
    left = [(2 * cx - x, y) for x, y in pts[2:-1]][::-1]
    return pts + left


def kalkan():
    """Şövalye Kalkanı: a night-blue shield, a gold rim, a sword down its middle."""
    p = Pic()
    outer = m_of(lambda d: poly(d, shield_pts(96, 30, 116, 138)))
    part(p, outer, gold(30, 168), GOLD_LINE, 3.5)
    inner = m_of(lambda d: poly(d, shield_pts(96, 40, 98, 118)))
    p.paint(inner, linear(0, 40, 0, 160, *NIGHT))
    # A quiet chevron of lighter blue across the field.
    chev = m_of(lambda d: poly(d, [(47, 98), (96, 72), (145, 98), (145, 112), (96, 86), (47, 112)]))
    p.paint(inter(chev, inner), '#3C5BB0', 0.55)
    # The sword: blade, guard, grip, pommel.
    blade = m_of(lambda d: poly(d, [(90, 52), (102, 52), (102, 134), (96, 150), (90, 134)]))
    part(p, blade, linear(90, 0, 102, 0, '#FFFFFF', '#C7D2E6', '#8792AA'), SILVER_LINE, 2.2, shine=0.2)
    p.paint(m_of(lambda d: rect(d, 95, 56, 97, 136)), '#7E8BA6', 0.8)
    guard = m_of(lambda d: rect(d, 66, 46, 126, 56, 5))
    part(p, guard, gold(46, 56), GOLD_LINE, 2.4)
    grip = m_of(lambda d: rect(d, 91, 24, 101, 47, 3))
    part(p, grip, linear(0, 24, 0, 47, *ROSE), ROSE_LINE, 2.2)
    gem(p, 96, 20, 7.5, GOLD, GOLD_LINE)
    gem(p, 66, 51, 4.2)
    gem(p, 126, 51, 4.2)
    sparkle(p, 140, 44, 7)
    return p


def gul():
    """Vikont Gülü: a rose of layered petals on gold leaves."""
    p = Pic()
    for (x0, y0, x1, y1) in ((92, 112, 28, 150), (100, 112, 164, 150), (96, 118, 96, 178)):
        leaf = m_of(lambda d, a=(x0, y0, x1, y1): poly(d, leaf_pts(*a, 34)))
        part(p, leaf, gold(110, 178), GOLD_LINE, 2.6)
        vein = m_of(lambda d, a=(x0, y0, x1, y1): d.line([(a[0] * S, a[1] * S), ((a[0] + (a[2] - a[0]) * 0.85) * S, (a[1] + (a[3] - a[1]) * 0.85) * S)], fill=255, width=int(2 * S)))
        p.paint(vein, GOLD[2], 0.7)
    # Outer petals, then inner ones, each a lighter rose.
    cx, cy = 96, 92
    for i in range(5):
        a = math.radians(-90 + i * 72)
        px, py = cx + math.cos(a) * 30, cy + math.sin(a) * 30
        pm = m_of(lambda d, px=px, py=py: ell(d, px, py, 30, 30))
        part(p, pm, radial(px - 8, py - 10, 46, ROSE[0], ROSE[2]), ROSE_LINE, 2.6, shine=0.3)
    for i in range(5):
        a = math.radians(-54 + i * 72)
        px, py = cx + math.cos(a) * 15, cy + math.sin(a) * 15
        pm = m_of(lambda d, px=px, py=py: ell(d, px, py, 20, 20))
        part(p, pm, radial(px - 6, py - 8, 32, '#FFD6E8', ROSE[1]), ROSE_LINE, 2.0, shine=0.28)
    heart = m_of(lambda d: ell(d, cx, cy, 13, 13))
    part(p, heart, radial(cx - 4, cy - 5, 20, '#FFE3F0', '#C42770'), ROSE_LINE, 1.8)
    spiral = m_of(lambda d: d.arc([(cx - 8) * S, (cy - 8) * S, (cx + 8) * S, (cy + 8) * S], 200, 520, fill=255, width=int(2.2 * S)))
    p.paint(spiral, ROSE[2], 0.8)
    sparkle(p, 148, 52, 8)
    sparkle(p, 44, 60, 5, 0.8)
    return p


def kale():
    """Kont Kalesi: a night-blue tower, gold battlements, a lit gate and a rose pennant."""
    p = Pic()
    # The pennant on its pole.
    pole = m_of(lambda d: rect(d, 94, 10, 99, 46, 2))
    part(p, pole, gold(10, 46), GOLD_LINE, 1.8)
    flag = m_of(lambda d: poly(d, [(99, 13), (136, 21), (124, 27), (136, 34), (99, 38)]))
    part(p, flag, linear(99, 0, 136, 0, ROSE[0], ROSE[1], ROSE[2]), ROSE_LINE, 2.0)
    gem(p, 96.5, 10, 4, GOLD, GOLD_LINE)
    # The tower: slightly wider at its foot.
    body = m_of(lambda d: poly(d, [(56, 66), (136, 66), (142, 166), (50, 166)]))
    part(p, body, linear(50, 0, 142, 0, NIGHT[0], NIGHT[1], NIGHT[2]), NIGHT_LINE, 3.2, shine=0.22)
    # Stones: thin lighter lines in rows.
    for row, y in enumerate(range(84, 162, 16)):
        line = m_of(lambda d, y=y: d.line([(54 * S, y * S), (140 * S, y * S)], fill=255, width=int(1.4 * S)))
        p.paint(inter(line, body), '#6F8FE0', 0.35)
        for x in range(60 + (row % 2) * 12, 140, 24):
            v = m_of(lambda d, x=x, y=y: d.line([(x * S, y * S), (x * S, (y + 16) * S)], fill=255, width=int(1.2 * S)))
            p.paint(inter(v, body), '#6F8FE0', 0.25)
    # Battlements: a gold band with merlons.
    band = m_of(lambda d: rect(d, 46, 56, 146, 70, 3))
    merlons = m_of(lambda d: [rect(d, x, 38, x + 16, 58, 2) for x in (46, 72, 98 - 2, 130)])
    part(p, union(band, merlons), gold(38, 70), GOLD_LINE, 2.8)
    # The gate: an arch lit gold from inside, with a rose gem keystone.
    gate = m_of(lambda d: (rect(d, 80, 126, 112, 166), ell(d, 96, 126, 16, 16)))
    p.paint(grow(gate, 3), GOLD_LINE)
    p.paint(grow(gate, 1.6), GOLD[1])
    p.paint(gate, radial(96, 150, 34, '#FFF6D0', '#E0A12A'))
    bars = m_of(lambda d: [d.line([(x * S, 116 * S), (x * S, 166 * S)], fill=255, width=int(1.6 * S)) for x in (88, 96, 104)])
    p.paint(inter(bars, gate), GOLD[2], 0.75)
    # Two lit windows.
    for wx in (70, 122):
        w = m_of(lambda d, wx=wx: (rect(d, wx - 5, 94, wx + 5, 110), ell(d, wx, 94, 5, 5)))
        p.paint(grow(w, 1.4), GOLD_LINE)
        p.paint(w, '#FFE08A')
    gem(p, 96, 108, 4.5)
    sparkle(p, 152, 80, 7)
    return p


def yildiz():
    """Markiz Yıldızı: an eight-pointed gold star round a night-blue disc and a rose gem."""
    p = Pic()
    cx, cy = 96, 96
    back = m_of(lambda d: poly(d, star_pts(cx, cy, 82, 40, 8, -90 + 22.5)))
    part(p, back, radial(cx, cy, 82, GOLD[0], GOLD[2]), GOLD_LINE, 2.6, shine=0.2)
    front = m_of(lambda d: poly(d, star_pts(cx, cy, 74, 34, 8, -90)))
    part(p, front, radial(cx - 14, cy - 18, 90, '#FFF6D6', GOLD[1]), GOLD_LINE, 2.8, shine=0.25)
    # A bevel: each point split into a light and a dark half.
    pts = star_pts(cx, cy, 74, 34, 8, -90)
    for i in range(0, 16, 2):
        tip, nxt = pts[i], pts[(i + 1) % 16]
        half = m_of(lambda d, tip=tip, nxt=nxt: poly(d, [(cx, cy), tip, nxt]))
        p.paint(half, GOLD[2], 0.35)
    disc = m_of(lambda d: ell(d, cx, cy, 30, 30))
    p.paint(grow(disc, 4), GOLD_LINE)
    p.paint(grow(disc, 2.6), GOLD[1])
    p.paint(disc, radial(cx - 8, cy - 10, 40, NIGHT[0], NIGHT[2]))
    # Tiny stars in the night disc.
    for (sx, sy, r) in ((84, 86, 3), (110, 92, 2.4), (100, 112, 2.2), (82, 106, 1.8)):
        sparkle(p, sx, sy, r, 0.9)
    gem(p, cx, cy, 11)
    for i in range(8):
        a = math.radians(-90 + 22.5 + i * 45)
        pearl(p, cx + math.cos(a) * 44, cy + math.sin(a) * 44, 3.6)
    sparkle(p, 160, 34, 9)
    sparkle(p, 30, 150, 6, 0.8)
    return p


def crown(p, cx, base, w, h, points=5):
    """A jewelled crown: velvet cap, gold points with pearls, a band of gems."""
    cap = m_of(lambda d: ell(d, cx, base - h * 0.45, w * 0.42, h * 0.5))
    part(p, cap, radial(cx - w * 0.1, base - h * 0.8, h, ROSE[1], ROSE[2]), ROSE_LINE, 2.2, shine=0.25)
    pts = [(cx - w / 2, base)]
    for i in range(points):
        x = cx - w / 2 + w * i / (points - 1)
        tip = base - h * (1.0 if i in (0, points - 1, points // 2) else 0.78)
        if i:
            pts.append((x - w / (points - 1) / 2, base - h * 0.38))
        pts.append((x, tip))
    pts.append((cx + w / 2, base))
    body = m_of(lambda d: poly(d, pts))
    part(p, body, gold(base - h, base), GOLD_LINE, 3.0)
    band = m_of(lambda d: rect(d, cx - w / 2 - 3, base - h * 0.08, cx + w / 2 + 3, base + h * 0.24, 4))
    part(p, band, gold(base - h * 0.1, base + h * 0.24), GOLD_LINE, 2.8)
    for i in range(points):
        x = cx - w / 2 + w * i / (points - 1)
        tip = base - h * (1.0 if i in (0, points - 1, points // 2) else 0.78)
        pearl(p, x, tip - 3, 5 if i == points // 2 else 4.2)
    for i, x in enumerate(np.linspace(cx - w * 0.38, cx + w * 0.38, 5)):
        gem(p, float(x), base + h * 0.08, 5.4 if i == 2 else 4.2, ROSE if i % 2 == 0 else NIGHT, ROSE_LINE if i % 2 == 0 else NIGHT_LINE)


def laurel(p, cx, cy, r, a0, a1, leaves=9):
    """A laurel branch along an arc from a0 to a1 degrees, gold leaves pointing along it."""
    step = (a1 - a0) / (leaves - 1)
    for i in range(leaves):
        a = math.radians(a0 + step * i)
        x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
        tang = a + (math.pi / 2 if step > 0 else -math.pi / 2)
        for side in (-1, 1):
            off = tang + side * 0.6
            lm = m_of(lambda d, x=x, y=y, off=off: poly(d, leaf_pts(x, y, x + math.cos(off) * 20, y + math.sin(off) * 20, 9)))
            part(p, lm, gold(y - 20, y + 20), GOLD_LINE, 1.6, shine=0.3, shade=0.1)


def tac():
    """Dük Tacı: a jewelled crown over a laurel wreath."""
    p = Pic()
    laurel(p, 96, 100, 74, 104, 214, 8)
    laurel(p, 96, 100, 74, 76, -34, 8)
    crown(p, 96, 124, 104, 70)
    sparkle(p, 30, 40, 9)
    sparkle(p, 162, 36, 11)
    sparkle(p, 150, 150, 6, 0.8)
    return p


def gunes():
    """Dük Güneşi: a sunburst round a crowned night-blue medallion, pearls and a rose gem."""
    p = Pic()
    cx, cy = 96, 104
    rays = m_of(lambda d: poly(d, star_pts(cx, cy, 86, 52, 16, -90)))
    part(p, rays, radial(cx, cy, 86, '#FFF4C8', GOLD[2]), GOLD_LINE, 2.2, shine=0.15)
    rays2 = m_of(lambda d: poly(d, star_pts(cx, cy, 72, 50, 16, -90 + 11.25)))
    part(p, rays2, radial(cx, cy, 72, '#FFFBEA', GOLD[1]), GOLD_LINE, 2.0, shine=0.2)
    ring = m_of(lambda d: ell(d, cx, cy, 50, 50))
    part(p, ring, gold(cy - 50, cy + 50), GOLD_LINE, 3.0)
    disc = m_of(lambda d: ell(d, cx, cy, 40, 40))
    p.paint(grow(disc, 2), GOLD_LINE)
    p.paint(disc, radial(cx - 10, cy - 14, 56, NIGHT[0], NIGHT[2]))
    for i in range(16):
        a = math.radians(-90 + i * 22.5)
        pearl(p, cx + math.cos(a) * 45, cy + math.sin(a) * 45, 2.8)
    for (sx, sy, r) in ((78, 92, 3.4), (116, 98, 2.6), (104, 124, 2.4), (80, 120, 2.0), (112, 80, 1.8)):
        sparkle(p, sx, sy, r, 0.95)
    gem(p, cx, cy + 4, 13)
    crown(p, cx, 54, 64, 38)
    sparkle(p, 28, 30, 9)
    sparkle(p, 166, 160, 8)
    return p


EMBLEMS = [('kalkan', kalkan), ('gul', gul), ('kale', kale), ('yildiz', yildiz), ('tac', tac), ('gunes', gunes)]


def main():
    out_dir = os.path.join(APP, 'assets', 'icons')
    pics = {}
    for key, fn in EMBLEMS:
        img = fn().out(N)
        img.save(os.path.join(out_dir, f'rutbe-arma-{key}.png'), optimize=True)
        pics[key] = img
        print('wrote', f'assets/icons/rutbe-arma-{key}.png')
    if len(sys.argv) > 1:
        preview(pics, sys.argv[1])


def preview(pics, where):
    """Each emblem on two shield colours (turkuaz, gece) at 120 and 56 px, as components/family-ui FamilyEmblem draws it."""
    shields = [('#3FD3C2', '#0B5E57'), ('#60A5FA', '#0B1B3F'), ('#FF7DB5', '#9C1857')]
    cell = 150
    sheet = Image.new('RGBA', (cell * len(pics), cell * len(shields)), (24, 16, 36, 255))
    for col, (key, img) in enumerate(pics.items()):
        for row, (top, bottom) in enumerate(shields):
            size = 120 if row < 2 else 60
            sh = Image.new('RGBA', (size, int(size * 1.12)), (0, 0, 0, 0))
            g = np.linspace(0, 1, sh.size[1])[:, None, None]
            a, b = np.array(hexrgb(top), np.float32), np.array(hexrgb(bottom), np.float32)
            arr = np.repeat(a + (b - a) * g, sh.size[0], axis=1)
            sh = Image.fromarray(np.dstack([arr.astype(np.uint8), np.full(arr.shape[:2], 255, np.uint8)]), 'RGBA')
            icon = img.resize((int(size * 0.62), int(size * 0.62)), Image.LANCZOS)
            sh.alpha_composite(icon, ((size - icon.size[0]) // 2, int(size * 0.2)))
            sheet.alpha_composite(sh, (col * cell + (cell - size) // 2, row * cell + 10))
    os.makedirs(where, exist_ok=True)
    sheet.save(os.path.join(where, 'preview.png'))
    big = Image.new('RGBA', (N * len(pics), N), (245, 240, 250, 255))
    for i, img in enumerate(pics.values()):
        big.alpha_composite(img, (i * N, 0))
    big.save(os.path.join(where, 'big.png'))
    print('preview in', where)


if __name__ == '__main__':
    main()
