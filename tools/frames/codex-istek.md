# Avatar frame redesign (SimilarClub app)

Redraw every frame listed in `liste.md`. The current (weak) version of each is in `eski/<id>.png` — keep its theme/idea, but make it look like a premium, hand-crafted shop item: rich metal (gold/silver/rose-gold as fits), cut gemstones, fine engraved patterns, depth, crisp edges. Think high-end jewellery, not clip-art.

## Hard rules (the app depends on them)
1. Output: `yeni/<id>.png`, 1024×1024, RGBA, **real transparent background** (alpha 0 outside the frame). If your image tool cannot give real transparency, draw on a flat pure #00FF00 background with no shadows/gradients on it and say so in `yeni/NOT.md`.
2. Centre of the ring = centre of the image (512, 512).
3. The middle must be **completely empty (transparent)** inside a circle of radius **300 px** — a user's photo goes there. Nothing may enter that circle: no ornament, no glow, no text.
4. The ring band itself sits between radius ~300 and ~400 px, same thickness all round. Decorations (theme symbols, gems, wings, crescents, flags…) may stick out up to radius ~500 px, mostly at the top and bottom, never into the centre.
5. All frames must have the **same ring size**, so they look consistent next to each other.
6. Put gems, eyes, engraved details and small shiny parts ON the ring/ornaments — the app later adds moving light only on those parts. No light rays, sparkles or glow floating in the air, inside or outside.
7. No text, no letters, no numbers, no logos, no watermark.
8. No real people's faces or portraits (e.g. for 10 Kasım use symbols: black ribbon, red-white flag colours, carnations). Religious days (kandil, bayram, Ramazan, Kadir): crescent, star, lantern, mosque silhouette, geometric/islamic patterns — no figures.
9. Zodiac frames (Koç, Boğa, İkizler, Yengeç, Aslan, Başak, Terazi, Akrep, Yay, Oğlak, Kova, Balık): the sign's animal/symbol as a sculpted metal ornament on top, its constellation as small gems on the band, a colour per element (fire: red-gold, earth: green-gold, air: silver-blue, water: blue-teal).

Work through the list one by one. When done, write `yeni/NOT.md` with one line per id (done / any problem).
