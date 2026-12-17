"""Find old motions that only turn the whole picture left and right (a fake 3D sway, not animation).

    python sallanma.py old/*-m.webp

Prints, per motion, how much the drawn width changes while the height stays: a turn squashes the picture
sideways. Candidates (width ≥ 6% with height ≤ 4%) are to be checked by eye, since wings that flap widen a
picture too; the ones that only sway get "sway": true in their spec, so the generator drops the motion and
puts the light on the still's stones instead.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageSequence


def spread(path, side=128):
    ws, hs = [], []
    for f in ImageSequence.Iterator(Image.open(path)):
        a = np.asarray(f.convert('RGBA').resize((side, side)))[..., 3] > 60
        ys, xs = np.nonzero(a)
        if len(xs) < 50:
            continue
        ws.append(np.percentile(xs, 99) - np.percentile(xs, 1))
        hs.append(np.percentile(ys, 99) - np.percentile(ys, 1))
    ws, hs = np.array(ws), np.array(hs)
    return float(np.ptp(ws) / ws.mean()), float(np.ptp(hs) / hs.mean())


if __name__ == '__main__':
    rows = []
    for p in sys.argv[1:]:
        w, h = spread(p)
        rows.append((w, h, os.path.basename(p)))
    for w, h, name in sorted(rows, reverse=True):
        flag = 'ADAY' if w >= 0.06 and h <= 0.04 else ''
        print(f'{name:24} en {w:.3f} boy {h:.3f} {flag}')
