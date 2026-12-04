Revision of the store listing graphics (same folder, same rules as `kaynak/codex-istegi.md`, except where this file
says otherwise). The owner looked at the dark version and wants the look of the popular social-voice apps in the Play
store instead. Redo the six screenshots (and refresh the feature graphic to match); keep `ikon-512.png` as it is.

## Target look (described from the owner's reference images)

- **Light background**: white / very pale lilac, with large soft blurred colour blobs (pink-magenta and lilac,
  a little turquoise) peeking in from the edges, a few thin hand-drawn-looking curved lines, and black/dark-navy
  four-point sparkle stars (✦) in two or three places. Airy, bright, playful.
- **Top**: a very large outlined word "SIMILAR" (thin light-grey outline only, no fill, ~ 220 px tall, partly cropped
  off the top-left edge) behind the headline as a watermark. Then a **centred, very bold, black** headline (one short
  line, ~ 90–100 px, Plus Jakarta Sans 800) and under it a **centred bold black subtitle** (~ 44–48 px, 700).
- **Phone**: the real screenshot in a rounded phone frame whose border is a thick (~ 14–18 px) pink→lilac gradient
  (`#F7A8E0` → `#C9A6F5`), soft outer glow. Frame ~ 84 % of the width, centred, starting ~ 260 px from the top and
  running off the bottom edge (bottom of the frame may be cropped by the canvas).
- **Elements that break out of the frame** (the key part of this style): 2–4 per image, overlapping the phone's
  left/right edges, each with a white ring or soft shadow, as if they pop out of the screen. Use ONLY the app's own art
  in `kaynak/sanat/` (reaction stickers, gift art, avatar frames, hearts, sparkle). Examples: a round avatar bubble
  made of an avatar frame (`fr-*.png`) around a soft pink circle with a white person silhouette or a letter (like the
  app's initial-letter avatars), a gift (`hediye-gul`, `hediye-kalp`, `hediye-sevimli-panda`), a mic sticker
  (`tepki-oda-mikrofonda`), a pill-shaped chip with a short Turkish word ("#Müzik", "#Sohbet", "#Karaoke",
  "#Kitap", "#Yeni arkadaşlar") in lilac text on white, a speech-bubble button. Scale the 192 px stickers up only
  moderately (≤ 1.6×) so they stay sharp; the 512 px gifts can be larger.
- Consistent across all six: same watermark, headline position, frame, sparkle style. Vary which elements pop out.

## Content

1 "Sesli odalar" / "Mikrofona çık, sohbete katıl" (`ham-1`)
2 "Benzer insanlar" / "Sana uygun birini bul" (`ham-2`)
3 "Hemen Tanış" / "Buzu sesle kır" (`ham-3`)
4 "Aileni kur" / "Arkadaşlarınla bir topluluk ol" (`ham-4`)
5 "Hediyeler" / "Sevdiğin sesi destekle" (`ham-5`): include it now. It is the app's real gift panel and may be
  shown as it is (prices in the app's own coin unit are real UI). Do not add any extra coin, chest or money art around
  it; pop-out elements here: `hediye-gul`, `hediye-kalp`, `hediye-sevimli-panda`.
6 "Karaoke odaları" / "Birlikte dinle, birlikte söyle" (`ham-6`)

Files: `ekran-1-sesli-odalar.png`, `ekran-2-profil.png`, `ekran-3-hemen-tanis.png`, `ekran-4-aileler.png`,
`ekran-5-hediyeler.png`, `ekran-6-karaoke.png` (1080×1920, RGB, no alpha). Overwrite the old ones.

Feature graphic `one-cikan-gorsel-1024x500.png`: same light style: pale background with pink/lilac blobs and
sparkles, the brand mark (`marka/ikon-on-plan.png`) at left, "Similar Club" bold dark text and "Benzer insanlarla
sesli odalarda buluş", two or three of the app's stickers floating. No transparency.

## Still forbidden

- No real people's photos, no generated faces or people (the reference apps use photos of women; we must not).
- No gambling/chance/money imagery or words, no competitor names (do not write "SUGO" or any other app's name).
- The screenshot pixels inside the frame stay unchanged (only scaled). Pop-out elements may overlap the frame edge but
  must not cover more than ~ 6 % of the screenshot area and never cover text in it.

Update `kaynak/gorselleri-uret.py` so it reproduces everything (no `--include-gifts` flag needed any more), regenerate
`kaynak/tasarim-onizleme.jpg`, then print files, sizes and modes.
