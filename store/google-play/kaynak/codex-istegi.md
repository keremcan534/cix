You are designing the Google Play store listing graphics for "Similar Club", an 18+ social voice-room app for Turkey
(people meet in live voice rooms, take a mic seat, chat, send animated gifts, form families). Work only inside the
current folder (`store/google-play`). Write all final files to this folder; keep helper scripts in `kaynak/`.

## Inputs (in `kaynak/`)

- `marka/ikon-1024.png`: the app's real icon (1024×1024, dark navy background, turquoise + coral glass figures forming
  a heart). This is the brand mark. Do not redraw or alter it.
- `marka/ikon-on-plan.png`: the same mark on a transparent background (for placing on other backgrounds).
- `marka/logo.png`: older cut-out with a rough halo; prefer `ikon-on-plan.png`.
- `ekranlar/ham-1..6-*.png`: REAL screenshots of the app (1080×1920 each): 1 voice room (Yeni Arkadaşlar), 2 a
  person's profile, 3 Hemen Tanış (voice matching), 4 Aileler (families list), 5 gift panel in a room, 6 karaoke room.
- `fontlar/`: Plus Jakarta Sans (the app's font; OFL licence) 500/700/800.

## Deliverables (exact sizes; verify with Pillow at the end and print sizes + modes)

1. `ikon-512.png`: 512×512, 32-bit PNG **without transparency** (RGB or RGBA fully opaque). Downscale
   `marka/ikon-1024.png` with a high-quality filter. No rounded corners, no drop shadow (Play adds them).
2. `one-cikan-gorsel-1024x500.png`: 1024×500 feature graphic, no transparency. Brand mark on the left or centre-left,
   the name "Similar Club" and a short Turkish line such as "Benzer insanlarla sesli odalarda buluş". Keep the central
   area clear of tiny text (Play may overlay a play button); key content inside the safe middle ~ 924×400.
3. `ekran-1-sesli-odalar.png` … `ekran-6-karaoke.png`: six 1080×1920 promo frames. Each: a background in the app's
   colours, a short bold Turkish headline (2 lines max, ≥ 64 px) and an optional one-line subtitle at the top, and the
   matching REAL screenshot below, scaled down (~ 78–82 % width) inside a simple rounded phone frame with a soft
   shadow. The screenshot pixels must stay as they are (no repainting, no invented UI). Suggested headlines:
   1 "Sesli odalarda buluş" / "Mikrofona çık, sohbete katıl"
   2 "Sana benzeyenleri keşfet" / "İlgi alanların, profilin, anların"
   3 "Hemen Tanış" / "Yeni biriyle sesli tanış"
   4 "Aileni kur" / "Arkadaşlarınla bir topluluk ol"
   5 "Sevdiğin sesi destekle" / "Animasyonlu hediyeler"
   6 "Müzik ve karaoke odaları" / "Birlikte dinle, birlikte söyle"
   Turkish characters (ş, ğ, ı, İ, ü, ö, ç) must render correctly; use the fonts in `fontlar/`.

## Look

- Colours: night navy `#080F1E` / `#16253C`, turquoise `#13D9DF`, coral `#FF6576`, and the app's current pink room
  theme (`#E8358C`-ish magenta, soft pink cards) seen in the screenshots. Glowing, warm, social, modern; matches the
  icon's turquoise-coral glass glow. Consistent style across all six frames (same layout, headline position, frame).
- You MAY use your image generation for abstract decorative background art only (soft light, bokeh, glow waves,
  sound-wave lines, a stage-light feel). Generated art must contain NO people, faces, text, logos, phones, UI,
  coins, cards, dice, slot machines, roulette, casino or money imagery.

## Store rules (strict)

- No gambling or chance imagery or words: no "kazan", "şans", "çark", "jackpot", "ikramiye", "bedava jeton", "para",
  "nakit", "777", coins piles, dice, cards. No competitor app names. No "en iyi", "1 numara". No real people's photos.
- Text only in Turkish.

When done, print a short list of the files with their sizes and modes, and describe the design in 3 sentences.
