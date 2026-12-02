"""Google Play developer profile art (NevaLabs), from the owners' own logo files in marka/nevalabs.

Icon: 512x512, the black corners outside the rounded square filled from the art itself (Play rounds it again).
Header: 4096x2304, the owners' banner scaled up. Both opaque and under 1 MB.
"""
import os
import numpy as np
import cv2
from PIL import Image
K = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(K), 'gelistirici-profili')
SRC = os.path.join(K, 'marka', 'nevalabs')

a = np.array(Image.open(os.path.join(SRC, 'simge.jpg')).convert('RGB')).astype(np.float32)
n, m = a.shape[:2]
R, INSET = 262 * n / 1254, 10 * n / 1254           # corner radius of the art, and a margin past its soft edge
yy, xx = np.mgrid[0:n, 0:m].astype(np.float32)
cx = np.clip(xx, R, m - 1 - R)
cy = np.clip(yy, R, n - 1 - R)
dx, dy = xx - cx, yy - cy
dist = np.hypot(dx, dy)
scale = np.where(dist > R - INSET, (R - INSET) / np.maximum(dist, 1e-3), 1).astype(np.float32)
# Corner pixels take the colour of the nearest point inside the rounded square.
out = cv2.remap(a, (cx + dx * scale).astype(np.float32), (cy + dy * scale).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
soft = cv2.GaussianBlur(out, (0, 0), 9)
t = np.clip((dist - (R - INSET)) / 6, 0, 1)[..., None]
out = out * (1 - t) + soft * t
Image.fromarray(out.clip(0, 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(
    os.path.join(OUT, 'simge-512.png'), optimize=True)

im = Image.open(os.path.join(SRC, 'ust-gorsel.jpg')).convert('RGB')
W, H = 4096, 2304
s = max(W / im.width, H / im.height)
im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
x, y = (im.width - W) // 2, (im.height - H) // 2
im = im.crop((x, y, x + W, y + H))
p = os.path.join(OUT, 'ust-gorsel-4096x2304.jpg')
for q in (94, 92, 90, 87, 84, 80):
    im.save(p, quality=q, optimize=True, progressive=True)
    if os.path.getsize(p) < 1_000_000:
        break
for f in sorted(os.listdir(OUT)):
    if not f.endswith('.md'):
        i = Image.open(os.path.join(OUT, f))
        print(f, i.size, i.mode, os.path.getsize(os.path.join(OUT, f)))
