"""The game table's four suits (components/tables), white, tinted in the app. The other pictures there are webp art
made for the owners (docs/VARLIK_KAYNAKLARI.md). Ours, drawn by this script; run again after a change:

    python scripts/make-table-art.py            (needs Pillow and numpy)
"""
import math
import os

import numpy as np
from PIL import Image, ImageChops, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'images', 'tables')
os.makedirs(OUT, exist_ok=True)
S = 4  # drawn larger, then scaled down


def mask(size, draw):
    m = Image.new('L', (size * S, size * S), 0)
    draw(ImageDraw.Draw(m), size * S, m)
    return m.resize((size, size), Image.LANCZOS)


def white(name, m):
    img = Image.new('RGBA', m.size, (255, 255, 255, 0))
    img.putalpha(m)
    img.save(os.path.join(OUT, name + '.png'), optimize=True)


def heart_points(n, cx, cy, r, flip=1):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((cx + x * r / 16, cy - flip * (y + 2.4) * r / 16))
    return pts


def heart(d, n, _):
    d.polygon(heart_points(400, n * 0.5, n * 0.5, n * 0.46), fill=255)


def diamond(d, n, _):
    pts = []
    corners = [(0.5, 0.04), (0.88, 0.5), (0.5, 0.96), (0.12, 0.5)]
    for i in range(4):
        (x0, y0), (x1, y1) = corners[i], corners[(i + 1) % 4]
        # The sides bend inwards a little.
        mx, my = (x0 + x1) / 2 * 0.93 + 0.5 * 0.07, (y0 + y1) / 2 * 0.93 + 0.5 * 0.07
        for k in range(24):
            t = k / 24
            pts.append((n * ((1 - t) ** 2 * x0 + 2 * t * (1 - t) * mx + t * t * x1), n * ((1 - t) ** 2 * y0 + 2 * t * (1 - t) * my + t * t * y1)))
    d.polygon(pts, fill=255)


def stem(d, n):
    pts = [(0.5, 0.5)]
    for k in range(20):
        t = k / 19
        pts.append((0.5 + 0.02 + 0.2 * t ** 2.4, 0.6 + 0.35 * t))
    for k in range(20):
        t = 1 - k / 19
        pts.append((0.5 - 0.02 - 0.2 * t ** 2.4, 0.6 + 0.35 * t))
    d.polygon([(x * n, y * n) for x, y in pts], fill=255)


def club(d, n, _):
    r = 0.215
    for x, y in [(0.5, 0.25), (0.275, 0.55), (0.725, 0.55)]:
        d.ellipse([(x - r) * n, (y - r) * n, (x + r) * n, (y + r) * n], fill=255)
    d.ellipse([0.4 * n, 0.36 * n, 0.6 * n, 0.62 * n], fill=255)
    stem(d, n)


def spade(d, n, _):
    d.polygon(heart_points(400, n * 0.5, n * 0.43, n * 0.43, flip=-1), fill=255)
    stem(d, n)


white('kupa', mask(96, heart))
white('karo', mask(96, diamond))
white('sinek', mask(96, club))
white('maca', mask(96, spade))
