"""Frame the edited phone screenshots into 1080x1920 Play promo images (light style).

Run: python store/google-play/kaynak/cercevele.py   (needs Pillow)
Inputs: kaynak/ekranlar/tel-*.png (edited phone screenshots), kaynak/yuzler (generated faces),
kaynak/sanat (the app's own stickers and gift art), kaynak/fontlar (Plus Jakarta Sans).
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

K = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(K)
FONT_FILES = {500: 'PlusJakartaSans_500Medium', 700: 'PlusJakartaSans_700Bold', 800: 'PlusJakartaSans_800ExtraBold'}


def font(size, weight=800):
    return ImageFont.truetype(os.path.join(K, 'fontlar', FONT_FILES[weight] + '.ttf'), size)


def art(name):
    return Image.open(os.path.join(K, 'sanat', name + '.png')).convert('RGBA')


def face(name):
    return Image.open(os.path.join(K, 'yuzler', name + '.jpg')).convert('RGB')


def blob(img, cx, cy, r, rgba):
    lay = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(lay).ellipse((cx - r, cy - r, cx + r, cy + r), fill=rgba)
    img.alpha_composite(lay.filter(ImageFilter.GaussianBlur(r * 0.45)))


def star(d, x, y, r, col=(23, 22, 39)):
    pts = [(x, y - r), (x + r * .22, y - r * .22), (x + r, y), (x + r * .22, y + r * .22), (x, y + r),
           (x - r * .22, y + r * .22), (x - r, y), (x - r * .22, y - r * .22)]
    d.polygon(pts, fill=col)


def background(w, h):
    im = Image.new('RGBA', (w, h), (252, 250, 255, 255))
    blob(im, -w * .05, h * .30, w * .42, (248, 150, 220, 150))
    blob(im, w * 1.05, h * .62, w * .42, (190, 160, 245, 150))
    blob(im, w * .95, -h * .02, w * .35, (241, 169, 228, 110))
    blob(im, -w * .1, h * .95, w * .38, (137, 232, 230, 95))
    d = ImageDraw.Draw(im)
    for k in range(2):
        pts = [(x, h * (.16 + .05 * k) + math.sin(x / 140 + k) * 26) for x in range(-20, w + 20, 8)]
        d.line(pts, fill=(216, 182, 232, 255), width=2)
    return im


def watermark(im):
    lay = Image.new('L', im.size, 0)
    ImageDraw.Draw(lay).text((-34, -70), 'SIMILAR', font=font(230, 800), fill=255)
    edge = lay.filter(ImageFilter.FIND_EDGES).point(lambda v: 255 if v > 60 else 0).filter(ImageFilter.MaxFilter(3))
    im.paste(Image.new('RGBA', im.size, (214, 208, 226, 255)), (0, 0), edge)


def shadowed(im, piece, x, y, blur=16, alpha=90):
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0))
    blk = Image.new('RGBA', piece.size, (120, 40, 110, 255))
    blk.putalpha(piece.getchannel('A').point(lambda v: v * alpha // 255))
    sh.paste(blk, (x, y + 10), blk)
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(blur)))
    im.alpha_composite(piece, (x, y))


def round_mask(w, h, r):
    m = Image.new('L', (w * 4, h * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w * 4 - 1, h * 4 - 1), r * 4, fill=255)
    return m.resize((w, h), Image.LANCZOS)


def bubble(im, photo, cx, cy, d):
    s = min(photo.size)
    c = s / 1.12
    mx, my = photo.size[0] / 2, photo.size[1] / 2 - s * .03
    f = photo.crop((int(mx - c / 2), int(my - c / 2), int(mx + c / 2), int(my + c / 2))).resize((d, d), Image.LANCZOS)
    ring = 9
    piece = Image.new('RGBA', (d + 2 * ring, d + 2 * ring), (0, 0, 0, 0))
    piece.paste(Image.new('RGBA', piece.size, (255, 255, 255, 255)), (0, 0), round_mask(*piece.size, piece.size[0] // 2))
    piece.paste(f, (ring, ring), round_mask(d, d, d // 2))
    shadowed(im, piece, int(cx - piece.size[0] / 2), int(cy - piece.size[1] / 2))


def sticker(im, name, cx, cy, size):
    a = art(name)
    a.thumbnail((size, size), Image.LANCZOS)
    shadowed(im, a, int(cx - a.size[0] / 2), int(cy - a.size[1] / 2), 12, 70)


def chip(im, text, x, y):
    f = font(34, 800)
    tw = ImageDraw.Draw(im).textlength(text, font=f)
    piece = Image.new('RGBA', (int(tw + 60), 70), (0, 0, 0, 0))
    pd = ImageDraw.Draw(piece)
    pd.rounded_rectangle((0, 0, piece.size[0] - 1, 69), 35, fill=(255, 255, 255, 255), outline=(201, 166, 245, 255), width=3)
    pd.text((30, 50), text, font=f, fill=(150, 90, 220), anchor='ls')
    shadowed(im, piece, x, y, 10, 60)


SW = 770  # screenshot width inside the frame


def promo(shot, title, sub, decor):
    W, H = 1080, 1920
    im = background(W, H)
    watermark(im)
    d = ImageDraw.Draw(im)
    d.text((W / 2, 150), title, font=font(92, 800), fill=(16, 16, 25), anchor='ms')
    d.text((W / 2, 232), sub, font=font(44, 700), fill=(25, 24, 34), anchor='ms')
    star(d, 70, 300, 20)
    star(d, 1012, 330, 26)
    star(d, 58, 1820, 16)
    sc = Image.open(os.path.join(K, 'ekranlar', shot)).convert('RGB')
    sh = round(SW * sc.size[1] / sc.size[0])
    sc = sc.resize((SW, sh), Image.LANCZOS)
    b = 16
    x, y = (W - SW) // 2 - b, 292
    fw, fh = SW + 2 * b, sh + 2 * b
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle((x - 6, y - 6, x + fw + 6, y + fh + 6), 70, fill=(214, 140, 230, 120))
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(22)))
    grad = Image.new('RGBA', (fw, fh))
    gd = ImageDraw.Draw(grad)
    for i in range(fh):
        t = i / fh
        gd.line((0, i, fw, i), fill=(int(247 - 46 * t), int(168 - 2 * t), int(224 + 21 * t), 255))
    im.paste(grad, (x, y), round_mask(fw, fh, 60))
    im.paste(sc, (x + b, y + b), round_mask(SW, sh, 46))
    for kind, *args in decor:
        {'b': bubble, 's': sticker, 'c': chip}[kind](im, *args)
    d = ImageDraw.Draw(im)
    d.text((W - 26, 36), 'Görseller temsilidir', font=font(22, 500), fill=(150, 140, 160), anchor='rs')
    return im.convert('RGB')


SHOTS = [
    ('ekran-1-sesli-odalar', 'tel-1-oda.png', 'Sesli odalar', 'Mikrofona çık, sohbete katıl',
     [('b', 'kadin-03', 105, 640, 150), ('s', 'tepki-oda-mikrofonda', 985, 520, 170), ('c', '#Sohbet', 820, 1330),
      ('b', 'erkek-02', 970, 980, 120)]),
    ('ekran-2-benzer-insanlar', 'tel-2-ana.png', 'Benzer insanlar', 'Sana uygun birini bul',
     [('b', 'kadin-01', 975, 700, 160), ('b', 'kadin-07', 100, 1180, 140), ('s', 'tepki-ask-iki-kalp', 990, 1420, 150),
      ('c', '#Müzik', -6, 880)]),
    ('ekran-3-hediyeler', 'tel-3-hediye.png', 'Hediyeler', 'Sevdiğin sesi destekle',
     [('s', 'hediye-gul', 100, 760, 190), ('s', 'hediye-kalp', 985, 1050, 180), ('s', 'hediye-sevimli-panda', 95, 1500, 190)]),
    ('ekran-4-buyuk-hediyeler', 'tel-5-liva.png', 'Büyük hediyeler', 'Tüm odayı saran animasyonlar',
     [('b', 'kadin-05', 975, 700, 150), ('s', 'hediye-kalp', 100, 900, 170), ('s', 'tepki-ask-iki-kalp', 985, 1450, 150)]),
    ('ekran-5-canli-efektler', 'tel-6-diva.png', 'Canlı efektler', 'Hediyen tüm odada parlasın',
     [('s', 'tepki-oda-mikrofonda', 100, 1150, 170), ('b', 'kadin-10', 980, 1180, 140), ('c', '#Karaoke', -6, 1290)]),
    ('ekran-6-gorkemli-girisler', 'tel-7-taht.png', 'Görkemli girişler', 'Odaya VIP gibi gir',
     [('b', 'kadin-01', 105, 640, 150), ('s', 'tepki-kutlama-dans', 985, 1180, 160), ('b', 'erkek-01', 975, 660, 120)]),
    ('ekran-7-mesajlar', 'tel-4-mesaj.png', 'Tanışalım', 'Sohbetle buzu kır',
     [('b', 'kadin-09', 980, 640, 150), ('b', 'erkek-04', 100, 1080, 130), ('s', 'tepki-temel-gulumseme', 985, 1500, 150),
      ('s', 'tepki-ask-kalp', 80, 1620, 130)]),
]


def main():
    outs = []
    for name, shot, title, sub, decor in SHOTS:
        decor = [(k, face(a[0]), *a[1:]) if k == 'b' else (k, *a) for k, *a in decor]
        p = os.path.join(OUT, name + '.png')
        im = promo(shot, title, sub, decor)
        assert im.size == (1080, 1920) and im.mode == 'RGB'
        im.save(p, optimize=True)
        outs.append(p)
        print(os.path.basename(p), im.size, im.mode)
    sheet = Image.new('RGB', (340 + len(outs) * 300, 560), (238, 232, 244))
    sheet.paste(Image.open(os.path.join(OUT, 'ikon-512.png')).convert('RGB').resize((300, 300)), (20, 20))
    sheet.paste(Image.open(os.path.join(OUT, 'one-cikan-gorsel-1024x500.png')).convert('RGB').resize((300, 146)), (20, 340))
    for i, p in enumerate(outs):
        sheet.paste(Image.open(p).resize((280, 498), Image.LANCZOS), (340 + i * 300, 30))
    sheet.save(os.path.join(K, 'tasarim-onizleme.jpg'), quality=92)


if __name__ == '__main__':
    main()
