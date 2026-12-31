"""The daylight version of a screen's backdrop photo, for the light theme (src/components/fx/scenes.ts `day`).

A night photo under a white veil turns grey, whatever the veil's strength. This keeps the picture (its shapes and hues) and
moves its tones up into a bright, colorful band: no part is darker than FLOOR, so the light theme's dark words stay
readable straight on it with only a thin veil.

    python scripts/gunduz-sahne.py ana-sayfa kesfet ...    (needs numpy and Pillow; reads and writes assets/bg)
"""
import pathlib
import sys

import numpy as np
from PIL import Image

BG = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'bg'
SIZE = (720, 1280)
# WCAG relative luminance of the darkest and the brightest tone; tests/backdrop.test.ts counts on the same floor.
FLOOR, CEIL = 0.72, 0.90
# Oklab chroma: how far the photo's own saturation is lifted, and the most a tone gets (more turns neon).
LIFT, MOST = 0.36, 0.085

M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
LUMA = np.array([0.2126, 0.7152, 0.0722])


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def gamma(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def light_of(tone, a, b):
    """Oklab to linear light."""
    return (np.stack([tone, a, b], -1) @ np.linalg.inv(M2).T) ** 3 @ np.linalg.inv(M1).T


def soft(field, radius):
    """A box blur, twice."""
    for axis in (0, 1, 0, 1):
        pad = [(radius + 1, radius) if i == axis else (0, 0) for i in (0, 1)]
        sums = np.cumsum(np.pad(field, pad, mode='edge'), axis=axis)
        size = 2 * radius + 1
        field = (np.take(sums, range(size, sums.shape[axis]), axis) - np.take(sums, range(sums.shape[axis] - size), axis)) / size
    return field


def day(name):
    src = Image.open(BG / f'sahne-{name}.jpg').convert('RGB').resize(SIZE, Image.LANCZOS)
    lab = np.cbrt(linear(np.asarray(src, dtype=np.float64) / 255) @ M1.T) @ M2.T
    tone, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    lo, hi = np.percentile(tone, [2, 99.5])
    # Half by its own brightness, half by its rank among the others: a night photo's dark parts spread over the band too.
    own = np.clip((tone - lo) / (hi - lo), 0, 1)
    edges = np.linspace(0, 1, 512)
    rank = np.interp(tone, np.quantile(tone, edges), edges)
    want = FLOOR + (CEIL - FLOOR) * (0.5 * own + 0.5 * rank)
    # Saturation (color for its own brightness), from around each pixel: a night photo's black parts have none of their
    # own, only noise, so they take the color of what lies near them.
    weight = tone**2 + 1e-4
    near, far = (soft(weight, r) for r in (3, 90))
    a, b = (0.7 * soft(c * weight, 3) / near / np.maximum(soft(tone, 3), 0.25) + 0.3 * soft(c * weight, 90) / far / np.maximum(soft(tone, 90), 0.25) for c in (a, b))
    chroma = np.maximum(np.hypot(a, b), 1e-5)
    ha, hb = a / chroma, b / chroma
    bright = np.cbrt(want)
    # The most color this hue holds at this brightness without leaving the screen's colors.
    low, high = np.zeros_like(tone), np.full_like(tone, 0.3)
    for _ in range(12):
        mid = (low + high) / 2
        rgb = light_of(bright, ha * mid, hb * mid)
        fits = (rgb.min(-1) >= 0) & (rgb.max(-1) <= 1)
        low, high = np.where(fits, mid, low), np.where(fits, high, mid)
    use = np.minimum(MOST * np.tanh(chroma * LIFT / MOST * 2), low * 0.97)
    out = np.clip(light_of(bright, ha * use, hb * use), 0, 1)
    # Bring each pixel to exactly the brightness asked for (white added, or light taken away).
    y = out @ LUMA
    white = np.clip((want - y) / np.maximum(1 - y, 1e-6), 0, 1)[..., None]
    out = out * (1 - white) + white
    out *= np.minimum(1, want / np.maximum(out @ LUMA, 1e-6))[..., None]
    Image.fromarray((gamma(out) * 255 + 0.5).astype(np.uint8)).save(BG / f'sahne-{name}-gunduz.webp', quality=86, method=6)


for scene in sys.argv[1:]:
    day(scene)
    print(scene, (BG / f'sahne-{scene}-gunduz.webp').stat().st_size // 1024, 'KB')
