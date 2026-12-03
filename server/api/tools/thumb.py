#!/usr/bin/env python3
"""A small WebP of a stored picture for phones (thumbs.mjs): at most --px on its longer side, transparency kept.

    python3 thumb.py in.png out.webp --px 320
"""
import argparse
import sys

from PIL import Image


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--px', type=int, default=320)
    a = ap.parse_args()
    Image.MAX_IMAGE_PIXELS = 4096 * 4096
    try:
        with Image.open(a.src) as im:
            im.load()
            im = im.convert('RGBA')
        im.thumbnail((a.px, a.px), Image.LANCZOS)
        im.save(a.out, 'WEBP', quality=86, method=4)
    except Exception as e:  # noqa: BLE001 - any failure is the same answer: the picture goes out as it is
        print(f'no thumb: {e}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
