// The illustrated frames' measurements (assets/frames; components/fx/frame-art draws them), as shares of the
// picture's side: `hole` is the radius of the empty centre the photo sits in, `reach` how far the picture goes from
// its centre to the side, up and down (the wings, the crown, the hanging gems). Measured from each picture's opaque
// pixels, so a seat can keep the whole picture inside its own cell (lib/seat-cell).
export type FrameArtSize = { hole: number; at?: { x: number; y: number }; reach: { x: number; top: number; bottom: number } };

export const FRAME_ART_SIZES: Record<string, FrameArtSize> = {
  'fr-silver': { hole: 0.2775, reach: { x: 0.417, top: 0.489, bottom: 0.439 } },
  'fr-frost': { hole: 0.2411, reach: { x: 0.367, top: 0.489, bottom: 0.389 } },
  'fr-rose': { hole: 0.2441, reach: { x: 0.362, top: 0.489, bottom: 0.373 } },
  'fr-laurel': { hole: 0.2502, reach: { x: 0.37, top: 0.492, bottom: 0.381 } },
  'fr-crown-silver': { hole: 0.2091, reach: { x: 0.323, top: 0.492, bottom: 0.437 } },
  'fr-crown-gold': { hole: 0.1777, reach: { x: 0.303, top: 0.478, bottom: 0.431 } },
  'fr-wing-rose': { hole: 0.3021, reach: { x: 0.498, top: 0.444, bottom: 0.48 } },
  'fr-wing-coral': { hole: 0.2065, reach: { x: 0.32, top: 0.456, bottom: 0.437 } },
  // The Rütbe tiers' own frames (1 Şövalye … 5 Dük): never in the Mağaza, worn by the tier (server RANK_FRAMES).
  'fr-rutbe-1': { hole: 0.252, at: { x: 0.5, y: 0.49 }, reach: { x: 0.374, top: 0.437, bottom: 0.451 } },
  'fr-rutbe-2': { hole: 0.273, at: { x: 0.497, y: 0.49 }, reach: { x: 0.445, top: 0.471, bottom: 0.481 } },
  'fr-rutbe-3': { hole: 0.277, at: { x: 0.499, y: 0.508 }, reach: { x: 0.475, top: 0.482, bottom: 0.432 } },
  'fr-rutbe-4': { hole: 0.272, at: { x: 0.495, y: 0.501 }, reach: { x: 0.435, top: 0.479, bottom: 0.465 } },
  'fr-rutbe-5': { hole: 0.245, at: { x: 0.499, y: 0.521 }, reach: { x: 0.468, top: 0.52, bottom: 0.455 } },
  'fr-wing-sky': { hole: 0.2092, reach: { x: 0.325, top: 0.464, bottom: 0.442 } },
  // Doğum günü (owners, 6 Dec 2026): given for the birthday only (server/api/birthday.mjs), never in the Mağaza.
  'fr-dogum-kadin': { hole: 0.29, at: { x: 0.496, y: 0.523 }, reach: { x: 0.457, top: 0.509, bottom: 0.385 } },
  'fr-dogum-erkek': { hole: 0.25, at: { x: 0.491, y: 0.49 }, reach: { x: 0.436, top: 0.423, bottom: 0.418 } },
};
