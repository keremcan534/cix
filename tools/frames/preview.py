#!/usr/bin/env python3
"""Old vs new, on a face, at the app's own sizes (list row, seat, profile), as the app places them.

    python preview.py <inventory.json> <new-dir> <out-dir> [--video] [--only id,id]

inventory.json: [{"id", "name", "old_still", "old_motion"?, "old_hole", "old_at"?: [x, y], "old_reach"?: {x, top, bottom}}]
The faces are the Play store's made-up ones (store/google-play/kaynak/yuzler): never a real user's photo.

The placing is the app's (components/fx/frame-art ArtFrame, lib/seat-cell): off a seat the photo is the hole's size and
the picture at most `maxScale` × the face (artFit); on a seat the picture keeps to the seat's cell (seatArt), from the
picture's measured reach. Drawn at 3 px a point, as a phone of 3× density.
"""
import argparse
import glob
import json
import math
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont, ImageSequence

DENSITY = 3
TUCK, ART_BREATHE, RING_OVER, PHOTO_MIN = 1.04, 1.025, 0.3, 0.8
# A seat in a five-wide row on a 375 pt phone (lib/seat-fit FACE_STD, gridSlot): face 52, slot 75.
SEAT_FACE, SEAT_SLOT = 52, 75
CELL_GAP, SEAT_TOP = 2, 10 + 15 - 2
LIST, PROFILE = 44, 96
HERE = os.path.dirname(os.path.abspath(__file__))
FACES = sorted(glob.glob(os.path.join(HERE, '..', '..', 'store', 'google-play', 'kaynak', 'yuzler', '*.jpg')))
BG = (17, 19, 28)


def name_line(face):
    return (14 if face >= 72 else 13 if face >= 54 else 12) + 5


def seat_room(size, slot):
    half = max(0, (slot - size) // 2)
    return {'side': max(0, half - CELL_GAP), 'top': SEAT_TOP, 'bottom': 4 + name_line(size) - CELL_GAP}


def art_fit(hole, size, max_scale):
    # lib/seat-cell artFit: the photo fills the face unless the picture's square would pass max_scale × the face.
    frame = min(size / (2 * hole * TUCK), size * max_scale)
    return frame, frame * 2 * hole * TUCK


def seat_art(hole, reach, size, room):
    half = size / 2
    fit = min((half + room['side']) / reach['x'], (half + room['top']) / reach['top'], (half + room['bottom']) / reach['bottom']) / ART_BREATHE
    over = lambda photo: (1 - RING_OVER) * photo / (2 * hole)  # noqa: E731
    under = lambda frame: min(size, 2 * hole * frame / (1 - RING_OVER))  # noqa: E731
    edge = size / (2 * hole * TUCK)
    frame = min(edge, max(over(size), fit))
    if frame <= fit + 0.5:
        return frame, size
    least = PHOTO_MIN * size
    if under(fit) >= least:
        return fit, under(fit)
    calm = fit * ART_BREATHE
    if under(calm) >= least:
        return calm, under(calm)
    return over(least), least


def disc_photo(face_img, d):
    d = max(2, int(round(d)))
    im = face_img.resize((d, d), Image.LANCZOS).convert('RGBA')
    m = Image.new('L', (d * 4, d * 4), 0)
    ImageDraw.Draw(m).ellipse([0, 0, d * 4 - 1, d * 4 - 1], fill=255)
    im.putalpha(m.resize((d, d), Image.LANCZOS))
    return im


def draw(canvas, cx, cy, size, frame_img, hole, at, reach, face_img, seat=False):
    """A face of `size` pt centred on (cx, cy) px wearing `frame_img`, as the app draws it."""
    k = DENSITY
    if seat:
        frame, avatar = seat_art(hole, reach, size, seat_room(size, SEAT_SLOT))
        disc = min(avatar, 2 * hole * frame * TUCK)
    else:
        frame, avatar = art_fit(hole, size, 1.8)
        disc = avatar
    ph = disc_photo(face_img, disc * k)
    canvas.alpha_composite(ph, (int(round(cx - ph.width / 2)), int(round(cy - ph.height / 2))))
    f = frame_img.resize((max(1, round(frame * k)), max(1, round(frame * k))), Image.LANCZOS)
    left = cx - at[0] * frame * k
    top = cy - at[1] * frame * k
    canvas.alpha_composite(f, (int(round(left)), int(round(top))))


def font(px):
    for p in ('C:/Windows/Fonts/segoeuib.ttf', 'C:/Windows/Fonts/arialbd.ttf'):
        if os.path.exists(p):
            return ImageFont.truetype(p, px)
    return ImageFont.load_default()


def panel(old, new, item, face_img, t_old=None, t_new=None):
    """One comparison picture: Eski | Yeni, each with profile, seat and list sizes."""
    W, H = 1400, 640
    cv = Image.new('RGBA', (W, H), BG + (255,))
    d = ImageDraw.Draw(cv)
    d.text((16, 10), item['name'], fill=(240, 240, 245), font=font(34))
    for col, (img, hole, at, reach, label) in enumerate([
        (old if t_old is None else t_old, item['old_hole'], item.get('old_at') or (0.5, 0.5), item.get('old_reach') or {'x': 0.5, 'top': 0.5, 'bottom': 0.5}, 'Eski'),
        (new if t_new is None else t_new, item['new_hole'], (0.5, 0.5), item['new_reach'], 'Yeni'),
    ]):
        x0 = col * W // 2
        d.text((x0 + 20, 60), label, fill=(160, 220, 255) if col else (200, 200, 210), font=font(28))
        draw(cv, x0 + 250, 350, PROFILE, img, hole, at, reach, face_img)
        draw(cv, x0 + 565, 200, SEAT_FACE, img, hole, at, reach, face_img, seat=True)
        draw(cv, x0 + 565, 470, LIST, img, hole, at, reach, face_img)
        d.text((x0 + 225, 600), 'profil', fill=(140, 140, 150), font=font(20))
        d.text((x0 + 535, 330), 'koltuk', fill=(140, 140, 150), font=font(20))
        d.text((x0 + 545, 600), 'liste', fill=(140, 140, 150), font=font(20))
    d.line([(W // 2, 60), (W // 2, cv.height - 10)], fill=(50, 54, 70), width=2)
    return cv


def frames_of(path, still):
    if path and os.path.exists(path):
        im = Image.open(path)
        out, durs = [], []
        for f in ImageSequence.Iterator(im):
            out.append(f.convert('RGBA'))
        sys.path.insert(0, HERE)
        from cerceve import anmf_durations
        durs = anmf_durations(path) or [67] * len(out)
        return out, durs
    return [Image.open(still).convert('RGBA')], [3000]


def at_time(frames, durs, ms):
    total = sum(durs)
    ms %= total
    acc = 0
    for f, d in zip(frames, durs):
        acc += d
        if ms < acc:
            return f
    return frames[-1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('inventory')
    ap.add_argument('new')
    ap.add_argument('out')
    ap.add_argument('--video', action='store_true')
    ap.add_argument('--only')
    a = ap.parse_args()
    inv = json.load(open(a.inventory, encoding='utf8'))
    if a.only:
        inv = [x for x in inv if x['id'] in set(a.only.split(','))]
    os.makedirs(os.path.join(a.out, 'karsilastirma'), exist_ok=True)
    if a.video:
        os.makedirs(os.path.join(a.out, 'video'), exist_ok=True)
    for i, item in enumerate(inv):
        meta = json.load(open(os.path.join(a.new, item['id'], 'meta.json'), encoding='utf8'))
        item['new_hole'], item['new_reach'] = meta['hole'], meta['reach']
        face = Image.open(FACES[i % len(FACES)]).convert('RGB')
        old = Image.open(item['old_still']).convert('RGBA')
        new = Image.open(os.path.join(a.new, item['id'], 'still.png')).convert('RGBA')
        panel(old, new, item, face).convert('RGB').save(os.path.join(a.out, 'karsilastirma', f"{item['id']}.jpg"), quality=90)
        if a.video:
            of, od = frames_of(item.get('old_motion'), item['old_still'])
            nf, nd = frames_of(os.path.join(a.new, item['id'], 'motion.webp'), None)
            fps, secs = 30, 6
            out = os.path.join(a.out, 'video', f"{item['id']}.mp4")
            first = panel(old, new, item, face)
            p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{first.width}x{first.height}', '-r', str(fps),
                                  '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '25', '-preset', 'medium', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
            for n in range(fps * secs):
                ms = n * 1000 / fps
                fr = panel(old, new, item, face, at_time(of, od, ms), at_time(nf, nd, ms))
                p.stdin.write(fr.convert('RGB').tobytes())
            p.stdin.close()
            p.wait()
        print(item['id'], flush=True)


if __name__ == '__main__':
    main()
