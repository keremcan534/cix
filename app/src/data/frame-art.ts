// The illustrated frames' measurements (assets/frames; components/fx/frame-art draws them), as shares of the
// picture's side: `hole` is the radius of the empty centre the photo sits in, `reach` how far the picture goes from
// its centre to the side, up and down (the wings, the crown, the hanging gems). Measured from each picture's opaque
// pixels, so a seat can keep the whole picture inside its own cell (lib/seat-cell). Made by tools/frames (cerceveler
// v4, 17 Dec 2026): every hole is centred, cropped tight round the drawn part (at most 0.27 of the side), so the ring
// sits on the photo the same way on every frame.
export type FrameArtSize = { hole: number; at?: { x: number; y: number }; reach: { x: number; top: number; bottom: number } };

export const FRAME_ART_SIZES: Record<string, FrameArtSize> = {
  'fr-silver': { hole: 0.27, reach: { x: 0.401, top: 0.472, bottom: 0.425 } },
  'fr-frost': { hole: 0.2466, reach: { x: 0.372, top: 0.497, bottom: 0.39 } },
  'fr-rose': { hole: 0.2493, reach: { x: 0.369, top: 0.497, bottom: 0.383 } },
  'fr-laurel': { hole: 0.2547, reach: { x: 0.374, top: 0.494, bottom: 0.385 } },
  'fr-crown-silver': { hole: 0.2132, reach: { x: 0.329, top: 0.497, bottom: 0.436 } },
  'fr-crown-gold': { hole: 0.1863, reach: { x: 0.314, top: 0.494, bottom: 0.432 } },
  'fr-wing-rose': { hole: 0.27, reach: { x: 0.461, top: 0.434, bottom: 0.419 } },
  'fr-wing-coral': { hole: 0.226, reach: { x: 0.345, top: 0.494, bottom: 0.468 } },
  'fr-wing-sky': { hole: 0.226, reach: { x: 0.352, top: 0.497, bottom: 0.47 } },
  // The Rütbe tiers' own frames (1 Şövalye … 5 Dük): never in the Mağaza, worn by the tier (server RANK_FRAMES).
  'fr-rutbe-1': { hole: 0.27, reach: { x: 0.419, top: 0.49, bottom: 0.501 } },
  'fr-rutbe-2': { hole: 0.27, reach: { x: 0.465, top: 0.477, bottom: 0.499 } },
  'fr-rutbe-3': { hole: 0.27, reach: { x: 0.488, top: 0.492, bottom: 0.439 } },
  'fr-rutbe-4': { hole: 0.27, reach: { x: 0.499, top: 0.494, bottom: 0.49 } },
  'fr-rutbe-5': { hole: 0.2329, reach: { x: 0.465, top: 0.494, bottom: 0.459 } },
  // Doğum günü (owners, 6 Dec 2026): given for the birthday only (server/api/birthday.mjs), never in the Mağaza.
  'fr-dogum-kadin': { hole: 0.27, reach: { x: 0.416, top: 0.461, bottom: 0.352 } },
  'fr-dogum-erkek': { hole: 0.27, reach: { x: 0.474, top: 0.456, bottom: 0.454 } },
  // The code-drawn frames (components/fx/frames) as pictures, drawn from their specs (tools/frames procedural.py):
  // a new app draws these, an older one its code-drawn ring as before.
  'fr-neon': { hole: 0.27, reach: { x: 0.452, top: 0.45, bottom: 0.452 } },
  'fr-ocean': { hole: 0.27, reach: { x: 0.356, top: 0.358, bottom: 0.356 } },
  'fr-aurora': { hole: 0.27, reach: { x: 0.36, top: 0.358, bottom: 0.36 } },
  'fr-fire': { hole: 0.27, reach: { x: 0.441, top: 0.477, bottom: 0.387 } },
  'fr-gold': { hole: 0.2625, reach: { x: 0.349, top: 0.497, bottom: 0.349 } },
};
