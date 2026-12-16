# Rütbe profil arka planları (Özel profil arka planı, RANK_PROFILE_BACKGROUND): one picture per tier, drawn in code so
# it can be drawn again (python app/scripts/make-rank-profile-bg.py; Pillow). A deep night-blue base, the tier's light
# at the top, fine filigree arcs and rosettes in its colours, motes of light; richer from Şövalye to Dük (Dük: gold rays).
# The bottom stays calm and dark: the person's name and details are written there. Writes
# app/assets/rank/profil-rutbe-N.webp (1080 x 1200). Codex (the owners' design tool) can replace them with richer art.
import math, os, random
from PIL import Image, ImageDraw, ImageFilter

W, H = 1080, 1200
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'rank')
TIERS = {
    1: dict(accent=(148, 163, 184), second=(255, 101, 118), rings=2, rosettes=2, motes=18, rays=0),
    2: dict(accent=(45, 212, 191), second=(232, 160, 140), rings=3, rosettes=3, motes=26, rays=0),
    3: dict(accent=(96, 165, 250), second=(246, 189, 96), rings=4, rosettes=4, motes=34, rays=0),
    4: dict(accent=(244, 114, 182), second=(246, 189, 96), rings=5, rosettes=6, motes=44, rays=6),
    5: dict(accent=(252, 211, 77), second=(255, 244, 222), rings=6, rosettes=8, motes=60, rays=12),
}

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def base():
    img = Image.new('RGB', (W, H))
    px = img.load()
    top, bottom = (19, 23, 38), (11, 14, 24)
    for y in range(H):
        c = lerp(top, bottom, y / H)
        for x in range(W):
            px[x, y] = c
    return img

def glow(size, color, alpha, blur):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy, r = size
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(blur))

def draw(tier, spec):
    rnd = random.Random(tier * 977)
    img = base().convert('RGBA')
    a, b = spec['accent'], spec['second']
    # The tier's light at the top.
    img = Image.alpha_composite(img, glow((W // 2, -80, 620), a, 90, 160))
    img = Image.alpha_composite(img, glow((W // 2, 120, 260), b, 40, 120))
    # Light rays (Markiz, Dük).
    if spec['rays']:
        rays = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(rays)
        for i in range(spec['rays']):
            ang = math.pi * (0.15 + 0.7 * i / max(1, spec['rays'] - 1))
            x2, y2 = W / 2 + math.cos(ang) * 1400, -60 + math.sin(ang) * 1400
            d.polygon([(W / 2 - 6, -60), (W / 2 + 6, -60), (x2 + 60, y2), (x2 - 60, y2)], fill=a + (22,))
        img = Image.alpha_composite(img, rays.filter(ImageFilter.GaussianBlur(18)))
    # Filigree: concentric arcs round the top centre, finer and more of them toward Dük.
    lines = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lines)
    for i in range(spec['rings']):
        r = 260 + i * 90
        col = (a if i % 2 == 0 else b) + (120 - i * 12,)
        d.arc((W / 2 - r, -r * 0.55 - 40, W / 2 + r, r * 0.55 + 40 + 120), 10, 170, fill=col, width=2)
        # Little beads along the arc.
        for k in range(9 + i * 3):
            t = math.radians(15 + 150 * k / (8 + i * 3))
            x, y = W / 2 + r * math.cos(t), 40 + (r * 0.55 + 40) * math.sin(t)
            d.ellipse((x - 3, y - 3, x + 3, y + 3), fill=col)
    # Rosettes in the corners and along the sides.
    spots = [(120, 140), (W - 120, 140), (70, 420), (W - 70, 420), (210, 300), (W - 210, 300), (40, 650), (W - 40, 650)]
    for (x, y) in spots[: spec['rosettes']]:
        for petal in range(8):
            t = petal * math.pi / 4
            px, py = x + math.cos(t) * 34, y + math.sin(t) * 34
            d.ellipse((px - 22, py - 22, px + 22, py + 22), outline=a + (130,), width=2)
        d.ellipse((x - 12, y - 12, x + 12, y + 12), outline=b + (170,), width=2)
        d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=b + (200,))
    img = Image.alpha_composite(img, lines.filter(ImageFilter.GaussianBlur(0.6)))
    shine = lines.filter(ImageFilter.GaussianBlur(6))
    img = Image.alpha_composite(img, shine)
    # Motes of light (bokeh), most in the upper half.
    motes = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(motes)
    for _ in range(spec['motes']):
        x = rnd.uniform(0, W)
        y = abs(rnd.gauss(0, H * 0.32))
        r = rnd.uniform(3, 14)
        c = a if rnd.random() < 0.6 else b
        d.ellipse((x - r, y - r, x + r, y + r), fill=c + (int(rnd.uniform(40, 130)),))
    img = Image.alpha_composite(img, motes.filter(ImageFilter.GaussianBlur(2.5)))
    # The bottom calm: a fade to the page's dark.
    fade = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    fp = fade.load()
    for y in range(H):
        k = max(0.0, (y - H * 0.55) / (H * 0.45))
        alpha = int(min(1.0, k) ** 1.4 * 235)
        for x in range(W):
            fp[x, y] = (11, 14, 24, alpha)
    img = Image.alpha_composite(img, fade)
    return img.convert('RGB')

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for tier, spec in TIERS.items():
        path = os.path.join(OUT, f'profil-rutbe-{tier}.webp')
        draw(tier, spec).save(path, 'WEBP', quality=72, method=6)
        print(path, os.path.getsize(path))
