"""Rütbe ekranı (VIP › Rütbe): cuts the owners' five design screens (gorseller/rutbe/rutbe1..5.png, 941×1672, one per
tier: Şövalye, Vikont, Kont, Markiz, Dük) into what the page draws (components/vip/noble-page):

  assets/rutbe/<tier>-hero.webp     the tier's card: its scene, emblem, frame and the ribbons beside it. The sentence
                                     and the two links the design shows inside the card are filled with the card's own
                                     colours (the app writes them), and so is the tab underline above it.
  assets/rutbe/<tier>-<right>.webp  each of the 21 rights the design shows, its tile and picture as the tier colours it.
                                     A right the design marks "Yakında" keeps the design's label in the picture
                                     (the label covers part of the tile): the app shows that picture only while the right
                                     is still "Yakında", and the plain picture (assets/art) once it opens.
  components/vip/noble-art.ts        the require() map and the colours sampled from each design (page, bar, card).

Edges fade into the page colour, so the pictures sit on the page with no seam. Run from app/ with Python 3, Pillow
and numpy: python scripts/cut-rutbe-art.py <path to gorseller/rutbe>
"""
import json
import os
import sys

import numpy as np
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join('..', '..', 'gorseller', 'rutbe')
OUT = os.path.join('assets', 'rutbe')
TS = os.path.join('src', 'components', 'vip', 'noble-art.ts')
TIERS = ['sovalye', 'vikont', 'kont', 'markiz', 'duk']

# The 21 rights of the design's grid, in its order (data/status NOBLE_RIGHTS names), and whether the design marks it
# "Yakında" (the label is then part of the cut picture). A right the app no longer has (GONE) keeps its place here, for
# the grid's order, and is not cut.
GRID = [
    ('Jeton hediye et', 'jeton-hediye-et', True),
    ('Rütbeliler listesi', 'rutbeliler-listesi', False),
    ('Binekler', 'binekler', True),
    ('Rütbe nişanı', 'rutbe-nisani', False),
    ('Rütbe etiketi', 'rutbe-etiketi', True),
    ('Profil çerçevesi', 'profil-cercevesi', True),
    ('Giriş ekranı', 'giris-ekrani', False),
    ('Oda kilitleme', 'oda-kilitleme', False),
    ('Seviyeleri gizle', 'seviyeleri-gizle', False),
    ('Odada rütbe koltuğu', 'odada-rutbe-koltugu', True),
    ('Özel arka plan', 'ozel-arka-plan', True),
    ('Özel hediyeler', 'ozel-hediyeler', True),
    ('Sohbet balonu', 'sohbet-balonu', False),
    ('Özel profil kartı', 'ozel-profil-karti', False),
    ('Oda kartı', 'oda-karti', True),
    ('Oda kenarlığı', 'oda-kenarligi', True),
    ('Özel emoji paketleri', 'ozel-emoji-paketleri', True),
    ('Hareketli oda kapağı', 'hareketli-oda-kapagi', True),
    ('Renkli kullanıcı adı', 'renkli-kullanici-adi', False),
    ('Sessiz ziyaret', 'sessiz-ziyaret', False),
    ('Dolu odaya girme', 'dolu-odaya-girme', True),
]
GONE = {'Binekler'}  # owners, 23 Dec 2026: an entry effect is the one name
COLS = [164, 464, 752]  # the tiles' centres
ROWS = [(638, 721), (775, 854), (903, 981), (1030, 1101), (1152, 1226), (1275, 1346), (1392, 1466)]  # tiles' top, bottom
CELL = (232, 104)  # the picture of a right: wide enough for the "Yakında" label, room above for its overflow
CELL_TOP = 18  # how far above the tile the cut starts (the tile's bottom ends it: the name under it stays out)

HERO = (176, 552)  # rows of the card (from just under the tier tabs to just under the card)
CARD_X = (84, 857)  # the card's inside (between its frame lines)
TEXT_END = 531  # the card's text ends above this row
UNDERLINE = [(60, 215), (240, 392), (425, 585), (610, 770), (780, 910)]  # each design's tab underline (x), rows 176–199


TILE_W = 114  # the tile's width in the design


def keyed(img, tile):
    """A right's picture on a clear ground: the tile (a rounded rectangle) kept whole, and around it only what differs
    from the page (the picture's overflow, the "Yakında" label), so the page's own colour shows around it."""
    a = np.asarray(img.convert('RGB')).astype(float)
    h, w = a.shape[:2]
    border = np.concatenate([a[:, :6].reshape(-1, 3), a[:, -6:].reshape(-1, 3), a[:4].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    dist = np.abs(a - bg).max(axis=2)
    alpha = np.clip((dist - 7) / 16, 0, 1)
    # The tile, antialiased (4× supersampled rounded rectangle).
    x0, y0, x1, y1 = tile
    r = 13
    ss = 4
    yy, xx = np.mgrid[0:h * ss, 0:w * ss] / ss
    dx = np.maximum(np.maximum(x0 + r - xx, xx - (x1 - r)), 0)
    dy = np.maximum(np.maximum(y0 + r - yy, yy - (y1 - r)), 0)
    inside = ((xx >= x0) & (xx <= x1) & (yy >= y0) & (yy <= y1) & (dx * dx + dy * dy <= r * r)).astype(float)
    inside = inside.reshape(h, ss, w, ss).mean(axis=(1, 3))
    alpha = np.maximum(alpha, inside)
    # Soft at the cut's own edges.
    e = 3
    ramp = np.linspace(0, 1, e)
    alpha[:e] *= ramp[:, None]
    alpha[-e:] *= ramp[::-1][:, None]
    alpha[:, :e] *= ramp[None, :]
    alpha[:, -e:] *= ramp[None, ::-1]
    return Image.fromarray(np.dstack([a.astype(np.uint8), (alpha * 255).astype(np.uint8)]), 'RGBA')


def fade(img, edge):
    """Fades the picture's edges (`edge` pixels) to transparent."""
    a = np.ones((img.height, img.width), float)
    ramp = np.linspace(0, 1, edge)
    a[:edge, :] *= ramp[:, None]
    a[-edge:, :] *= ramp[::-1][:, None]
    a[:, :edge] *= ramp[None, :]
    a[:, -edge:] *= ramp[None, ::-1]
    rgba = np.dstack([np.asarray(img.convert('RGB')), (a * 255).astype(np.uint8)])
    return Image.fromarray(rgba, 'RGBA')


def blur(v, k=41):
    """A row of colours smoothed along x (so a fill follows the light, not every speck)."""
    pad = np.pad(v, ((k // 2, k // 2), (0, 0)), mode='edge')
    ker = np.ones(k) / k
    return np.stack([np.convolve(pad[:, c], ker, mode='valid') for c in range(3)], axis=1)


def fill_rows(a, y0, y1, x0, x1):
    """Fills rows y0..y1 between x0 and x1: each row blended from just outside its two ends, plus how the rows just above
    and just below differ from that blend (smoothed), fading across, so the fill meets the picture with no seam."""
    t = np.linspace(0, 1, x1 - x0)[:, None]
    lerp = lambda y: a[y, max(0, x0 - 6):x0].mean(axis=0) * (1 - t) + a[y, x1:x1 + 6].mean(axis=0) * t
    top = blur(a[y0 - 2:y0, x0:x1].mean(axis=0) - lerp(y0 - 1), 181)
    bot = blur(a[y1:y1 + 2, x0:x1].mean(axis=0) - lerp(y1))
    for y in range(y0, y1):
        s = (y - y0) / max(1, y1 - y0 - 1)
        a[y, x0:x1] = lerp(y) + top * (1 - s) ** 2 + bot * s


def text_start(a):
    """The first row (from 440) where the card's sentence starts: light, warm pixels in its middle."""
    for y in range(440, 500):
        seg = a[y, 230:720]
        light = (seg.mean(axis=1) > 175) & (seg[:, 0] > seg[:, 2])
        if light.sum() > 4:
            return y - 3
    return 452


# The designs whose picture is far lighter than the others' are taken down (owners, 3 Dec 2026: "vikont çok göz alıyor"):
# how much of its light the page colour keeps; a colour near white keeps more, so gold and gems still shine.
DIM = {'vikont': 0.6}


def dim(a, keep, emblem=False):
    """Pixels (0–255) with less light, the same hue. `emblem`: the hero, where the scene goes down evenly and the crest in the middle stays clearer."""
    top = a.max(axis=-1, keepdims=True) / 255
    if not emblem:
        return a * (keep + (1 - keep) * top ** 2)
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot((xx - w / 2) / (w * 0.19), (yy - h * 0.36) / (h * 0.46))
    near = np.clip((1.25 - d) / 0.5, 0, 1)[..., None]
    return a * (keep * (1.08 - 0.2 * top) * (1 - near) + (keep + (0.97 - keep) * top) * near)


def hexc(c):
    return '#%02X%02X%02X' % tuple(int(round(v)) for v in c)


os.makedirs(OUT, exist_ok=True)
colours = {}
for i, tier in enumerate(TIERS):
    im = Image.open(os.path.join(SRC, f'rutbe{i + 1}.png')).convert('RGB')
    a = np.asarray(im).astype(float).copy()
    # Colours: the page down its left edge (top, middle, under the grid), the price bar, and its gold top line.
    edge = lambda y: a[y - 3:y + 3, 4:24].reshape(-1, 3).mean(axis=0)
    mid = lambda y: a[y - 3:y + 3, 300:330].reshape(-1, 3).mean(axis=0)
    colours[tier] = {
        # The page under the header and the card at the edge, under the grid between its columns.
        'page': [hexc(edge(60)), hexc(edge(400)), hexc(mid(690)), hexc(mid(1060)), hexc(mid(1310)), hexc(edge(1520))],
        'bar': [hexc(a[1548:1556, 300:640].reshape(-1, 3).mean(axis=0)), hexc(a[1650:1660, 300:640].reshape(-1, 3).mean(axis=0))],
        'barLine': hexc(a[1531:1534, 400:540].reshape(-1, 3).mean(axis=0)),
    }
    keep = DIM.get(tier)
    if keep:
        shade = lambda h: hexc(dim(np.array([[int(h[k:k + 2], 16) for k in (1, 3, 5)]], float), keep)[0])
        colours[tier] = {k: [shade(x) for x in v] if isinstance(v, list) else shade(v) for k, v in colours[tier].items()}
    # The hero: the tab underline and the card's text filled with what is around them.
    ux0, ux1 = UNDERLINE[i]
    fill_rows(a, 176, 200, ux0, ux1)
    fill_rows(a, text_start(a), TEXT_END, CARD_X[0] + 6, CARD_X[1] - 6)
    if keep:
        a[HERO[0]:HERO[1]] = dim(a[HERO[0]:HERO[1]], keep, emblem=True)
    hero = Image.fromarray(a[HERO[0]:HERO[1]].clip(0, 255).astype(np.uint8), 'RGB')
    fade(hero, 10).save(os.path.join(OUT, f'{tier}-hero.webp'), 'WEBP', quality=90)
    # The rights.
    for k, (name, slug, soon) in enumerate(GRID):
        if name in GONE:
            continue
        cx, (top, bottom) = COLS[k % 3], ROWS[k // 3]
        box = (cx - CELL[0] // 2, top - CELL_TOP, cx + CELL[0] // 2, bottom + 3)
        cell = Image.new('RGBA', CELL, (0, 0, 0, 0))
        cell.alpha_composite(keyed(im.crop(box), (cx - TILE_W // 2 - box[0], top - box[1], cx + TILE_W // 2 - box[0], bottom - box[1])), (0, 0))
        if keep:
            c = np.asarray(cell).astype(float)
            cell = Image.fromarray(np.dstack([dim(c[..., :3], keep), c[..., 3]]).clip(0, 255).astype(np.uint8), 'RGBA')
        cell.save(os.path.join(OUT, f'{tier}-{slug}.webp'), 'WEBP', quality=88)

# The map the page reads.
lines = [
    '// Generated by scripts/cut-rutbe-art.py from the owners\' Rütbe design screens (gorseller/rutbe); do not edit by hand.',
    '// Each tier\'s card picture and the 20 rights\' pictures of the design\'s grid (`soon`: the picture carries the design\'s',
    '// "Yakında" label, so it is shown only while that right is still "Yakında"), and the colours sampled from the design.',
    '',
    'export type NobleCut = { art: number; soon: boolean };',
    'export type NobleColours = { page: string[]; bar: string[]; barLine: string };',
    '',
    '/** The cut picture aspect (width / height) of a right and of a card. */',
    f'export const NOBLE_CELL_ASPECT = {CELL[0]} / {CELL[1]};',
    f'export const NOBLE_HERO_ASPECT = 941 / {HERO[1] - HERO[0]};',
    '/** Where the card\'s inside starts and ends across the picture (its width = 1), for the text the page writes there. */',
    f'export const NOBLE_HERO_TEXT = {{ left: {CARD_X[0] / 941:.4f}, right: {1 - CARD_X[1] / 941:.4f}, bottom: {(HERO[1] - TEXT_END) / (HERO[1] - HERO[0]):.4f} }};',
    '',
    'export const NOBLE_HERO: Record<number, number> = {',
]
for i, tier in enumerate(TIERS):
    lines.append(f"  {i + 1}: require('../../../assets/rutbe/{tier}-hero.webp'),")
lines += ['};', '', 'export const NOBLE_RIGHT_ART: Record<number, Record<string, NobleCut>> = {']
for i, tier in enumerate(TIERS):
    lines.append(f'  {i + 1}: {{')
    for name, slug, soon in (g for g in GRID if g[0] not in GONE):
        lines.append(f"    {json.dumps(name, ensure_ascii=False)}: {{ art: require('../../../assets/rutbe/{tier}-{slug}.webp'), soon: {'true' if soon else 'false'} }},")
    lines.append('  },')
lines += ['};', '', 'export const NOBLE_COLOURS: Record<number, NobleColours> = {']
for i, tier in enumerate(TIERS):
    c = colours[tier]
    lines.append(f"  {i + 1}: {{ page: {json.dumps(c['page'])}, bar: {json.dumps(c['bar'])}, barLine: '{c['barLine']}' }},")
lines += ['};', '']
with open(TS, 'w', encoding='utf-8', newline='\n') as f:
    f.write('\n'.join(lines))
print('ok', len(os.listdir(OUT)), 'files')
