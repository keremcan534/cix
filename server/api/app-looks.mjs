// How the app itself draws its own chat bubbles and voice waves (app src/data/bubbles.ts and catalog.ts, components/
// room/voice-wave.tsx): Yönetim › Mağaza starts an app's item's form from them (owners, 25 Dec 2026), so changing one
// starts from what people see now. The panel only: phones draw their own. Kept in step by app/tests/server-catalog.
// A dressed bubble also has an ornament on its corner; it is the app's drawing, so a new look has it only as a picture.
const white = '#FFFFFF';
const bubble = (a, b) => Object.freeze({ colors: Object.freeze([a, b]), text: white });
const wave = (style, ...colors) => Object.freeze({ style, colors: Object.freeze(colors) });

export const APP_LOOKS = Object.freeze({
  'bb-candy': bubble('#F472B6', '#FB7185'),
  'bb-galaxy': bubble('#312E81', '#7C3AED'),
  'bb-gold': bubble('#B45309', '#F59E0B'),
  'bb-kiraz': bubble('#A33A6B', '#7A2450'),
  'bb-nota': bubble('#0B6B73', '#0A4A66'),
  'bb-okyanus': bubble('#0B5C8F', '#083A6B'),
  'bb-kedi': bubble('#9A4A12', '#6E2F0B'),
  'bb-panda': bubble('#37474F', '#1E2A30'),
  'bb-ayicik': bubble('#7A4522', '#4F2A14'),
  'bb-gul': bubble('#A3163F', '#6B0B2B'),
  'bb-kelebek': bubble('#4B3AA8', '#2E2475'),
  'bb-ay': bubble('#24345F', '#141F3F'),
  'bb-buz': bubble('#1C6E96', '#114466'),
  'bb-lotus': bubble('#A12C74', '#5E1C55'),
  'bb-fiyonk': bubble('#7C5A6B', '#523845'),
  'bb-alev': bubble('#A8330B', '#6E1807'),
  'bb-gezegen': bubble('#3B2E7E', '#1D1650'),
  'bb-simsek': bubble('#243A8F', '#3A1D78'),
  'bb-tavus': bubble('#0B6157', '#0C3F63'),
  'bb-melek': bubble('#6B5A38', '#43371F'),
  'bb-elmas': bubble('#0F5A9C', '#0B3570'),
  'bb-anka': bubble('#A34708', '#6B1F0A'),
  'bb-aslan': bubble('#80560F', '#4F3206'),
  'bb-dogum-kadin': bubble('#B83B7E', '#7E2A8C'),
  'bb-dogum-erkek': bubble('#1E3A8A', '#0F2557'),
  // Parıltı's ring is the speaker's own colour in the app; pink stands for it here.
  'wv-sparkle': wave('sparkle', '#FF5FA2', white),
  'wv-flame': wave('double', '#FF8A3D', '#FF3B30'),
  'wv-rainbow': wave('spin', '#FF3B30', '#FFD60A', '#13D9DF', '#3D9BFF'),
  'wv-gold': wave('ripple', '#F6BD60'),
});
