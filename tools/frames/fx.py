"""The light a frame's motion adds, drawn in code over its painted picture (numpy, premultiplied RGBA, 0..1).

Every layer loops exactly over t in [0, 1): the first and last frames meet without a jump. Every light falls on the
frame itself (owners, 17 Dec 2026: "ışık çerçevenin dışından veya içinden değil, üzerinden olmalı: taşlarda, gözlerde,
desenlerde"): nothing is drawn past the picture's own drawn pixels of that frame, nothing in the hole (the photo).

Layers:
  sweep    a light that runs round the ring once a loop, riding on the metal's relief and catching its fine pattern
           (engraving, feathers, scales), and a thin bright arc on the ring's inner line where it passes (as the
           owners' Mistik Soyluluk examples);
  flares   the gems and glowing eyes light up from within in turn, with a small four-pointed glint, clipped to them;
  glitter  small sparks that come and go on the ornament.
Off by default, on only with spec `air`: a halo round the ornament and the motif's particles in the air (embers,
bubbles, petals, hearts, snow, stars, leaves, gold dust).
"""
import colorsys
import math

import numpy as np
from scipy import ndimage

TAU = 2 * math.pi
MOTIFS = ('dust', 'embers', 'bubbles', 'petals', 'hearts', 'snow', 'stars', 'leaves', 'none')


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def palette(rgba, n=4):
    """The frame's own colours, most telling first: a small k-means over its solid, coloured pixels (a colour that
    is both common and vivid wins over a grey shadow)."""
    px = rgba.reshape(-1, 4)
    a = px[:, 3]
    px = px[a > 0.8][:, :3] / np.maximum(a[a > 0.8, None], 1e-6)
    if len(px) < 50:
        return [np.array([1, 0.85, 0.5], np.float32)]
    hsv = np.array([colorsys.rgb_to_hsv(*c) for c in px[:: max(1, len(px) // 4000)]])
    rgb = px[:: max(1, len(px) // 4000)]
    w = hsv[:, 1] * hsv[:, 2] + 0.05
    rng = np.random.default_rng(7)
    cent = rgb[rng.choice(len(rgb), n, replace=False)]
    for _ in range(12):
        lab = np.argmin(((rgb[:, None] - cent[None]) ** 2).sum(-1), 1)
        for k in range(n):
            m = lab == k
            if m.any():
                cent[k] = (rgb[m] * w[m, None]).sum(0) / w[m].sum()
    score = [(w[lab == k].sum(), k) for k in range(n)]
    out = []
    for _, k in sorted(score, reverse=True):
        h, s, v = colorsys.rgb_to_hsv(*cent[k])
        # As light: full value, a little less saturated.
        out.append(np.array(colorsys.hsv_to_rgb(h, min(1, s * 0.9), max(v, 0.85)), np.float32))
    return out


def gems(rgba, inside, maxn=10):
    """The gems: small, vivid, bright blobs on the ornament; their centres and sizes (px), the biggest first."""
    a = rgba[..., 3]
    rgb = rgba[..., :3] / np.maximum(a[..., None], 1e-6)
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    m = (a > 0.85) & (sat > 0.45) & (mx > 0.55) & ~inside
    m = ndimage.binary_opening(m, iterations=1)
    lab, n = ndimage.label(m)
    if not n:
        return []
    idx = np.arange(1, n + 1)
    area = ndimage.sum(m, lab, idx)
    com = ndimage.center_of_mass(m, lab, idx)
    side = rgba.shape[0]
    out = []
    for ar, (y, x), i in sorted(zip(area, com, idx), reverse=True):
        if not (side * side * 0.00008 < ar < side * side * 0.012):
            continue
        sl = ndimage.find_objects((lab == i).astype(int))[0]
        hgt, wid = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if max(hgt, wid) > 2.6 * min(hgt, wid):  # a streak of colour, not a stone
            continue
        out.append((x, y, math.sqrt(ar / math.pi), rgb[int(y), int(x)]))
        if len(out) >= maxn:
            break
    return out


def star(size, rays=4, sharp=7.0):
    """A sparkle: a bright core with thin rays (size px square, 0..1)."""
    s = size
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    c = (s - 1) / 2
    x, y = (xx - c) / c, (yy - c) / c
    r = np.hypot(x, y) + 1e-6
    th = np.arctan2(y, x)
    ray = np.abs(np.cos(th * rays / 2)) ** (sharp * 6)
    core = np.exp(-(r / 0.16) ** 2)
    glow = np.exp(-(r / 0.45) ** 2) * 0.35
    rays_ = ray * np.clip(1 - r, 0, 1) ** 1.6
    return np.clip(core + glow + rays_, 0, 1)


def stamp(light, sprite, x, y, gain, color):
    """Adds `sprite` × gain × color to the light buffer (H×W×3) centred on (x, y), clipped at the edges."""
    h, w = light.shape[:2]
    s = sprite.shape[0]
    x0, y0 = int(round(x - s / 2)), int(round(y - s / 2))
    xa, ya, xb, yb = max(0, x0), max(0, y0), min(w, x0 + s), min(h, y0 + s)
    if xa >= xb or ya >= yb or gain <= 0:
        return
    light[ya:yb, xa:xb] += sprite[ya - y0:yb - y0, xa - x0:xb - x0, None] * (gain * color)[None, None]


def heart(s):
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    x, y = (xx - (s - 1) / 2) / (s / 2.4), -(yy - (s - 1) / 2) / (s / 2.4) + 0.25
    f = (x * x + y * y - 1) ** 3 - x * x * y ** 3
    return smooth(0.06, -0.06, f)


def ellipse(s, ax, ay, ang, soft=0.18):
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    c = (s - 1) / 2
    x, y = (xx - c) / c, (yy - c) / c
    ca, sa = math.cos(ang), math.sin(ang)
    u, v = x * ca + y * sa, -x * sa + y * ca
    d = np.sqrt((u / ax) ** 2 + (v / ay) ** 2)
    return smooth(1.0, 1.0 - soft, d)


def ring_sprite(s, width=0.16):
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    c = (s - 1) / 2
    r = np.hypot(xx - c, yy - c) / c
    edge = np.exp(-((r - 0.82) / width) ** 2)
    shine = np.exp(-(((xx - c * 0.65) / (c * 0.22)) ** 2 + ((yy - c * 0.65) / (c * 0.22)) ** 2))
    return np.clip(edge * 0.8 + shine, 0, 1)


class Scene:
    """Everything the light needs to know about one normalized frame picture."""

    def __init__(self, still, hole_r, box, spec, seed=1):
        self.size = still.shape[0]
        S = self.size
        self.c = (S - 1) / 2
        self.hole = hole_r
        self.box = box  # l, t, r, b in px: nothing is drawn past it
        self.spec = spec
        self.tier = spec['tier']
        self.rng = np.random.default_rng(seed)
        yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
        self.dx, self.dy = xx - self.c, yy - self.c
        self.r = np.hypot(self.dx, self.dy)
        self.th = np.arctan2(self.dy, self.dx)
        a = still[..., 3]
        self.alpha = a
        rgb = still[..., :3] / np.maximum(a[..., None], 1e-6)
        lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
        # Where the light may fall: the solid ornament, its brighter relief most of all.
        self.metal = smooth(0.55, 0.9, a) * (0.25 + 0.75 * smooth(0.25, 0.85, lum))
        # The pattern: fine relief (engraving, feathers, scales, filigree) catches the passing light most.
        detail = np.abs(lum - ndimage.gaussian_filter(lum, 2.0)) * smooth(0.5, 0.9, a)
        self.detail = np.clip(detail / max(1e-3, np.percentile(detail[a > 0.5], 95) if (a > 0.5).any() else 1), 0, 1)
        self.inside = self.r < hole_r * 0.985
        inbox = (xx >= box[0]) & (xx < box[2]) & (yy >= box[1]) & (yy < box[3])
        # The air the particles may use: past the hole's edge, inside the box, a little in from its sides.
        m = 3
        # (soft at the hole's edge: a particle drifting towards the photo fades out before it).
        self.air = smooth(hole_r * 1.02, hole_r * 1.16, self.r) * ((xx >= box[0] + m) & (xx < box[2] - m) & (yy >= box[1] + m) & (yy < box[3] - m))
        self.keep = (~self.inside) & inbox
        self.pal = [hexrgb(c) for c in spec['palette']] if spec.get('palette') else palette(still)
        self.main = self.pal[0]
        self.hi = np.clip(0.55 * self.main + 0.45, 0, 1)
        self.gems = gems(still, self.r < hole_r * 1.02, maxn=4 + 2 * self.tier)
        # Halo: the ornament blurred, in its own colour.
        sig = S * 0.022
        self.halo = ndimage.gaussian_filter(a, sig) * self.keep
        # In the ornament's own colours where it is (a gold wing glows gold, a teal serpent teal), not one colour.
        local = np.dstack([ndimage.gaussian_filter(still[..., k], sig * 1.5) for k in range(3)]) / np.maximum(ndimage.gaussian_filter(a, sig * 1.5), 1e-4)[..., None]
        lum = local @ np.array([0.299, 0.587, 0.114], np.float32)
        self.halo_col = np.clip(local / np.maximum(lum, 0.25)[..., None] * 0.75, 0, 1)
        # The glitter's places: solid, bright, spread round the ring.
        cand = np.argwhere((self.metal > 0.6) & (self.r > hole_r * 1.04))
        n = 4 + 3 * self.tier
        self.sparks = []
        if len(cand):
            pick = cand[self.rng.choice(len(cand), min(len(cand), n * 6), replace=False)]
            for y, x in pick:
                if all((x - p[0]) ** 2 + (y - p[1]) ** 2 > (S * 0.09) ** 2 for p in self.sparks):
                    self.sparks.append((float(x), float(y), float(self.rng.random()), float(0.6 + 0.4 * self.rng.random())))
                if len(self.sparks) >= n:
                    break
        self.sprites = {k: star(k) for k in (7, 9, 11, 13, 15, 19, 23, 27, 31, 37, 45)}
        self._dots = {}
        # Particles in the air only when the spec asks (`air`): by default every light is on the frame itself.
        self.motif = Motif(self, spec['motif'] if spec.get('air') else 'none', seed)

    def glowdot(self, px):
        k = max(5, int(px) | 1)
        if k not in self._dots:
            yy, xx = np.mgrid[0:k, 0:k].astype(np.float32)
            c = (k - 1) / 2
            self._dots[k] = np.exp(-((np.hypot(xx - c, yy - c) / (c * 0.55)) ** 2))
        return self._dots[k]

    def sprite(self, px):
        k = min(self.sprites, key=lambda s: abs(s - px))
        return self.sprites[k]

    def frame(self, base, t):
        """`base` (premultiplied RGBA, normalized) with the light at time t in [0, 1)."""
        S = self.size
        tier, sp = self.tier, self.spec['speed']
        out = base.copy()
        # Halo under the picture.
        breath = 0.5 + 0.5 * math.sin(TAU * t)
        ha = self.halo * (0.08 + 0.035 * tier) * (0.7 + 0.3 * breath) * (1 if self.spec.get('air') else 0)
        ha = ha * (1 - out[..., 3])
        out[..., :3] += ha[..., None] * self.halo_col
        out[..., 3] += ha
        light = np.zeros((S, S, 3), np.float32)
        # Sweep: one turn a loop (two for the highest tiers' second, fainter light going the other way).
        h = self.hole
        sweeps = [(1, 1.0)] + ([(-1, 0.45)] if tier >= 4 else [])
        for direction, gain in sweeps:
            ang = direction * TAU * t * sp - 2.2
            d = np.angle(np.exp(1j * (self.th - ang)))
            # A bright head with a tail behind it (the light came from there).
            tail = np.where(d < 0, np.exp(d / 0.9), 0) * 0.45
            head = np.exp(-(d / 0.24) ** 2) + tail
            radial = np.exp(-(((self.r - h * 1.2) / (h * 0.5)) ** 2))
            body = head * radial * (self.metal * 0.7 + self.detail * 0.6) * (0.95 + 0.15 * tier) * gain
            # The thin arc on the ring's inner line, crisp, where the light is.
            arc_w = max(1.3, h * 0.022)
            arc = np.exp(-(((self.r - (h + arc_w * 1.2)) / arc_w) ** 2)) * (np.exp(-(d / 0.38) ** 2) + 0.6 * tail) * smooth(0.2, 0.6, self.alpha)
            light += body[..., None] * (0.55 * self.hi + 0.45) + (arc * 2.2 * gain)[..., None] * (0.25 * self.hi + 0.75)
        # Gem flares: each flashes once a loop, in turn.
        n = max(1, len(self.gems))
        for i, (x, y, rad, col) in enumerate(self.gems):
            ph = (t * sp + i / n + 0.13 * i) % 1
            pulse = max(0.0, math.sin(TAU * ph)) ** 6
            if pulse < 0.02:
                continue
            size = max(11, min(45, rad * (3.2 + 0.4 * tier) + 10))
            c = np.clip(0.5 * col / max(col.max(), 1e-3) + 0.6, 0, 1)
            stamp(light, self.glowdot(rad * 2.4), x, y, 0.9 * pulse, np.clip(col / max(col.max(), 1e-3), 0, 1))
            stamp(light, self.sprite(size * (0.75 + 0.25 * pulse)), x, y, 1.6 * pulse, c)
        # Glitter.
        for x, y, ph0, g in self.sparks:
            ph = (t * sp * 2 + ph0) % 1
            pulse = max(0.0, math.sin(TAU * ph)) ** 8
            if pulse < 0.02:
                continue
            stamp(light, self.sprite(11 + 2 * tier), x, y, 1.3 * pulse * g, np.array([1, 1, 0.95], np.float32))
        # The motif's particles are drawn in the air: their own alpha.
        p_rgb, p_a = self.motif.frame(t)
        # Only on the frame: where this frame's picture is drawn (its own moving parts too), never past its edge.
        light *= (self.keep * smooth(0.35, 0.85, out[..., 3]))[..., None]
        p_rgb *= self.air[..., None]
        p_a *= self.air
        # Light: screen over the picture; where the picture is clear (a spark's rays past an edge) it brings its own
        # alpha.
        L = np.clip(light, 0, 4)
        rgb = out[..., :3] + (out[..., 3:4] - np.clip(out[..., :3], 0, 1)).clip(0) * (1 - np.exp(-L))
        a = out[..., 3]
        # Particles under the picture's solid parts, over the air.
        cover = 1 - out[..., 3]
        rgb = rgb + p_rgb * cover[..., None]
        a = a + p_a * cover
        out[..., :3] = rgb
        out[..., 3] = np.clip(a, 0, 1)
        out[..., :3] = np.minimum(out[..., :3], out[..., 3:4])
        return out


class Motif:
    """The theme's particles: each has a place, a path and a life inside the loop; all loop exactly."""

    def __init__(self, sc, kind, seed):
        self.sc = sc
        self.kind = kind
        rng = np.random.default_rng(seed + 11)
        S, h = sc.size, sc.hole
        n = {'none': 0}.get(kind, 5 + 3 * sc.tier)
        l, t, r, b = sc.box
        self.parts = []
        tries = 0
        while len(self.parts) < n and tries < 4000:
            tries += 1
            x, y = rng.uniform(l, r), rng.uniform(t, b)
            rr = math.hypot(x - sc.c, y - sc.c)
            if rr < h * 1.25:
                continue
            self.parts.append(dict(x=x, y=y, ph=rng.random(), s=rng.uniform(0.7, 1.25), spin=rng.uniform(-1, 1), k=int(rng.integers(0, 4))))
        self.pal = sc.pal
        u = max(6, int(S * 0.028))
        self.u = u
        self.cache = {}

    def sprite(self, key, make):
        if key not in self.cache:
            self.cache[key] = make()
        return self.cache[key]

    def frame(self, t):
        sc = self.sc
        S = sc.size
        rgb = np.zeros((S, S, 3), np.float32)
        a = np.zeros((S, S), np.float32)
        if not self.parts:
            return rgb, a
        u, h = self.u, sc.hole
        for i, p in enumerate(self.parts):
            ph = (t + p['ph']) % 1
            life = math.sin(math.pi * ph) ** 1.5
            k = self.kind
            x, y = p['x'], p['y']
            if k == 'embers':
                y -= ph * h * 0.7
                x += math.sin(TAU * (ph * 1.5 + p['ph'])) * u * 0.5
                col = np.array([1, 0.55 + 0.35 * (p['k'] % 2), 0.15], np.float32)
                spr = self.sprite(('e', p['k']), lambda: star(max(7, int(u * 0.9)), rays=4, sharp=2) * 0.9)
                g = life
            elif k == 'bubbles':
                y -= ph * h * 0.6
                x += math.sin(TAU * (ph + p['ph'])) * u * 0.4
                col = np.clip(0.4 * self.pal[min(1, len(self.pal) - 1)] + 0.6, 0, 1)
                sz = max(7, int(u * p['s'] * 1.1))
                spr = self.sprite(('b', sz), lambda: ring_sprite(sz))
                g = life * 0.85
            elif k in ('petals', 'leaves'):
                y += ph * h * 0.45
                x += math.sin(TAU * (ph + p['ph'])) * u * 0.8
                ang = round((p['spin'] * TAU * ph) / 0.4) * 0.4
                sz = max(7, int(u * p['s'] * 1.2))
                if k == 'petals':
                    col = np.clip(self.pal[0] * 0.5 + np.array([1, 0.62, 0.78]) * 0.5, 0, 1).astype(np.float32)
                    spr = self.sprite(('p', sz, ang), lambda: ellipse(sz, 0.95, 0.5, ang) * (0.85 + 0.15 * ellipse(sz, 0.5, 0.25, ang)))
                else:
                    col = np.array([0.45, 0.85, 0.35], np.float32) * 0.6 + self.pal[0] * 0.4
                    spr = self.sprite(('l', sz, ang), lambda: ellipse(sz, 0.95, 0.38, ang))
                g = life
            elif k == 'hearts':
                y -= ph * h * 0.55
                x += math.sin(TAU * (ph + p['ph'])) * u * 0.3
                sz = max(8, int(u * p['s'] * 1.15))
                col = np.array([1, 0.3 + 0.2 * (p['k'] % 2), 0.5], np.float32)
                spr = self.sprite(('h', sz), lambda: heart(sz))
                g = life
            elif k == 'snow':
                y += ph * h * 0.55
                x += math.sin(TAU * (ph + p['ph'])) * u * 0.5
                col = np.array([0.92, 0.97, 1], np.float32)
                spr = self.sprite(('s', p['k']), lambda: star(max(7, int(u * 0.8)), rays=6, sharp=3))
                g = life
            elif k == 'stars':
                col = np.clip(self.pal[0] * 0.4 + 0.6, 0, 1)
                g = max(0.0, math.sin(TAU * ph)) ** 4
                spr = self.sprite(('t', p['k']), lambda: star(max(9, int(u * 1.3))))
            else:  # dust: gold motes drifting slowly round the ring
                ang = TAU * t / 1 * (1 if i % 2 else -1) * 0.25
                cx, cy = sc.c, sc.c
                dx, dy = x - cx, y - cy
                ca, sa = math.cos(ang), math.sin(ang)
                x, y = cx + dx * ca - dy * sa, cy + dx * sa + dy * ca
                col = np.clip(self.pal[0] * 0.35 + np.array([1, 0.9, 0.6]) * 0.65, 0, 1).astype(np.float32)
                g = max(0.0, math.sin(TAU * ph)) ** 2
                spr = self.sprite(('d', p['k']), lambda: star(max(7, int(u * 0.7)), rays=4, sharp=2))
            if g < 0.02:
                continue
            s = spr.shape[0]
            x0, y0 = int(round(x - s / 2)), int(round(y - s / 2))
            xa, ya, xb, yb = max(0, x0), max(0, y0), min(S, x0 + s), min(S, y0 + s)
            if xa >= xb or ya >= yb:
                continue
            m = spr[ya - y0:yb - y0, xa - x0:xb - x0] * g
            # Premultiplied over: the particle covers what it's drawn on.
            rgb[ya:yb, xa:xb] = rgb[ya:yb, xa:xb] * (1 - m[..., None]) + m[..., None] * col
            a[ya:yb, xa:xb] = a[ya:yb, xa:xb] * (1 - m) + m
        return rgb, a
