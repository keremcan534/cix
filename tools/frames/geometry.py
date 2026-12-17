"""Where a frame picture's hole is, how big, and how far its ornament reaches.

A frame is a square picture with a clear round hole for the photo. The phones put the photo in the hole: its radius is
`hole` (a share of the picture's side) and its centre `at`. Measured by eye or by an older tool those numbers drift
(a hole a few pixels too big shows a gap round the photo, one too small lets the ring cover the face). Here the hole is
the biggest clear circle round the middle, over every frame of a moving picture at once, so nothing that moves ever
crosses it.
"""
import numpy as np
from scipy import ndimage

# A pixel counts as drawn from this alpha on (0..1): soft glows count, a stray almost-clear pixel doesn't.
DRAWN = 0.10


def alpha_union(frames):
    """The most each pixel is drawn over all frames (0..1)."""
    a = None
    for f in frames:
        x = np.asarray(f.getchannel('A'), dtype=np.float32) / 255
        a = x if a is None else np.maximum(a, x)
    return a


def alpha_lasting(still, frames=(), keep=0.2):
    """What stays drawn: the still picture, or of a moving one what is drawn in all but `keep` of its frames (a low
    percentile). A spark, a bolt or a beast's head that crosses the hole for part of the loop isn't the ring: it
    doesn't make the hole smaller, and it is cleared from the face."""
    if not frames:
        return np.asarray(still.getchannel('A'), dtype=np.float32) / 255
    st = np.stack([np.asarray(f.getchannel('A'), dtype=np.float32) / 255 for f in frames])
    return np.percentile(st, 100 * keep, axis=0).astype(np.float32)


def find_hole(alpha, hint=None):
    """The biggest clear circle round the picture's middle: (cx, cy, r) in px.

    `hint`: where the hole's centre was said to be, as shares of the sides (x, y), when it isn't the middle. The clear
    region holding that point is the hole; its centre is the point farthest from anything drawn (the inscribed circle).
    """
    h, w = alpha.shape
    clear = alpha < DRAWN
    hx, hy = (hint or (0.5, 0.5))
    seed = (int(round(hy * (h - 1))), int(round(hx * (w - 1))))
    lab, _ = ndimage.label(clear)
    k = lab[seed]
    if k == 0:
        # The hint sits on something drawn (a stray spark): take the clear region nearest to it.
        d, (iy, ix) = ndimage.distance_transform_edt(~clear, return_indices=True)
        k = lab[iy[seed], ix[seed]]
    region = lab == k
    # A hole that leaks out of the picture (a ring open at the bottom, a ribbon gap) isn't bounded: keep to the circle
    # round the hint no wider than the picture's middle half, so the inscribed circle stays the ring's own.
    yy, xx = np.mgrid[0:h, 0:w]
    region &= (xx - seed[1]) ** 2 + (yy - seed[0]) ** 2 <= (0.42 * min(w, h)) ** 2
    dist = ndimage.distance_transform_edt(region)
    # The inscribed circle: the farthest point from anything drawn, among those near the hint (a wide clear region
    # round an open ornament could have its farthest point off to one side).
    near = (xx - seed[1]) ** 2 + (yy - seed[0]) ** 2 <= (0.12 * min(w, h)) ** 2
    score = np.where(near, dist, 0)
    cy, cx = np.unravel_index(np.argmax(score), score.shape)
    return float(cx), float(cy), float(dist[cy, cx])


def reach(alpha, cx, cy, thresh=DRAWN):
    """How far the drawn part goes from (cx, cy), in px: left, right, up, down."""
    ys, xs = np.nonzero(alpha >= thresh)
    if not len(xs):
        return 0.0, 0.0, 0.0, 0.0
    return cx - xs.min(), xs.max() + 1 - cx, cy - ys.min(), ys.max() + 1 - cy


def band_width(alpha, cx, cy, r, solid=0.6):
    """The ring's own width past the hole (px): the median, over the angles, of how far the drawn part stays solid
    going out from the hole. The light that runs round the ring keeps to it."""
    h, w = alpha.shape
    out = []
    for t in np.linspace(0, 2 * np.pi, 180, endpoint=False):
        c, s = np.cos(t), np.sin(t)
        seen, end = False, r
        for d in np.arange(r, 1.6 * r, 0.75):
            x, y = int(cx + c * d), int(cy + s * d)
            on = 0 <= x < w and 0 <= y < h and alpha[y, x] >= solid
            if on:
                seen, end = True, d
            elif seen:
                break
        out.append(end - r)
    return float(np.median(out)) if out else 0.12 * r


def ring_circle(alpha, hint=None, guess=None, solid=0.5):
    """The ring's own inner line as a circle: (cx, cy, r) in px.

    Going out from the hint (or the middle) at 360 angles, the first solidly drawn pixel is the ring's inner edge, or
    an ornament that reaches into the hole (a lion's head, a crown's tip, a hanging gem). A circle is fitted to those
    points, the inward ones dropped as ornaments and refitted, so the hole is the ring's line, the same for every frame
    whatever hangs over it. `guess`: the hole's radius as a share of the side, if known (where to start looking).
    """
    h, w = alpha.shape
    S = min(w, h)
    cx, cy = (hint or (0.5, 0.5))
    cx, cy = cx * (w - 1), cy * (h - 1)
    r0 = (guess or 0.25) * S
    ang = np.linspace(0, 2 * np.pi, 360, endpoint=False)
    def edges(cx, cy):
        pts = []
        for t in ang:
            c, s = np.cos(t), np.sin(t)
            for d in np.arange(0.35 * r0, 1.8 * r0, 0.5):
                x, y = int(round(cx + c * d)), int(round(cy + s * d))
                if not (0 <= x < w and 0 <= y < h):
                    break
                if alpha[y, x] >= solid:
                    x2, y2 = int(round(cx + c * (d + 1.5))), int(round(cy + s * (d + 1.5)))
                    if 0 <= x2 < w and 0 <= y2 < h and alpha[y2, x2] >= solid:
                        pts.append((cx + c * d, cy + s * d))
                        break
        return np.array(pts, dtype=np.float64)
    def fit(p):
        # Kasa's algebraic circle fit.
        x, y = p[:, 0], p[:, 1]
        A = np.c_[2 * x, 2 * y, np.ones(len(x))]
        b = x * x + y * y
        (a0, b0, c0), *_ = np.linalg.lstsq(A, b, rcond=None)
        return a0, b0, float(np.sqrt(c0 + a0 * a0 + b0 * b0))
    pts = edges(cx, cy)
    if len(pts) < 40:
        return cx, cy, r0
    keep = pts
    fx, fy, fr = fit(keep)
    for _ in range(6):
        d = np.hypot(pts[:, 0] - fx, pts[:, 1] - fy)
        # Inward points are ornaments over the hole; far outward ones a gap in the ring.
        ok = (d > fr * 0.94) & (d < fr * 1.06)
        if ok.sum() < 40:
            break
        keep = pts[ok]
        fx, fy, fr = fit(keep)
        # Look again from the new centre: an off-centre start sees the ring at a slant.
        pts = edges(fx, fy)
        if len(pts) < 40:
            break
    return float(fx), float(fy), float(fr)


def intrusion(alpha, cx, cy, r, solid=0.5):
    """How much of the hole's disc is solidly drawn over (an ornament hanging over the photo's edge): a share 0..1."""
    h, w = alpha.shape
    yy, xx = np.mgrid[0:h, 0:w]
    disc = (xx - cx) ** 2 + (yy - cy) ** 2 < (0.97 * r) ** 2
    return float((alpha[disc] >= solid).mean()) if disc.any() else 0.0
