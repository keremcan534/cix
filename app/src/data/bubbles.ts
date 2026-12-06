// The dressed chat bubbles (owners, 3 Dec 2026): twenty of the shop's, and one for each Rütbe tier. A bubble is a deep
// two-colour body (white words on it), a thin bright rim and an ornament on its corner (assets/balon; components/fx/
// dressed-bubble draws it). Pure, so the tests can check the words' contrast.
export type BubbleDress = { body: readonly [string, string]; rim: string; art: string };

/** The shop's: COSMETICS id (data/catalog) → its dress. Price, days and name are the catalogue's. */
export const SHOP_BUBBLES: Record<string, BubbleDress> = {
  'bb-kiraz': { body: ['#A33A6B', '#7A2450'], rim: '#FFC1DA', art: 'kiraz' },
  'bb-nota': { body: ['#0B6B73', '#0A4A66'], rim: '#6FF0F0', art: 'nota' },
  'bb-okyanus': { body: ['#0B5C8F', '#083A6B'], rim: '#7FD6FF', art: 'okyanus' },
  'bb-kedi': { body: ['#9A4A12', '#6E2F0B'], rim: '#FFC48A', art: 'kedi' },
  'bb-panda': { body: ['#37474F', '#1E2A30'], rim: '#E8F0F2', art: 'panda' },
  'bb-ayicik': { body: ['#7A4522', '#4F2A14'], rim: '#F3C69A', art: 'ayicik' },
  'bb-gul': { body: ['#A3163F', '#6B0B2B'], rim: '#FF9DB5', art: 'gul' },
  'bb-kelebek': { body: ['#4B3AA8', '#2E2475'], rim: '#C6B5FF', art: 'kelebek' },
  'bb-ay': { body: ['#24345F', '#141F3F'], rim: '#D7E3FF', art: 'ay' },
  'bb-buz': { body: ['#1C6E96', '#114466'], rim: '#C9F1FF', art: 'buz' },
  'bb-lotus': { body: ['#A12C74', '#5E1C55'], rim: '#FFB3E0', art: 'lotus' },
  'bb-fiyonk': { body: ['#7C5A6B', '#523845'], rim: '#FFE9F3', art: 'fiyonk' },
  'bb-alev': { body: ['#A8330B', '#6E1807'], rim: '#FFB066', art: 'alev' },
  'bb-gezegen': { body: ['#3B2E7E', '#1D1650'], rim: '#B9A6FF', art: 'gezegen' },
  'bb-simsek': { body: ['#243A8F', '#3A1D78'], rim: '#6FE8FF', art: 'simsek' },
  'bb-tavus': { body: ['#0B6157', '#0C3F63'], rim: '#5FE3C8', art: 'tavus' },
  'bb-melek': { body: ['#6B5A38', '#43371F'], rim: '#FFF0C9', art: 'melek' },
  'bb-elmas': { body: ['#0F5A9C', '#0B3570'], rim: '#BFEAFF', art: 'elmas' },
  'bb-anka': { body: ['#A34708', '#6B1F0A'], rim: '#FFD071', art: 'anka' },
  'bb-aslan': { body: ['#80560F', '#4F3206'], rim: '#FFE08A', art: 'aslan' },
  // Doğum günü (given, never sold): pink and lilac for women, navy and gold for men.
  'bb-dogum-kadin': { body: ['#B83B7E', '#7E2A8C'], rim: '#FFC6E3', art: 'dogum-kadin' },
  'bb-dogum-erkek': { body: ['#1E3A8A', '#0F2557'], rim: '#F6D27A', art: 'dogum-erkek' },
};

/** The Rütbe tiers' own (1 Şövalye … 5 Dük): not sold; worn with the tier (RANK_CHAT_BUBBLE). */
export const RANK_BUBBLES: Record<number, BubbleDress> = {
  1: { body: ['#4B5A70', '#2F3A4B'], rim: '#D5DEEA', art: 'rutbe-1' },
  2: { body: ['#0F766E', '#0B4F4A'], rim: '#F2B8A0', art: 'rutbe-2' },
  3: { body: ['#1D4ED8', '#1E3A8A'], rim: '#F4CF7A', art: 'rutbe-3' },
  4: { body: ['#BE185D', '#831843'], rim: '#F4C6FF', art: 'rutbe-4' },
  5: { body: ['#9A4A08', '#5E2A06'], rim: '#FFE08A', art: 'rutbe-5' },
};
