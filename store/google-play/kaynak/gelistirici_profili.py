"""Google Play developer profile art (NevaLabs): 512 icon and 4096x2304 header, both opaque and under 1 MB."""
import os
from PIL import Image, ImageDraw, ImageFont
K = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(K), 'gelistirici-profili')
W, H = 4096, 2304

Image.open(os.path.join(K, 'marka', 'ikon-1024.png')).convert('RGB').resize((512, 512), Image.LANCZOS).save(
    os.path.join(OUT, 'simge-512.png'), optimize=True)

# Background: painted small with numpy-free radial falloff, then enlarged (smooth, so it compresses well).
w, h = 512, 288
base = Image.new('RGB', (w, h))
px = base.load()
glows = [((70, 60), 300, (19, 160, 190)), ((450, 235), 300, (215, 60, 130)), ((256, 150), 240, (70, 50, 130))]
for y in range(h):
    for x in range(w):
        r, g, b = 8, 15, 30
        for (cx, cy), rad, (cr, cg, cb) in glows:
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** .5 / rad
            a = max(0.0, 1 - d) ** 2 * .6
            r, g, b = r + (cr - r) * a, g + (cg - g) * a, b + (cb - b) * a
        px[x, y] = (int(r), int(g), int(b))
im = base.resize((W, H), Image.BICUBIC).convert('RGBA')

mark = Image.open(os.path.join(K, 'marka', 'ikon-on-plan.png')).convert('RGBA')
mark = mark.crop(mark.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox())
mark.thumbnail((860, 860), Image.LANCZOS)
f1 = ImageFont.truetype(os.path.join(K, 'fontlar', 'PlusJakartaSans_800ExtraBold.ttf'), 330)
f2 = ImageFont.truetype(os.path.join(K, 'fontlar', 'PlusJakartaSans_500Medium.ttf'), 118)
d = ImageDraw.Draw(im)
tw = max(d.textlength('NevaLabs', font=f1), d.textlength('SimilarClub uygulamasının geliştiricisi', font=f2))
gap = 150
x0 = int((W - (mark.width + gap + tw)) / 2)
im.alpha_composite(mark, (x0, (H - mark.height) // 2))
tx = x0 + mark.width + gap
d.text((tx, H / 2 + 40), 'NevaLabs', font=f1, fill='white', anchor='ls')
d.text((tx + 8, H / 2 + 230), 'SimilarClub uygulamasının geliştiricisi', font=f2, fill=(205, 220, 238), anchor='ls')
p = os.path.join(OUT, 'ust-gorsel-4096x2304.jpg')
for q in (92, 88, 84, 80):
    im.convert('RGB').save(p, quality=q, optimize=True, progressive=True)
    if os.path.getsize(p) < 1_000_000:
        break
for n in os.listdir(OUT):
    if not n.endswith('.md'):
        i = Image.open(os.path.join(OUT, n)); print(n, i.size, i.mode, os.path.getsize(os.path.join(OUT, n)))
