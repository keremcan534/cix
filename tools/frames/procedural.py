"""A frame drawn from its spec alone (no painted picture): the app's code-drawn frames (components/fx/frames: Ses
halkası, Yörünge, Aurora, Ateş, Altın Taç) as pictures, so they get the same light and the same geometry as the rest.

    spec["procedural"] = {"style": "metal" | "neon" | "iridescent" | "flame", "colors": ["#hex", ...],
                          "crown": false, "gems": 8}

Drawn at twice the size and halved (smooth edges), one picture a frame: a neon tube pulses, flames move; everything
loops over t in [0, 1). The hole's radius is cerceve.HOLE of the side; the ring is the same width on every style.
"""
import math

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from fx import TAU, hexrgb, smooth

BAND = 0.30  # the ring's width, as a share of the hole's radius


def _norm(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)


def _shade(height, color, spec_k=1.0, shininess=28):
    """Light a height field (0..1) of `color` (H×W×3) from the top left."""
    gy, gx = np.gradient(height)
    n = _norm(np.dstack([-gx * 6, -gy * 6, np.ones_like(height)]))
    L = _norm(np.array([-0.45, -0.65, 0.62]))
    diff = np.clip(n @ L, 0, 1)
    H = _norm(L + np.array([0, 0, 1.0]))
    spec = np.clip(n @ H, 0, 1) ** shininess
    return np.clip(color * (0.22 + 0.95 * diff[..., None]) + spec_k * spec[..., None] * 0.95, 0, 1)


def _around(colors, th):
    """Colours spread round the ring (a smooth loop)."""
    cs = [hexrgb(c) for c in colors]
    n = len(cs)
    x = (th / TAU % 1) * n
    i = np.floor(x).astype(int) % n
    f = smooth(0, 1, x - np.floor(x))[..., None]
    A = np.stack(cs)
    return A[i] * (1 - f) + A[(i + 1) % n] * f


def render(spec, hole, size, t):
    """One frame (premultiplied RGBA float, size×size) of a procedural frame at time t."""
    p = spec['procedural']
    S = size * 2
    c = (S - 1) / 2
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    dx, dy = xx - c, yy - c
    r = np.hypot(dx, dy)
    th = np.arctan2(dy, dx)
    r0 = hole * S
    r1 = r0 * (1 + BAND)
    u = (r - r0) / (r1 - r0)
    inside = smooth(-1.2, 0.0, r - r0) * smooth(1.2, 0.0, r - r1)
    style = p.get('style', 'metal')
    colors = p.get('colors', ['#F6BD60'])
    rgb = np.zeros((S, S, 3), np.float32)
    a = np.zeros((S, S), np.float32)
    if style == 'neon':
        # A glass tube lit from inside, pulsing; a soft glow round it.
        base = hexrgb(colors[0])
        mid = (r0 + r1) / 2
        w = (r1 - r0) * 0.22
        pulse = 0.8 + 0.2 * math.sin(TAU * t)
        core = np.exp(-((r - mid) / w) ** 2)
        glow = np.exp(-((r - mid) / (w * 4.5)) ** 2) * 0.7 * pulse
        # Two thin rims of the tube's glass.
        rim = (np.exp(-((r - (mid - 2.2 * w)) / (w * 0.35)) ** 2) + np.exp(-((r - (mid + 2.2 * w)) / (w * 0.35)) ** 2)) * 0.55
        light = np.clip(core * (0.75 + 0.25 * pulse), 0, 1)
        rgb = base * glow[..., None] + (0.55 * base + 0.45)[None, None] * light[..., None] + base * rim[..., None]
        a = np.clip(glow + light + rim, 0, 1)
        rgb = np.minimum(rgb, a[..., None])
    else:
        # A rounded band with two grooves, lit from the top left.
        dome = np.sqrt(np.clip(1 - (2 * u - 1) ** 2, 0, 1))
        groove = 1 - 0.35 * (np.exp(-((u - 0.2) / 0.045) ** 2) + np.exp(-((u - 0.8) / 0.045) ** 2))
        height = dome * groove * (r1 - r0) * 0.5
        if style == 'iridescent':
            col = _around(colors, th + TAU * t)
            col = np.clip(col * 0.85 + 0.12, 0, 1)
        elif style == 'flame':
            col = _around(colors[:2] or ['#B91C1C'], th) * 0.85
        else:
            base = hexrgb(colors[0])
            # Metal: its colour darker in the grooves, paler where it faces the light.
            col = np.broadcast_to(base, (S, S, 3)).astype(np.float32)
        lit = _shade(height, col, spec_k=1.0 if style != 'flame' else 0.6)
        rgb = lit * inside[..., None]
        a = inside.copy()
        # Gems round the band.
        n = int(p.get('gems', 8))
        gc = [hexrgb(x) for x in p.get('gem_colors', colors[1:] or colors)]
        for i in range(n):
            ang = -math.pi / 2 + TAU * i / n
            gx, gy = c + math.cos(ang) * (r0 + r1) / 2, c + math.sin(ang) * (r0 + r1) / 2
            gr = (r1 - r0) * (0.42 if i % 2 == 0 else 0.3)
            d = np.hypot(xx - gx, yy - gy)
            m = smooth(gr + 1.2, gr - 0.4, d)
            if not m.any():
                continue
            # A setting (metal) a little wider, then the stone.
            bez = smooth(gr * 1.35 + 1.2, gr * 1.35 - 0.4, d) * (1 - m)
            hb = np.sqrt(np.clip(1 - (d / (gr * 1.35)) ** 2, 0, 1)) * gr * 0.4
            metal = _shade(hb, np.broadcast_to(hexrgb(colors[0]) if style != 'iridescent' else np.array([0.95, 0.93, 0.85], np.float32), (S, S, 3)))
            rgb = rgb * (1 - bez[..., None]) + metal * bez[..., None]
            hg = np.sqrt(np.clip(1 - (d / gr) ** 2, 0, 1)) * gr * 0.9
            stone = _shade(hg, np.broadcast_to(gc[i % len(gc)] * 0.9, (S, S, 3)), spec_k=1.3, shininess=50)
            rgb = rgb * (1 - m[..., None]) + stone * m[..., None]
            a = np.maximum(a, np.maximum(m, bez))
        if style == 'flame':
            # Tongues of fire round the ring, taller at the top, moving (whole waves a loop: it loops).
            ang = th + math.pi / 2  # 0 at the top
            up = 0.55 + 0.45 * np.cos(ang)
            wave = (0.55 + 0.25 * np.sin(9 * th + TAU * 2 * t) + 0.15 * np.sin(17 * th - TAU * 3 * t) + 0.1 * np.sin(5 * th + TAU * t))
            height_f = (r1 - r0) * (0.6 + 1.5 * up) * np.clip(wave, 0, None)
            k = np.clip((r - r1 + (r1 - r0) * 0.3) / np.maximum(height_f, 1e-3), 0, 1.5)
            fl = smooth(1.0, 0.55, k) * (r > r0 + (r1 - r0) * 0.5)
            fcol = np.where(k[..., None] < 0.35, np.array([1, 0.92, 0.55]), np.where(k[..., None] < 0.7, np.array([1, 0.55, 0.12]), np.array([0.85, 0.15, 0.05])))
            fcol = ndimage.gaussian_filter(fcol, (2, 2, 0))
            fa = fl * 0.92
            # Behind the band.
            rgb = rgb + fcol * fa[..., None] * (1 - a[..., None])
            a = a + fa * (1 - a)
        if p.get('crown'):
            rgb, a = _crown(rgb, a, c, r0, r1, S, colors)
    img = np.dstack([rgb, a])
    # Halve: smooth edges.
    out = img.reshape(size, 2, size, 2, 4).mean((1, 3))
    return out


def _crown(rgb, a, c, r0, r1, S, colors):
    """A five-pointed crown sitting on the ring's top."""
    base_y = c - r1 + (r1 - r0) * 0.35
    w = r0 * 1.25
    h = r0 * 0.75
    pts = [(c - w / 2, base_y), (c - w / 2, base_y - h * 0.55), (c - w * 0.3, base_y - h * 0.3), (c - w * 0.17, base_y - h * 0.85),
           (c, base_y - h * 0.45), (c + w * 0.17, base_y - h * 0.85), (c + w * 0.3, base_y - h * 0.3), (c + w / 2, base_y - h * 0.55),
           (c + w / 2, base_y)]
    m = Image.new('L', (S, S), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    mask = np.asarray(m, np.float32) / 255
    mask = ndimage.gaussian_filter(mask, 0.8)
    dist = ndimage.distance_transform_edt(mask > 0.5)
    height = np.clip(dist / (h * 0.12), 0, 1) ** 0.6 * h * 0.12
    gold = np.broadcast_to(hexrgb(colors[0]), (S, S, 3))
    lit = _shade(height, gold)
    rgb = rgb * (1 - mask[..., None]) + lit * mask[..., None]
    a = np.maximum(a, mask)
    # Three jewels on the points, one on the band.
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    for (x, y), gr, col in [((c - w * 0.17, base_y - h * 0.85), h * 0.07, '#FF6576'), ((c + w * 0.17, base_y - h * 0.85), h * 0.07, '#FF6576'),
                            ((c, base_y - h * 0.2), h * 0.1, '#13D9DF')]:
        d = np.hypot(xx - x, yy - y)
        m2 = smooth(gr + 1, gr - 0.5, d)
        hg = np.sqrt(np.clip(1 - (d / gr) ** 2, 0, 1)) * gr
        stone = _shade(hg, np.broadcast_to(hexrgb(col), (S, S, 3)), spec_k=1.3, shininess=50)
        rgb = rgb * (1 - m2[..., None]) + stone * m2[..., None]
        a = np.maximum(a, m2)
    return rgb, a


def frames(spec, hole, size, n):
    """The frame's n pictures (PIL RGBA, straight alpha) over one loop."""
    out = []
    for i in range(n):
        f = render(spec, hole, size, i / n)
        a = np.clip(f[..., 3:4], 0, 1)
        rgb = np.clip(f[..., :3] / np.maximum(a, 1e-6), 0, 1)
        out.append(Image.fromarray((np.dstack([rgb, a]) * 255 + 0.5).astype(np.uint8), 'RGBA'))
    return out
