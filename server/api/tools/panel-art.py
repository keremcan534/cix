"""The app's own gift, sticker and shop pictures, small, for the finance panel (server/api/art.mjs).

Reads which file each gift and sticker draws from the app (app/src/components/GiftArt.tsx ART, ReactionArt.tsx SRC
and the Penguen stills of SPRITES) and writes a WebP copy of each to server/api/art/gifts/<id>.webp (128 px) and
server/api/art/stickers/<id>.webp (96 px). The Duygular, Müzik and Hamle stickers are Lottie animations with no
still picture: the panel shows their emoji. Run from the repository's root after a picture changes in the app:

    python3 server/api/tools/panel-art.py

The shop's (server/api/art/shop/<sku>.webp, 256 px): each frame's still picture, each entry effect's, the ornament of a
dressed chat bubble (app data/bubbles.ts) and the special IDs' card pictures; the panel shows them beside the picture an
item was given instead (owners, 25 Dec 2026).

Needs Pillow. Files no gift or sticker uses any more are removed.
"""

import os
import re
import sys

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
APP = os.path.join(ROOT, 'app')
OUT = os.path.join(ROOT, 'server', 'api', 'art')


def sources(tsx, pattern):
    """id → the app's file (relative to app/src/components), from the require() lines of a component."""
    text = open(os.path.join(APP, 'src', 'components', tsx), encoding='utf8').read()
    return {m.group(1): m.group(2) for m in re.finditer(pattern, text)}


def write(kind, art, size):
    folder = os.path.join(OUT, kind)
    os.makedirs(folder, exist_ok=True)
    kept = set()
    for key, rel in sorted(art.items()):
        src = os.path.normpath(os.path.join(APP, 'src', 'components', rel))
        im = Image.open(src).convert('RGBA')
        im.thumbnail((size, size), Image.LANCZOS)
        name = f'{key}.webp'
        im.save(os.path.join(folder, name), 'WEBP', quality=82, method=6)
        kept.add(name)
    for name in os.listdir(folder):
        if name not in kept:
            os.remove(os.path.join(folder, name))
    return len(kept)


def shop_pictures():
    """sku → the app's file, for every shop item that has a picture of its own."""
    art = sources('Art.tsx', r"\n  '?([a-z0-9-]+)'?: require\('([^']+)'\)")
    store = sources('StoreArt.tsx', r"\n  '((?:en|bb)-[a-z0-9-]+)': require\('([^']+)'\)")
    store.update({k: art[v] for k, v in sources('StoreArt.tsx', r"\n  '((?:en|bb)-[a-z0-9-]+)': artSource\('([^']+)'\)").items()})
    # A frame's file is given from components/fx; so is an ornament's.
    frames = sources('fx/frame-art.tsx', r"\n  '(fr-[a-z0-9-]+)': made\('[^']+', require\('([^']+)'\)")
    ornaments = sources('fx/dressed-bubble.tsx', r"\n  '?([a-z0-9-]+)'?: require\('([^']+)'\)")
    dressed = sources('../data/bubbles.ts', r"\n  '(bb-[a-z0-9-]+)': [^\n]*?art: '([^']+)'")
    named = sources('StoreArt.tsx', r"\nexport const (SPECIAL_ID_ART|NICKNAME_ART) = artSource\('([^']+)'\)")
    ids = re.findall(r"id: '((?:id|nick)-[a-z0-9]+)', kind: 'specialId'", open(os.path.join(APP, 'src', 'data', 'catalog.ts'), encoding='utf8').read())
    out = dict(store)
    out.update({k: v.replace('../../../', '../../', 1) for k, v in frames.items()})
    out.update({k: ornaments[v].replace('../../../', '../../', 1) for k, v in dressed.items()})
    out.update({i: art[named['NICKNAME_ART' if i.startswith('nick') else 'SPECIAL_ID_ART']] for i in ids})
    return out


def main():
    # Gifts: the 192 px picture of each catalog gift, and of the app's four Şanslı packages (lk1–lk4: the panel's
    # Şanslı hediye page shows each next to the icon given instead, server/api/lucky-art.mjs).
    gifts = sources('GiftArt.tsx', r"\n  ([a-z][0-9]{1,3}|lk[0-9]): \{ sm: require\('([^']+)'\)")
    # Stickers: one PNG each, and the Penguen pack's still frames.
    stickers = sources('ReactionArt.tsx', r"\n  '([a-z0-9-]+)': require\('([^']+\.png)'\)")
    stickers.update(sources('ReactionArt.tsx', r"\n  '([a-z0-9-]+)': \{ sheet: require\('[^']+'\), still: require\('([^']+)'\)"))
    shop = shop_pictures()
    if not gifts or not stickers or not shop:
        sys.exit('no pictures found: did the app components change?')
    print('gifts', write('gifts', gifts, 128), 'stickers', write('stickers', stickers, 96), 'shop', write('shop', shop, 256))


if __name__ == '__main__':
    main()
