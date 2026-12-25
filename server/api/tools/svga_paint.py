"""The vector half of an SVGA for svga-to-fx.py: SVG path data, rectangles and ellipses, filled or stroked, as soft
edged coverage masks. Only numpy: the server's image has no drawing library. Fills follow the non-zero rule, as the
players' canvases do.
"""
import math
import re
from collections import OrderedDict

import numpy as np

# Rows sampled per pixel; along a row the coverage is exact.
ROWS = 8
# Edge crossings one mask may take (a path no designer draws needs more).
MAX_CROSSINGS = 20_000_000
MAX_DASHES = 5_000

_NUMBER = re.compile(r'[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)')
_FLAG = re.compile(r'[\s,]*([01])')
_COMMAND = re.compile(r'[\s,]*([A-Za-z])')
_GAP = re.compile(r'[\s,]*')
_ARGS = {'M': 'nn', 'L': 'nn', 'H': 'n', 'V': 'n', 'C': 'nnnnnn', 'S': 'nnnn', 'Q': 'nnnn', 'T': 'nn', 'A': 'nnnffnn', 'Z': ''}


def _steps(points, scale):
    """Straight pieces a curve is cut into, from its length on the screen."""
    length = sum(math.dist(a, b) for a, b in zip(points, points[1:])) * scale
    return min(64, max(4, math.ceil(math.sqrt(length)))) if math.isfinite(length) else 4


def _bezier(points, scale):
    t = np.linspace(0, 1, _steps(points, scale) + 1)[1:, None]
    p = [np.array(x, float) for x in points]
    if len(p) == 3:
        return (1 - t) ** 2 * p[0] + 2 * (1 - t) * t * p[1] + t ** 2 * p[2]
    return (1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t ** 2 * p[2] + t ** 3 * p[3]


def _arc(start, rx, ry, turn, large, sweep, end, scale):
    """An SVG arc's points after `start` (the specification's end-point to centre conversion)."""
    rx, ry = abs(rx), abs(ry)
    if not rx or not ry or start == end:
        return np.array([end], float)
    phi = math.radians(turn)
    c, s = math.cos(phi), math.sin(phi)
    dx, dy = (start[0] - end[0]) / 2, (start[1] - end[1]) / 2
    x, y = c * dx + s * dy, c * dy - s * dx
    grow = math.sqrt(max(1.0, (x / rx) ** 2 + (y / ry) ** 2))
    rx, ry = rx * grow, ry * grow
    under = (rx * y) ** 2 + (ry * x) ** 2
    k = math.sqrt(max(0.0, (rx * ry) ** 2 / under - 1)) * (-1 if large == sweep else 1)
    cx, cy = k * rx * y / ry, -k * ry * x / rx
    a = math.atan2((y - cy) / ry, (x - cx) / rx)
    b = math.atan2((-y - cy) / ry, (-x - cx) / rx)
    if sweep and b < a:
        b += 2 * math.pi
    if not sweep and b > a:
        b -= 2 * math.pi
    around = abs(b - a) * max(rx, ry) * scale
    t = np.linspace(a, b, min(256, max(4, math.ceil(abs(b - a) * math.sqrt(max(around, 1))))) + 1)[1:]
    px, py = cx + rx * np.cos(t), cy + ry * np.sin(t)
    out = np.stack([c * px - s * py + (start[0] + end[0]) / 2, s * px + c * py + (start[1] + end[1]) / 2], axis=1)
    out[-1] = end
    return out


def path_lines(d, scale=1.0):
    """The path `d` as ([(points, closed)], whole); `whole` is False when a part couldn't be read (what is before it stays)."""
    lines = []
    points = []
    here = first = (0.0, 0.0)
    cubic = quad = None
    last = ''
    i = 0

    def finish(closed):
        if len(points) > 1:
            lines.append((np.array(points, float), closed))
        points.clear()

    def done(whole):
        finish(False)
        return lines, whole

    while _GAP.match(d, i).end() < len(d):
        m = _COMMAND.match(d, i)
        if m:
            cmd = m.group(1)
            i = m.end()
        elif last and last not in 'Zz':
            cmd = {'M': 'L', 'm': 'l'}.get(last, last)
        else:
            return done(False)
        up = cmd.upper()
        if up not in _ARGS:
            return done(False)
        v = []
        for kind in _ARGS[up]:
            m = (_NUMBER if kind == 'n' else _FLAG).match(d, i)
            if not m:
                return done(False)
            v.append(float(m.group(1)))
            i = m.end()
        if not all(map(math.isfinite, v)):
            return done(False)
        ox, oy = here if cmd != up else (0.0, 0.0)
        if up == 'M':
            finish(False)
            here = first = (ox + v[0], oy + v[1])
            points.append(here)
        elif up == 'Z':
            finish(True)
            here = first
        else:
            if not points:
                points.append(here)
            if up == 'H':
                end = (ox + v[0], here[1])
            elif up == 'V':
                end = (here[0], oy + v[0])
            else:
                end = (ox + v[-2], oy + v[-1])
            new_cubic = new_quad = None
            if up in 'CS':
                b = (ox + v[-4], oy + v[-3])
                a = (ox + v[0], oy + v[1]) if up == 'C' else (2 * here[0] - cubic[0], 2 * here[1] - cubic[1]) if cubic else here
                points.extend(map(tuple, _bezier([here, a, b, end], scale)))
                new_cubic = b
            elif up in 'QT':
                a = (ox + v[0], oy + v[1]) if up == 'Q' else (2 * here[0] - quad[0], 2 * here[1] - quad[1]) if quad else here
                points.extend(map(tuple, _bezier([here, a, end], scale)))
                new_quad = a
            elif up == 'A':
                points.extend(map(tuple, _arc(here, v[0], v[1], v[2], v[3] == 1, v[4] == 1, end, scale)))
            else:
                points.append(end)
            here = end
            cubic, quad, last = new_cubic, new_quad, cmd
            continue
        cubic = quad = None
        last = cmd
    return done(True)


def _ellipse(cx, cy, rx, ry, scale):
    n = min(256, max(16, math.ceil(4 * math.sqrt(max(rx, ry) * scale))))
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    return np.stack([cx + rx * np.cos(t), cy + ry * np.sin(t)], axis=1)


def _rect(x, y, w, h, r, scale):
    r = min(r, w / 2, h / 2)
    if r <= 0:
        return np.array([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], float)
    q = np.linspace(0, math.pi / 2, min(64, max(4, math.ceil(math.sqrt(r * scale) * 2))) + 1)
    corners = [(x + w - r, y + h - r, 0), (x + r, y + h - r, 1), (x + r, y + r, 2), (x + w - r, y + r, 3)]
    return np.concatenate([np.stack([cx + r * np.cos(q + k * math.pi / 2), cy + r * np.sin(q + k * math.pi / 2)], axis=1) for cx, cy, k in corners])


def shape_lines(shape, scale=1.0):
    """A shape's outline: ([(points, closed)], whole)."""
    if shape['type'] == 'rect':
        x, y, w, h, r = shape['args']
        return ([(_rect(x, y, w, h, r, scale), True)] if w > 0 and h > 0 else []), True
    if shape['type'] == 'ellipse':
        x, y, rx, ry = shape['args']
        return ([(_ellipse(x, y, abs(rx), abs(ry), scale), True)] if rx and ry else []), True
    return path_lines(shape['d'], scale)


def _dashed(lines, dash, gap, offset):
    """The lines cut into dashes; whole ones when the pattern draws no gaps."""
    period = dash + gap
    if gap <= 0 or dash < 0:
        return lines
    if dash == 0:
        return []
    out = []
    for pts, closed in lines:
        if closed:
            pts = np.concatenate([pts, pts[:1]])
        at = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
        if at[-1] / period > MAX_DASHES:
            out.append((pts, False))
            continue
        a = -(offset % period)
        while a < at[-1]:
            lo, hi = max(a, 0.0), min(a + dash, at[-1])
            if hi > lo:
                inner = pts[(at > lo) & (at < hi)]
                ends = [[np.interp(t, at, pts[:, 0]), np.interp(t, at, pts[:, 1])] for t in (lo, hi)]
                out.append((np.concatenate([ends[:1], inner, ends[1:]]), False))
            a += period
    return out


def _stroked(lines, width, cap, join, miter, scale):
    """The area a line of `width` covers, as convex pieces all turning the same way (their union, by the non-zero rule)."""
    r = width / 2
    pieces = []

    def add(*pts):
        p = np.array(pts, float)
        q = np.roll(p, -1, axis=0)
        area = float((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum())
        if area:
            pieces.append(p if area > 0 else p[::-1])

    for pts, closed in lines:
        keep = np.concatenate([[True], np.hypot(*np.diff(pts, axis=0).T) > 1e-6])
        pts = pts[keep]
        if closed and len(pts) > 1 and math.dist(pts[0], pts[-1]) < 1e-6:
            pts = pts[:-1]
        if len(pts) < 2:
            continue
        ends = np.roll(pts, -1, axis=0) if closed else pts[1:]
        starts = pts if closed else pts[:-1]
        way = (ends - starts) / np.hypot(*(ends - starts).T)[:, None]
        side = np.stack([-way[:, 1], way[:, 0]], axis=1) * r
        if cap == 2 and not closed:
            starts, ends = starts.copy(), ends.copy()
            starts[0] -= way[0] * r
            ends[-1] += way[-1] * r
        for a, b, n in zip(starts, ends, side):
            add(a + n, b + n, b - n, a - n)
        if cap == 1 and not closed:
            pieces += [_ellipse(*pts[0], r, r, scale), _ellipse(*pts[-1], r, r, scale)]
        for k in range(0 if closed else 1, len(way)):
            v, a, b = pts[k], way[k - 1], way[k]
            cross = a[0] * b[1] - a[1] * b[0]
            dot = float(a @ b)
            if abs(cross) < 1e-9 and dot > 0:
                continue
            if join == 1:
                pieces.append(_ellipse(*v, r, r, scale))
                continue
            # The outer side of the turn.
            s = -1 if cross > 0 else 1
            p, q = v + side[k - 1] * s, v + side[k] * s
            # 1 / sin(half the angle between the lines), the ratio a miter limit is compared with.
            half = math.sqrt(max(0.0, (1 + dot) / 2))
            if join == 0 and half > 1e-6 and 1 / half <= (miter or 10):
                tip = p + q - 2 * v
                add(v, p, v + tip / np.hypot(*tip) * r / half, q)
            else:
                add(v, p, q)
    return pieces


def mask(polygons, w, h):
    """The polygons' coverage on a w × h canvas: (left, top, uint8 array), or None when nothing is on it."""
    polygons = [p for p in polygons if len(p) > 2]
    if not polygons:
        return None
    a = np.concatenate(polygons)
    b = np.concatenate([np.roll(p, -1, axis=0) for p in polygons])
    if not np.isfinite(a).all():
        return None
    top, bottom = max(0, math.floor(a[:, 1].min())), min(h, math.ceil(a[:, 1].max()))
    left, right = max(0, math.floor(a[:, 0].min())), min(w, math.ceil(a[:, 0].max()))
    if top >= bottom or left >= right:
        return None
    ya, yb = (a[:, 1] - top) * ROWS, (b[:, 1] - top) * ROWS
    rows = (bottom - top) * ROWS
    # The sampled rows (their middles) each edge crosses.
    lo = np.clip(np.ceil(np.minimum(ya, yb) - 0.5), 0, rows).astype(np.int64)
    hi = np.clip(np.ceil(np.maximum(ya, yb) - 0.5), 0, rows).astype(np.int64)
    count = hi - lo
    total = int(count.sum())
    if not total:
        return None
    if total > MAX_CROSSINGS:
        raise ValueError('path too detailed')
    e = np.repeat(np.arange(len(a)), count)
    row = np.arange(total) - np.repeat(np.cumsum(count) - count, count) + lo[e]
    x = a[e, 0] + (row + 0.5 - ya[e]) * (b[e, 0] - a[e, 0]) / (yb[e] - ya[e])
    x = np.clip(x - left, 0, right - left)
    order = np.lexsort((x, row))
    row, x = row[order], x[order]
    inside = np.cumsum(np.where(yb > ya, 1, -1)[e][order]) != 0
    # Each stretch between two crossings that is inside, as the change of coverage from pixel to pixel.
    width = right - left
    change = np.zeros((bottom - top) * (width + 2))
    for sign, k in ((-1, np.nonzero(inside)[0]), (1, np.nonzero(inside)[0] + 1)):
        cell = np.floor(x[k])
        part = x[k] - cell
        at = row[k] // ROWS * (width + 2) + cell.astype(np.int64)
        change += np.bincount(at, sign * (part - 1), len(change)) + np.bincount(at + 1, -sign * part, len(change))
        change += np.bincount(row[k] // ROWS * (width + 2), np.full(len(k), float(sign)), len(change))
    cover = np.cumsum(change.reshape(bottom - top, width + 2), axis=1)[:, :width] / ROWS
    return left, top, (np.clip(cover, 0, 1) * 255 + 0.5).astype(np.uint8)


def _moved(polygons, t):
    m = np.array([[t[0], t[1]], [t[2], t[3]]], float)
    return [p @ m + (t[4], t[5]) for p in polygons]


class Painter:
    """Masks of clip paths and shapes on one canvas; the recent ones are kept (most frames repeat them)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.kept = OrderedDict()
        self.unread = set()

    def _mask(self, key, shape, t, make):
        k = (*key, *t)
        if k not in self.kept:
            scale = max(math.hypot(t[0], t[1]), math.hypot(t[2], t[3]))
            lines, whole = shape_lines(shape, scale)
            out = None
            try:
                out = mask(_moved(make(lines, scale), t), self.w, self.h)
            except ValueError:
                whole = False
            if not whole:
                self.unread.add(shape['d'])
            self.kept[k] = out
            if len(self.kept) > 64:
                self.kept.popitem(last=False)
        self.kept.move_to_end(k)
        return self.kept[k]

    def clip(self, d, t):
        """Where the clip path `d` lets the picture through: a full canvas of 0..255."""
        out = np.zeros((self.h, self.w), np.uint8)
        got = self._mask(('clip', d), {'type': 'path', 'd': d}, t, lambda lines, _: [p for p, _ in lines])
        if got:
            x, y, m = got
            out[y:y + m.shape[0], x:x + m.shape[1]] = m
        return out

    def shape(self, s, t):
        """[(colour, (left, top, mask))]: the shape's fill, then its stroke. `t`: the matrix it is drawn with."""
        out = []
        if s['fill']:
            out.append((s['fill'], self._mask(('fill', s['key']), s, t, lambda lines, _: [p for p, _ in lines])))
        if s['stroke'] and s['width'] > 0:
            def line(lines, scale):
                return _stroked(_dashed(lines, *s['dash']) if any(s['dash']) else lines, s['width'], s['cap'], s['join'], s['miter'], scale)
            out.append((s['stroke'], self._mask(('stroke', s['key']), s, t, line)))
        return [(c, m) for c, m in out if m]
