# Çerçeve üreticisi (cerceveler v4)

Every avatar frame comes out of one coded pipeline instead of being edited picture by picture:
the spec goes in (the painted picture, its moving version if any, motif, tier, palette, speed),
the app-ready files come out.

```
python tools/frames/specs_from_export.py export.psv old/ > specs.json   # live catalog → specs
python tools/frames/cerceve.py build specs.json out/ [--only sf107] [--jobs 8]
python tools/frames/preview.py inventory.json out/ previews/ [--video]
```

Needs Python 3 with Pillow (WebP), numpy and scipy, and ffmpeg for the preview videos.

## What it does to every frame

1. **Same geometry.** The ring's inner line is fitted as a circle (`geometry.ring_circle`: the first
   solid pixel at 360 angles, inward points dropped as ornaments hanging over the photo). The
   picture is moved so the hole's centre is the middle (`at` is always (0.5, 0.5), which an
   older app that ignores `at` also draws right) and cropped tight round the ornament, the hole
   at most `HOLE` (0.27) of the side.
   In the app the photo is always the hole's size, so the ring sits on the face the same way
   on every frame.
2. **The face stays clear.** Inside the hole only what is drawn in at least 80% of the frames
   stays (an ornament the artist hung over the edge). Anything else is cleared, with a soft edge:
   a spark, a bolt, or a beast's head that covered the face for part of the loop. When the moving
   version covers the face most of the time, the painted still picture gives the ring.
3. **Its own animation is kept, a fake one is not.** A frame that already moves keeps its frames
   and timing. One that didn't gets a 3 s loop. A "motion" that only turns the whole picture left
   and right (owners, 17 Dec 2026: "resmi sağa sola eğmek hareketlendirme demek değil") is
   dropped with `"sway": true`: the painted still gets the light instead. `sallanma.py` lists
   the candidates (the drawn width changes while the height stays); check them by eye, as
   flapping wings widen a picture too.
4. **Light, only on the frame** (owners, 17 Dec 2026). A sweep runs round the ring once a loop,
   on the metal's relief and catching its fine pattern, with a thin bright arc on the ring's
   inner line. Gems and glowing eyes light up in turn, and small sparks come and go. Nothing is
   drawn past the frame's own pixels or inside the hole. A halo and particles in the air (`air:
   true`) are off by default.
5. **Small files.** Animated WebP at 448 px and 15 frames a second. The quality steps down until
   the file is under 1.45 MB. The still PNG is 640 px.

Tier (how much light) comes from the price and VIP level unless the spec says otherwise. The
motif is picked from the name and is only used with `air`.

## Redrawn pictures (Codex)

Weak still designs are redrawn with the local Codex CLI (image generation) and then go through
the same pipeline. The brief asks for 1024 px, a transparent background, the ring's centre in the
middle, the centre clear to radius 300, no text, and gems/patterns on the ring for the light to
catch. In the spec, `still` points at the new picture, `motion` is left out, and `notes` says it
was redrawn.

## Outputs

`out/<id>/still.png`, `motion.webp`, `meta.json` (`hole`, `at`, `reach`, sizes, notes). A spec
with `"out": "app"` also writes `still.webp` and `sheet.webp`, the app's own sheet layout
(`components/fx/frame-art` SHEET: 26 frames, 288 px, 6 to a row, 85 ms) for `app/assets/frames`.

`"procedural": {...}` draws a frame from the spec alone, without a picture (`procedural.py`:
metal, neon, iridescent or flame band, gems, crown). The app's code-drawn frames use it.

## Putting them live (owner approval first)

Shop frames (`sf…`): in Yönetim › Mağaza, the same item is updated in place, never added again
(see memory `shop-frames-v3`). Upload `still.png` and `motion.webp` as shop pictures, then
`POST /api/admin/shop/update {id, art, motion, hole, holeX: 0.5, holeY: 0.5}`. The server
measures the reach again. Price, days and the shelf stay as they are.
