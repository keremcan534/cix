"""A Runway (image-to-video) clip of a frame on flat green → a transparent animated WebP for cerceve.py's `motion`.

    python runway_al.py clip.mp4 still.png out-motion.webp [--fps 15] [--seconds 3]

The frame is put on flat green (0, 177, 64) before it goes to Runway, with the prompt asking for a locked camera
and only the parts moving (water, flames, gems). Here:
- the background is keyed out by its distance to the clip's own flat colour (green gems stay), edges unmixed;
- each video frame is matched back to the still's size and place (Runway may scale the picture a little);
- the loop is closed: the last 0.5 s crossfades into the first, so nothing jumps where it starts again.
"""
import argparse
import os
import subprocess
import tempfile

import numpy as np
from PIL import Image


def key(rgb, body=None):
    """Alpha from how far a pixel's colour *direction* is from the clip's own background colour. Runway shifts the
    flat green a little per clip and adds shading and glow around the frame; those keep the background's hue at
    another brightness, so they are measured as background too. Green parts of the frame (emeralds, peridots) have
    another hue and stay. Edge pixels are unmixed from the background at their own brightness."""
    border = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3), rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    bg = np.median(border, 0)
    nb = bg / np.linalg.norm(bg)
    norm = np.linalg.norm(rgb, axis=-1, keepdims=True)
    cd = np.linalg.norm(rgb / np.maximum(norm, 1e-4) - nb, axis=-1)
    a = np.clip((cd - 0.06) / 0.10, 0, 1)
    if body is not None:
        # Off the still's body (its edge, and anything that moved away) only a clearly different hue counts as frame:
        # the greenish fringe Runway leaves around the outline goes.
        a = body * a + (1 - body) * np.clip((cd - 0.16) / 0.10, 0, 1)
    # Near-black pixels have no reliable hue: solid unless they are just the background darkened a little.
    dark = norm[..., 0] < 0.12
    a = np.where(dark, np.clip((np.linalg.norm(bg) - norm[..., 0]) / 0.3, 0, 1) * 0 + 1, a)
    s = (rgb @ nb)[..., None] / np.linalg.norm(bg)
    bgl = bg * s
    c = (rgb - (1 - a[..., None]) * bgl) / np.maximum(a[..., None], 0.05)
    # Despill what is left see-through: green no higher than the larger of red and blue.
    soft = (a < 0.98)[..., None]
    c = np.where(soft, np.stack([c[..., 0], np.minimum(c[..., 1], np.maximum(c[..., 0], c[..., 2])), c[..., 2]], -1), c)
    return np.clip(c, 0, 1), a


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('clip')
    ap.add_argument('still')
    ap.add_argument('out')
    ap.add_argument('--fps', type=int, default=15)
    ap.add_argument('--seconds', type=float, default=3.0)
    ap.add_argument('--size', type=int, default=512)
    a = ap.parse_args()
    tmp = tempfile.mkdtemp()
    S = a.size
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', a.clip, '-t', str(a.seconds), '-vf',
                    f'fps={a.fps},crop=min(iw\\,ih):min(iw\\,ih),scale={S}:{S}:flags=lanczos', os.path.join(tmp, '%04d.png')], check=True)
    files = sorted(f for f in os.listdir(tmp) if f.endswith('.png'))
    # The frame's own footprint (the still's drawn pixels, a little wider): light and sparkles Runway puts on the
    # background outside it are dropped (owners: the light is ON the frame, never outside it).
    from scipy import ndimage
    st = np.asarray(Image.open(a.still).convert('RGBA').resize((S, S), Image.LANCZOS), np.float32)[..., 3] / 255
    foot = ndimage.binary_dilation(st > 0.3, iterations=max(2, S // 50))
    foot = ndimage.gaussian_filter(foot.astype(np.float32), 1.5)
    body = ndimage.gaussian_filter((ndimage.binary_erosion(st > 0.5, iterations=2)).astype(np.float32), 1.0)
    frames = []
    for f in files:
        rgb = np.asarray(Image.open(os.path.join(tmp, f)).convert('RGB'), np.float32) / 255
        c, al = key(rgb, body)
        al = al * foot
        frames.append(np.concatenate([c, al[..., None]], -1))
    # Close the loop: crossfade the tail into the head (premultiplied).
    n = len(frames)
    k = max(1, round(0.5 * a.fps))
    if n > 2 * k:
        pm = [np.concatenate([f[..., :3] * f[..., 3:], f[..., 3:]], -1) for f in frames]
        loop = pm[:n - k]
        for i in range(k):
            w = (i + 1) / (k + 1)
            loop[i] = pm[n - k + i] * (1 - w) + pm[i] * w
        frames = [np.concatenate([p[..., :3] / np.maximum(p[..., 3:], 1e-4), p[..., 3:]], -1) for p in loop]
    ims = [Image.fromarray((np.clip(f, 0, 1) * 255).astype(np.uint8), 'RGBA') for f in frames]
    ims[0].save(a.out, 'WEBP', save_all=True, append_images=ims[1:], duration=round(1000 / a.fps), loop=0, lossless=True)
    print(a.out, len(ims), 'kare')


if __name__ == '__main__':
    main()
