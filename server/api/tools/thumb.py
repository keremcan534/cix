#!/usr/bin/env python3
"""A small WebP of a stored picture for phones (thumbs.mjs): at most --px on its longer side, transparency kept.

    python3 thumb.py in.png out.webp --px 320
"""
import argparse
import sys

from PIL import Image, ImageOps


def photo(a):
    # Anybody's file: only the three kinds phones send, never a huge or a moving one, and little memory.
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024, 768 * 1024 * 1024))
        resource.setrlimit(resource.RLIMIT_CPU, (15, 15))
    except ImportError:
        pass  # Windows (tests)
    with Image.open(a.src, formats=['JPEG', 'PNG', 'WEBP']) as im:
        w, h = im.size
        if w * h > 4096 * 4096 or max(w, h) > 8 * min(w, h):
            raise ValueError(f'size {w}x{h}')
        if getattr(im, 'is_animated', False):
            raise ValueError('animated')
        im.draft('RGB', (a.px * 2, a.px * 2))
        im.load()
        im = ImageOps.exif_transpose(im)
        im = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info else 'RGB')
    w, h = im.size
    k = a.px / min(w, h)
    if k < 1:
        im = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    im.save(a.out, 'WEBP', quality=82, method=4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--px', type=int, default=320)
    ap.add_argument('--frame', action='store_true', help='a shop frame: as good as the eye can tell, still pictures only')
    ap.add_argument('--photo', action='store_true', help="a person's photo: the shorter side at most --px")
    a = ap.parse_args()
    Image.MAX_IMAGE_PIXELS = 4096 * 4096
    try:
        if a.photo:
            photo(a)
            return 0
        with Image.open(a.src) as im:
            if a.frame and getattr(im, 'is_animated', False):
                raise ValueError('animated')
            im.load()
            im = im.convert('RGBA')
        im.thumbnail((a.px, a.px), Image.LANCZOS)
        im.save(a.out, 'WEBP', quality=90 if a.frame else 86, method=4)
    except Exception as e:  # noqa: BLE001 - any failure is the same answer: the picture goes out as it is
        print(f'no thumb: {e}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
