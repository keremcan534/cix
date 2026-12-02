"""The game table's drawn pieces (components/tables): the four suits, the three court emblems (white, tinted in the app),
the card back and the felt's weave. Ours, drawn by this script; run again after a change:

    python scripts/make-table-art.py            (needs Pillow and numpy)
"""
import math
import os

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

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


def crown(d, n, _):
    base = [(0.12, 0.74), (0.06, 0.28), (0.28, 0.5), (0.5, 0.14), (0.72, 0.5), (0.94, 0.28), (0.88, 0.74)]
    d.polygon([(x * n, y * n) for x, y in base], fill=255)
    for x, y, r in [(0.06, 0.24, 0.055), (0.5, 0.1, 0.065), (0.94, 0.24, 0.055)]:
        d.ellipse([(x - r) * n, (y - r) * n, (x + r) * n, (y + r) * n], fill=255)
    d.rounded_rectangle([0.12 * n, 0.78 * n, 0.88 * n, 0.88 * n], radius=0.04 * n, fill=255)
    for x in (0.3, 0.5, 0.7):
        d.polygon([(x * n, 0.54 * n), ((x + 0.05) * n, 0.62 * n), (x * n, 0.7 * n), ((x - 0.05) * n, 0.62 * n)], fill=0)


def tiara(d, n, _):
    d.pieslice([0.06 * n, 0.3 * n, 0.94 * n, 1.22 * n], 180, 360, fill=255)
    d.pieslice([0.16 * n, 0.5 * n, 0.84 * n, 1.2 * n], 180, 360, fill=0)
    d.rectangle([0, 0.84 * n, n, n], fill=0)
    for i, x in enumerate([0.14, 0.32, 0.5, 0.68, 0.86]):
        top = 0.34 - 0.2 * (1 - abs(x - 0.5) / 0.36)
        y0 = 0.42 + 0.2 * abs(x - 0.5) * 1.4
        d.polygon([((x - 0.055) * n, y0 * n), (x * n, top * n), ((x + 0.055) * n, y0 * n)], fill=255)
        r = 0.045 if i != 2 else 0.06
        d.ellipse([(x - r) * n, (top - r) * n, (x + r) * n, (top + r) * n], fill=255)
    d.polygon([(0.5 * n, 0.36 * n), (0.56 * n, 0.43 * n), (0.5 * n, 0.5 * n), (0.44 * n, 0.43 * n)], fill=0)


def shield(d, n, _):
    pts = [(0.5, 0.06), (0.62, 0.13), (0.88, 0.15)]
    for k in range(24):
        t = k / 23
        pts.append((0.88 - 0.38 * t ** 1.7, 0.15 + 0.33 + 0.46 * t))
    left = [(1 - x, y) for x, y in reversed(pts[2:])] + [(0.38, 0.13)]
    d.polygon([(x * n, y * n) for x, y in pts + left], fill=255)
    star = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5
        r = 0.22 if k % 2 == 0 else 0.095
        star.append(((0.5 + r * math.cos(a)) * n, (0.46 + r * math.sin(a)) * n))
    d.polygon(star, fill=0)


white('kupa', mask(96, heart))
white('karo', mask(96, diamond))
white('sinek', mask(96, club))
white('maca', mask(96, spade))
white('papaz', mask(160, crown))
white('kiz', mask(160, tiara))
white('vale', mask(160, shield))


# --- The card back: wine velvet, a gold double frame, a fine lattice and a medallion -------------------------------
def card_back(w=240, h=346):
    W, H = w * S, h * S
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.hypot((xx - W / 2) / W, (yy - H / 2) / H) * 1.5
    t = np.clip(d, 0, 1)[..., None]
    rgb = (1 - t) * np.array([150, 22, 72]) + t * np.array([52, 6, 28])
    img = Image.fromarray(rgb.astype(np.uint8), 'RGB').convert('RGBA')
    gold = (242, 199, 110)
    line = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(line)
    step = 30 * S
    for k in range(-H, W + H, step):
        d1.line([(k, 0), (k + H, H)], fill=gold + (70,), width=S)
        d1.line([(k, H), (k + H, 0)], fill=gold + (70,), width=S)
    for i in range(0, W // step + 2):
        for j in range(0, 2 * H // step + 2):
            x = i * step + (j % 2) * step / 2
            y = j * step / 2
            r = 2.4 * S
            d1.ellipse([x - r, y - r, x + r, y + r], fill=gold + (150,))
    inner = Image.new('L', (W, H), 0)
    ImageDraw.Draw(inner).rounded_rectangle([17 * S, 17 * S, W - 17 * S, H - 17 * S], radius=14 * S, fill=255)
    line.putalpha(ImageChops.multiply(line.getchannel('A'), inner))
    img.alpha_composite(line)
    d2 = ImageDraw.Draw(img)
    d2.rounded_rectangle([9 * S, 9 * S, W - 9 * S, H - 9 * S], radius=18 * S, outline=gold + (255,), width=int(2.6 * S))
    d2.rounded_rectangle([16 * S, 16 * S, W - 16 * S, H - 16 * S], radius=13 * S, outline=(255, 226, 160, 190), width=S)
    cx, cy = W / 2, H / 2
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([cx - 62 * S, cy - 62 * S, cx + 62 * S, cy + 62 * S], fill=(255, 190, 120, 120))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(16 * S)))
    d3 = ImageDraw.Draw(img)
    for r, fill, width in [(54, (70, 8, 36, 255), 0), (54, None, 3), (47, None, 1)]:
        box = [cx - r * S, cy - r * S, cx + r * S, cy + r * S]
        if fill:
            d3.ellipse(box, fill=fill)
        else:
            d3.ellipse(box, outline=gold + (255,), width=width * S)
    for k in range(16):
        a = k * math.pi / 8
        for r0, r1 in [(22, 43)]:
            d3.line([(cx + r0 * S * math.cos(a), cy + r0 * S * math.sin(a)), (cx + r1 * S * math.cos(a), cy + r1 * S * math.sin(a))], fill=gold + (150,), width=S)
    d3.polygon(heart_points(300, cx, cy, 24 * S), fill=(255, 214, 138, 255))
    d3.polygon(heart_points(300, cx, cy, 17 * S), fill=(206, 34, 96, 255))
    # Light from the upper left.
    sheen = np.clip(1 - (xx / W + yy / H) / 0.9, 0, 1) * 46
    light = Image.fromarray(np.dstack([np.full((H, W), 255), np.full((H, W), 255), np.full((H, W), 255), sheen]).astype(np.uint8), 'RGBA')
    img.alpha_composite(light)
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, W - 1, H - 1], radius=24 * S, fill=255)
    img.putalpha(m)
    img.resize((w, h), Image.LANCZOS).quantize(200, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, 'kart-arka.png'), optimize=True)


# --- The felt's weave: a grey veil the app lays over a game's own colour --------------------------------------------
def felt(n=180):
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 1, (n, n))
    fine = np.asarray(Image.fromarray(((noise * 40) + 128).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)), np.float32) - 128
    yy, xx = np.mgrid[0:n, 0:n]
    weave = (np.sin((xx + yy) * math.pi / 2) + np.sin((xx - yy) * math.pi / 2)) * 3
    v = fine * 0.9 + weave
    a = np.clip(np.abs(v) * 1.1, 0, 26)
    c = np.where(v > 0, 255, 0)
    a = np.round(a / 3) * 3
    Image.fromarray(np.dstack([c, c, c, a]).astype(np.uint8), 'RGBA').quantize(32, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, 'kece.png'), optimize=True)


# --- The room menu's picture: a card behind an Okey tile ------------------------------------------------------------
def icon(n=192):
    N = n * S
    out = Image.new('RGBA', (N, N), (0, 0, 0, 0))

    def piece(w, h, r, top, bottom, rim, draw, angle, at):
        yy = np.linspace(0, 1, h)[:, None, None]
        rgb = (1 - yy) * np.array(top) + yy * np.array(bottom)
        img = Image.fromarray(np.broadcast_to(rgb, (h, w, 3)).astype(np.uint8), 'RGB').convert('RGBA')
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=r, outline=rim, width=5 * S)
        draw(d, w, h)
        light = Image.new('RGBA', (w, h), (255, 255, 255, 0))
        ImageDraw.Draw(light).rounded_rectangle([8 * S, 7 * S, w - 8 * S, h * 0.34], radius=r * 0.7, fill=(255, 255, 255, 70))
        img.alpha_composite(light)
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
        img.putalpha(m)
        img = img.rotate(angle, Image.BICUBIC, expand=True)
        shade = Image.new('RGBA', img.size, (0, 0, 0, 0))
        shade.putalpha(img.getchannel('A').point(lambda a: a * 120 // 255))
        x, y = at
        out.alpha_composite(shade.filter(ImageFilter.GaussianBlur(5 * S)), (x + 2 * S, y + 6 * S))
        out.alpha_composite(img, (x, y))

    def back(d, w, h):
        d.polygon(heart_points(300, w / 2, h / 2, w * 0.26), fill=(255, 214, 138, 255))
        d.polygon(heart_points(300, w / 2, h / 2, w * 0.18), fill=(206, 34, 96, 255))

    def tile(d, w, h):
        d.polygon(heart_points(300, w / 2, h * 0.4, w * 0.3), fill=(211, 18, 63, 255))
        d.ellipse([w / 2 - 9 * S, h * 0.76 - 9 * S, w / 2 + 9 * S, h * 0.76 + 9 * S], fill=(211, 18, 63, 255))

    piece(86 * S, 124 * S, 15 * S, (166, 28, 84), (70, 8, 36), (242, 199, 110, 255), back, 16, (14 * S, 16 * S))
    piece(84 * S, 118 * S, 16 * S, (255, 253, 245), (232, 216, 180), (217, 164, 65, 255), tile, -9, (78 * S, 52 * S))
    out.resize((n, n), Image.LANCZOS).save(os.path.join(OUT, 'masa.png'), optimize=True)


card_back()
felt()
icon()
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)))
