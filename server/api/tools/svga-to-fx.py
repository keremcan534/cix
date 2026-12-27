#!/usr/bin/env python3
"""An SVGA animation → a gift / entry video in the app's format (app/scripts/alpha-stack.sh: colour on top, alpha below).

    python3 server/api/tools/svga-to-fx.py in.svga out.mp4 [--size 540x960] [--fill 0.6] [--center 0.5] [--audio file]
                                           [--despill green] [--fade-in 0.2] [--fade-out 0.4] [--crf 23]

The API runs it for an SVGA an admin uploads in Yönetim › Hediyeler (custom-gifts.mjs), so it keeps its memory small:
the frames are drawn twice (once to find the visible part, once to encode), never all held at once, and only the
pictures in recent use stay decoded. app/scripts/svga-to-fx.py runs this one.

SVGA 2.x (a zlib-compressed protobuf: images and per-frame sprite placements) and 1.x (a zip with movie.spec or
movie.binary) are drawn frame by frame: each sprite's image at its layout size, moved by its affine transform, with
its alpha, inside its clip path; then its vector shapes (svga_paint.py); sprites under a matte only where the matte
is. What can't be drawn (a picture or matte that isn't in the file, a path that can't be read) is left out and
counted: the last line printed is {"undrawn": {"image": n, "matte": n, "path": n}}. `--info` only prints the header
as JSON. Tools that turn a video into SVGA, as the Kling clips are, give one
full picture per frame. The animation is then placed on the portrait frame of the other clips (540×960): its
visible part (all frames together) scaled to `--fill` of the frame's width (and at most of its height), centred at
`--center` of the height. It fades in and out so it never pops, and the colour under the transparent parts is
filled from the picture nearby, so the video's halved colour resolution brings no foreign colour into the edges.
`--despill green`: a picture keyed from a green screen keeps a green hem; green above red and blue is taken down.
Sound: the SVGA's own when it has one, else `--audio` (any file with sound: an earlier clip's, an MP3), cut to the
animation's length with a short fade out. Needs ffmpeg, numpy and Pillow. Spec: docs/SEFFAF_VIDEO_POC.md.
"""
import argparse
import functools
import importlib.util
import io
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import zipfile
import zlib
from collections import OrderedDict

import numpy as np
from PIL import Image, ImageFilter

_spec = importlib.util.spec_from_file_location('svga_paint', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'svga_paint.py'))
paint = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(paint)

# An SVGA 1.x's files opened, all together (custom-gifts.mjs svgaInfo has the same bound for 2.x).
MAX_OPENED = 512 * 1024 * 1024
IDENTITY = {'a': 1.0, 'b': 0.0, 'c': 0.0, 'd': 1.0, 'tx': 0.0, 'ty': 0.0}

# ── SVGA 2.x: a protobuf MovieEntity, read without a protobuf library ──

def _varint(b, i):
    shift = n = 0
    while True:
        c = b[i]
        i += 1
        n |= (c & 0x7F) << shift
        if not c & 0x80:
            return n, i
        shift += 7


def _fields(b):
    i = 0
    while i < len(b):
        key, i = _varint(b, i)
        f, wt = key >> 3, key & 7
        if wt == 0:
            v, i = _varint(b, i)
        elif wt == 1:
            v, i = b[i:i + 8], i + 8
        elif wt == 2:
            ln, i = _varint(b, i)
            v, i = b[i:i + ln], i + ln
        elif wt == 5:
            v, i = b[i:i + 4], i + 4
        else:
            raise ValueError(f'protobuf wire type {wt}')
        yield f, v


def _f32(v):
    return struct.unpack('<f', v)[0]


def _floats(b, names, start):
    o = dict(start)
    for f, v in _fields(b):
        if 0 < f <= len(names):
            o[names[f - 1]] = _f32(v)
    return o


def _numbers(b, n):
    o = _floats(b, range(n), {})
    return [o.get(i, 0.0) for i in range(n)]


@functools.lru_cache(maxsize=4096)
def _shape(b):
    """A ShapeEntity as svga_paint.py draws it; type 'keep' repeats the frame before."""
    o = {'key': b, 'type': 'path', 'd': '', 'args': [0.0] * 5, 'fill': None, 'stroke': None, 'width': 0.0, 'cap': 0, 'join': 0, 'miter': 0.0, 'dash': [0.0] * 3, 'transform': IDENTITY}
    args = {}
    for f, v in _fields(b):
        if f == 1:
            o['type'] = {1: 'rect', 2: 'ellipse', 3: 'keep'}.get(v, 'path')
        elif f == 2:
            o['d'] = dict(_fields(v)).get(1, b'').decode('utf-8', 'replace')
        elif f in (3, 4):
            args[('rect', 'ellipse')[f - 3]] = _numbers(v, 5 if f == 3 else 4)
        elif f == 10:
            for sf, sv in _fields(v):
                if sf in (1, 2):
                    o[('fill', 'stroke')[sf - 1]] = _numbers(sv, 4)
                elif sf in (4, 5):
                    o[('cap', 'join')[sf - 4]] = sv
                elif sf in (3, 6):
                    o['width' if sf == 3 else 'miter'] = _f32(sv)
                elif sf in (7, 8, 9):
                    o['dash'][sf - 7] = _f32(sv)
        elif f == 11:
            o['transform'] = _transform(v)
    o['args'] = args.get(o['type'], [0.0] * (4 if o['type'] == 'ellipse' else 5))
    return o


def _transform(b):
    # A matrix that is there says everything: a number left out of it is 0 (protobuf doesn't write zeros).
    return _floats(b, list(IDENTITY), dict.fromkeys(IDENTITY, 0.0))


def _frame(b):
    o = {'alpha': 0.0, 'layout': None, 'transform': None, 'clip': '', 'shapes': ()}
    for f, v in _fields(b):
        if f == 1:
            o['alpha'] = _f32(v)
        elif f == 2:
            o['layout'] = _floats(v, ['x', 'y', 'width', 'height'], {'x': 0.0, 'y': 0.0, 'width': 0.0, 'height': 0.0})
        elif f == 3:
            o['transform'] = _transform(v)
        elif f == 4:
            o['clip'] = sys.intern(v.decode('utf-8', 'replace'))
        elif f == 5:
            o['shapes'] += (_shape(v),)
    return o


def _keep_shapes(frames):
    """A frame whose shapes start with 'keep' has those of the frame before."""
    last = ()
    for fr in frames:
        if fr['shapes'] and fr['shapes'][0]['type'] == 'keep':
            fr['shapes'] = last
        last = fr['shapes'] = tuple(s for s in fr['shapes'] if s['type'] != 'keep')


def _movie(data):
    """A MovieEntity: SVGA 2.x's whole content, 1.5's movie.binary."""
    movie = {'params': {}, 'images': {}, 'sprites': [], 'audios': []}
    for f, v in _fields(data):
        if f == 2:
            p = {}
            for pf, pv in _fields(v):
                if pf in (1, 2):
                    p[('w', 'h')[pf - 1]] = _f32(pv)
                elif pf in (3, 4):
                    p[('fps', 'frames')[pf - 3]] = pv
            movie['params'] = p
        elif f == 3:
            entry = dict(_fields(v))
            movie['images'][entry.get(1, b'').decode()] = entry.get(2, b'')
        elif f == 4:
            s = {'key': '', 'frames': [], 'matte': ''}
            for sf, sv in _fields(v):
                if sf == 1:
                    s['key'] = sv.decode()
                elif sf == 2:
                    s['frames'].append(_frame(sv))
                elif sf == 3:
                    s['matte'] = sv.decode()
            movie['sprites'].append(s)
        elif f == 5:
            a = {}
            for af, av in _fields(v):
                a[('key', 'startFrame', 'endFrame', 'startTime', 'totalTime')[af - 1]] = av.decode() if af == 1 else av
            movie['audios'].append(a)
    return movie


# ── SVGA 1.x: a zip, the movie in movie.spec (JSON) or movie.binary (the protobuf), its pictures beside it ──

def _num(v):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return 0.0
    return n if math.isfinite(n) else 0.0


def _obj(v):
    return v if isinstance(v, dict) else {}


def _list(v):
    return v if isinstance(v, list) else []


def _pick(v, names):
    return names.index(v) if v in names else int(_num(v)) if 0 <= _num(v) < len(names) else 0


def _spec_matrix(v):
    return {k: _num(v.get(k)) for k in IDENTITY} if isinstance(v, dict) else None


def _spec_colour(v):
    if isinstance(v, dict):
        v = [v.get(k) for k in 'rgba']
    return [_num(x) for x in (v + [0] * 4)[:4]] if isinstance(v, list) else None


def _spec_shape(v):
    v = _obj(v)
    kind = ('path', 'rect', 'ellipse', 'keep')[_pick(v.get('type'), ['shape', 'rect', 'ellipse', 'keep'])]
    args = _obj(v.get('args')) or _obj(v.get('shape' if kind == 'path' else kind))
    st = _obj(v.get('styles'))
    dash = (_list(st.get('lineDash')) or [st.get(k) for k in ('lineDashI', 'lineDashII', 'lineDashIII')]) + [0] * 3
    names = ('x', 'y', 'radiusX', 'radiusY') if kind == 'ellipse' else ('x', 'y', 'width', 'height', 'cornerRadius')
    return {
        'key': json.dumps(v, sort_keys=True), 'type': kind, 'd': str(args.get('d') or ''), 'args': [_num(args.get(k)) for k in names],
        'fill': _spec_colour(st.get('fill')), 'stroke': _spec_colour(st.get('stroke')), 'width': _num(st.get('strokeWidth')),
        'cap': _pick(st.get('lineCap'), ['butt', 'round', 'square']), 'join': _pick(st.get('lineJoin'), ['miter', 'round', 'bevel']),
        'miter': _num(st.get('miterLimit')), 'dash': [_num(x) for x in dash[:3]], 'transform': _spec_matrix(v.get('transform')) or IDENTITY,
    }


def _spec_frame(v):
    v = _obj(v)
    lay = v.get('layout')
    return {
        'alpha': _num(v.get('alpha')), 'layout': {k: _num(lay.get(k)) for k in ('x', 'y', 'width', 'height')} if isinstance(lay, dict) else None,
        'transform': _spec_matrix(v.get('transform')), 'clip': str(v.get('clipPath') or ''), 'shapes': tuple(_spec_shape(s) for s in _list(v.get('shapes'))),
    }


def _spec_movie(text):
    d = json.loads(text)
    if not isinstance(d, dict):
        raise ValueError('movie.spec is not an object')
    m = _obj(d.get('movie'))
    box = _obj(m.get('viewBox'))
    return {
        'params': {'w': _num(box.get('width')), 'h': _num(box.get('height')), 'fps': int(_num(m.get('fps'))), 'frames': int(_num(m.get('frames')))},
        'images': {str(k): str(v).encode() for k, v in _obj(d.get('images')).items()},
        'sprites': [{'key': str(s.get('imageKey') or ''), 'matte': str(s.get('matteKey') or ''), 'frames': [_spec_frame(f) for f in _list(s.get('frames'))]} for s in map(_obj, _list(d.get('sprites')))],
        'audios': [{'key': str(a.get('audioKey') or ''), 'startFrame': int(_num(a.get('startFrame'))), 'startTime': int(_num(a.get('startTime')))} for a in map(_obj, _list(d.get('audios')))],
    }


def _zip_movie(path):
    with zipfile.ZipFile(path) as z:
        if sum(i.file_size for i in z.infolist()) > MAX_OPENED:
            raise ValueError('too big')
        files = {i.filename: z.read(i) for i in z.infolist() if not i.is_dir()}
    if 'movie.spec' in files:
        movie = _spec_movie(files['movie.spec'].decode('utf-8', 'replace'))
    else:
        data = files['movie.binary']
        try:
            data = zlib.decompress(data)
        except zlib.error:
            pass  # not compressed
        movie = _movie(data)
    # A picture is named by its file (without .png); a sound by its key.
    for key, v in list(movie['images'].items()):
        name = v.decode('utf-8', 'replace') if len(v) < 1024 else ''
        for n in (f'{name}.png', name, f'{key}.png', key):
            if n in files:
                movie['images'][key] = files[n]
                break
    for a in movie['audios']:
        if a.get('key') not in movie['images'] and f"{a.get('key')}.mp3" in files:
            movie['images'][a['key']] = files[f"{a['key']}.mp3"]
    return movie


def load_svga(path):
    with open(path, 'rb') as fh:
        zipped = fh.read(2) == b'PK'
        if not zipped:
            fh.seek(0)
            data = zlib.decompress(fh.read())
    movie = _zip_movie(path) if zipped else _movie(data)
    for s in movie['sprites']:
        _keep_shapes(s['frames'])
    return movie


# Decoded pictures kept at once: a video turned into SVGA has one per frame, each used once.
CACHE = 48


class _Drawing:
    """One movie's frames drawn; what couldn't be is in `missing` (picture keys) and `unmasked` (matte keys)."""

    def __init__(self, movie):
        p = movie['params']
        self.w, self.h = round(p['w']), round(p['h'])
        self.images = movie['images']
        self.cache = OrderedDict()
        self.painter = paint.Painter(self.w, self.h)
        self.missing = set()
        self.unmasked = set()
        mattes = {}
        for s in movie['sprites']:
            if s['key'].endswith('.matte'):
                mattes.setdefault(s['key'], s)
        # What is drawn, in order: a sprite, or sprites one after another under the same matte (put together, then cut).
        self.items = []
        for s in movie['sprites']:
            if s['key'].endswith('.matte'):
                continue
            matte = mattes.get(s['matte'])
            if s['matte'] and not matte:
                self.unmasked.add(s['matte'])
            if matte and self.items and self.items[-1][1] is matte:
                self.items[-1][0].append(s)
            else:
                self.items.append(([s], matte))

    def empty(self):
        return Image.new('RGBA', (self.w, self.h), (0, 0, 0, 0))

    def picture(self, s, fr):
        key = s['key']
        if key not in self.images and key.endswith('.matte'):
            key = key[:-len('.matte')]
        if key not in self.images:
            if key and not key.endswith(('.vector', '.matte')) and not fr['shapes']:
                self.missing.add(key)
            return None
        if key in self.cache:
            self.cache.move_to_end(key)
        else:
            try:
                img = Image.open(io.BytesIO(self.images[key])).convert('RGBA')
            except Exception:  # Pillow raises many kinds for a broken picture
                img = None
                self.missing.add(key)
            self.cache[key] = img
            if len(self.cache) > CACHE:
                self.cache.popitem(last=False)
        return self.cache[key]

    def sprite(self, canvas, s, i):
        fr = s['frames'][i] if i < len(s['frames']) else None
        if not fr or fr['alpha'] <= 0.001:
            return
        t = fr['transform'] or IDENTITY
        img = self.picture(s, fr)
        # Squeezed to a line: nothing to see.
        if abs(t['a'] * t['d'] - t['b'] * t['c']) < 1e-9 or not (img or fr['shapes']):
            return
        onto = self.empty() if fr['clip'] else canvas
        if img:
            self.place(onto, img, fr, t)
        for shape in fr['shapes']:
            self.shape(onto, shape, fr['alpha'], t)
        if fr['clip']:
            canvas.alpha_composite(self.cut(onto, self.painter.clip(fr['clip'], tuple(t.values()))))

    def place(self, canvas, img, fr, t):
        lay = fr['layout'] or {'x': 0, 'y': 0, 'width': img.width, 'height': img.height}
        if (round(lay['width']), round(lay['height'])) != img.size and lay['width'] > 0 and lay['height'] > 0:
            img = img.resize((max(1, round(lay['width'])), max(1, round(lay['height']))), Image.LANCZOS)
        # Screen = M · (layout offset + image point); PIL wants the inverse (screen → image).
        m = np.array([[t['a'], t['c'], t['tx'] + t['a'] * lay['x'] + t['c'] * lay['y']], [t['b'], t['d'], t['ty'] + t['b'] * lay['x'] + t['d'] * lay['y']], [0, 0, 1]])
        inv = np.linalg.inv(m)
        placed = img.transform((self.w, self.h), Image.AFFINE, data=tuple(inv[:2].ravel()), resample=Image.BICUBIC)
        if fr['alpha'] < 0.999:
            a = np.asarray(placed, np.float32).copy()
            a[..., 3] *= fr['alpha']
            placed = Image.fromarray(a.astype(np.uint8), 'RGBA')
        canvas.alpha_composite(placed)

    def shape(self, canvas, s, alpha, t):
        u = s['transform']
        both = (
            t['a'] * u['a'] + t['c'] * u['b'], t['b'] * u['a'] + t['d'] * u['b'],
            t['a'] * u['c'] + t['c'] * u['d'], t['b'] * u['c'] + t['d'] * u['d'],
            t['a'] * u['tx'] + t['c'] * u['ty'] + t['tx'], t['b'] * u['tx'] + t['d'] * u['ty'] + t['ty'],
        )
        for colour, (x, y, cover) in self.painter.shape(s, both):
            r, g, b, a = np.clip(np.nan_to_num(colour), 0, 1)
            px = np.empty((*cover.shape, 4), np.uint8)
            px[..., :3] = np.round(np.array([r, g, b]) * 255)
            px[..., 3] = np.round(cover * float(a * min(1.0, alpha)))
            canvas.alpha_composite(Image.fromarray(px, 'RGBA'), (x, y))

    @staticmethod
    def cut(img, cover):
        px = np.asarray(img).copy()
        px[..., 3] = (px[..., 3].astype(np.uint16) * cover + 127) // 255
        return Image.fromarray(px, 'RGBA')

    def frame(self, i):
        canvas = self.empty()
        for sprites, matte in self.items:
            onto = self.empty() if matte else canvas
            for s in sprites:
                self.sprite(onto, s, i)
            if matte:
                mask = self.empty()
                self.sprite(mask, matte, i)
                canvas.alpha_composite(self.cut(onto, np.asarray(mask)[..., 3]))
        return canvas

    def undrawn(self):
        n = {'image': len(self.missing), 'matte': len(self.unmasked), 'path': len(self.painter.unread)}
        return {k: v for k, v in n.items() if v}


def render(movie):
    """Every frame as straight RGBA floats (h, w, 4), 0..1, at the SVGA's own size, one at a time. When the last one is
    drawn, movie['undrawn'] counts what couldn't be: {'image', 'matte', 'path'}, only those there are."""
    d = _Drawing(movie)
    for i in range(movie['params']['frames']):
        yield np.asarray(d.frame(i), np.float32) / 255.0
    movie['undrawn'] = d.undrawn()


def info(movie):
    p = movie['params']
    sounds = {a.get('key') for a in movie['audios']}
    return {**{k: p.get(k, 0) for k in ('w', 'h', 'fps', 'frames')}, 'images': len(movie['images'].keys() - sounds), 'sounds': len(movie['audios']), 'sprites': len(movie['sprites'])}


def bleed(rgb, a):
    """The colour under (nearly) transparent pixels, filled from the picture around them; an edge pixel keeps its own
    colour as far as it is opaque (a keyed edge's own colour is the least sure)."""
    img = Image.fromarray((np.clip(np.concatenate([rgb * a[..., None], a[..., None]], axis=2), 0, 1) * 255).astype(np.uint8), 'RGBA')
    own = np.clip((a - 0.1) / 0.8, 0, 1)[..., None]
    out = rgb.copy()
    todo = a < 0.9
    for r in (2, 6, 18, 54):
        bl = np.asarray(img.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255.0
        ok = todo & (bl[..., 3] > 0.02)
        fill = bl[..., :3] / np.maximum(bl[..., 3], 1e-4)[..., None]
        out[ok] = (rgb * own + fill * (1 - own))[ok]
        todo &= ~ok
    out[todo] = 0.0
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('src')
    ap.add_argument('dst', nargs='?')
    ap.add_argument('--info', action='store_true', help='print the header as JSON and stop')
    ap.add_argument('--size', default='540x960', help='visible frame, WxH (the video is twice as tall)')
    ap.add_argument('--fill', type=float, default=0.6, help='share of the width the visible part takes (and at most of the height)')
    ap.add_argument('--center', type=float, default=0.5, help='where its middle sits, share of the height from the top')
    ap.add_argument('--audio', help='sound for an SVGA without one: any file with an audio stream')
    ap.add_argument('--despill', choices=('none', 'green'), default='none')
    ap.add_argument('--fade-in', type=float, default=0.2)
    ap.add_argument('--fade-out', type=float, default=0.4)
    ap.add_argument('--crf', type=int, default=23)
    o = ap.parse_args()

    movie = load_svga(o.src)
    if o.info:
        return print(json.dumps(info(movie)))
    if not o.dst:
        ap.error('dst is missing')
    p = movie['params']
    fps = p.get('fps') or 20
    print(f"{o.src}: {round(p['w'])}×{round(p['h'])}, {p['frames']} frames at {fps} fps, {len(movie['images'])} images, {len(movie['sprites'])} sprites, {len(movie['audios'])} sounds")
    # First pass: the visible part of all frames together (nothing kept but this mask).
    W, H = (int(x) for x in o.size.lower().split('x'))
    w0, h0 = round(p['w']), round(p['h'])
    seen = np.zeros((h0, w0), bool)
    n = 0
    for f in render(movie):
        seen |= f[..., 3] > 0.03
        n += 1
    ys, xs = np.nonzero(seen)
    if not len(xs):
        sys.exit('nothing visible')
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    scale = min(o.fill * W / (x1 - x0), o.fill * H / (y1 - y0))
    sw, sh = round(w0 * scale), round(h0 * scale)
    ox = round(W / 2 - (x0 + x1) / 2 * scale)
    oy = round(H * o.center - (y0 + y1) / 2 * scale)
    print(f'visible part {x1 - x0}×{y1 - y0} px → ×{scale:.2f}, at ({ox}, {oy}) on {W}×{H}')

    fade_in = max(1, round(o.fade_in * fps))
    fade_out = max(1, round(o.fade_out * fps))

    tmp = tempfile.mkdtemp()
    audio = None
    if movie['audios'] and movie['audios'][0].get('key') in movie['images']:
        a0 = movie['audios'][0]
        audio = os.path.join(tmp, 'svga-audio.mp3')
        open(audio, 'wb').write(movie['images'][a0['key']])
        delay = int(a0.get('startTime') or round((a0.get('startFrame') or 0) * 1000 / fps))
    elif o.audio:
        audio, delay = o.audio, 0
    dur = n / fps

    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H * 2}', '-framerate', str(fps), '-i', '-']
    if audio:
        cmd += ['-i', audio, '-map', '0:v', '-map', '1:a:0',
                '-af', f'adelay={delay}:all=1,atrim=0:{dur:.3f},afade=t=out:st={max(0.0, dur - 0.3):.3f}:d=0.3', '-c:a', 'aac', '-b:a', '96k']
    cmd += ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
            '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'slow', '-crf', str(o.crf), '-refs', '3', '-g', str(fps * 2),
            '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
            '-t', f'{dur:.3f}', '-movflags', '+faststart', o.dst]
    enc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    # Second pass: each frame drawn again and handed to the encoder.
    for i, f in enumerate(render(movie)):
        img = Image.fromarray((np.clip(f, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').resize((sw, sh), Image.LANCZOS)
        canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        canvas.paste(img, (ox, oy))  # onto an empty frame: copied as it is, cut at the frame's edges
        px = np.asarray(canvas, np.float32) / 255.0
        rgb, a = px[..., :3], px[..., 3] * min(1.0, (i + 1) / fade_in, (n - i) / fade_out)
        if o.despill == 'green':
            rgb = rgb.copy()
            rgb[..., 1] = np.minimum(rgb[..., 1], np.maximum(rgb[..., 0], rgb[..., 2]))
        rgb = bleed(rgb, a)
        top = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
        bottom = np.repeat((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)[..., None], 3, axis=2)
        enc.stdin.write(np.concatenate([top, bottom], axis=0).tobytes())
    enc.stdin.close()
    if enc.wait() != 0:
        sys.exit('ffmpeg failed')
    print(f'{o.dst}: {n} frames, {dur:.2f} s, {os.path.getsize(o.dst) // 1024} KB{", with sound" if audio else ", silent"}')
    print(json.dumps({'undrawn': movie['undrawn']}))


if __name__ == '__main__':
    main()
