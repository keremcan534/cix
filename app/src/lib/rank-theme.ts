// Rütbe colours for the chat and profile rights (the owners' Rütbe şartnamesi §16, §18, §19): each tier's chat screen's
// tint (my own screen only) and its profile header's band; its message bubble is data/bubbles. Drawn in code, no
// pictures; the same tier colours as the Rütbe card (components/person-card-art RANK_CARDS) so a tier reads the same
// everywhere.
/** A tier's chat screen tint: a soft wash of its colour at the top, fading out. */
const TINTS: Record<number, readonly [string, string]> = {
  1: ['rgba(148,163,184,0.22)', 'rgba(148,163,184,0)'],
  2: ['rgba(45,212,191,0.18)', 'rgba(45,212,191,0)'],
  3: ['rgba(96,165,250,0.2)', 'rgba(96,165,250,0)'],
  4: ['rgba(244,114,182,0.18)', 'rgba(244,114,182,0)'],
  5: ['rgba(252,211,77,0.2)', 'rgba(252,211,77,0)'],
};
/** A tier's profile band behind the cover: its edge colour and a deep fill. */
const BANDS: Record<number, { edge: string; fill: readonly [string, string] }> = {
  1: { edge: '#94A3B8', fill: ['#2A3240', '#13171F'] },
  2: { edge: '#2DD4BF', fill: ['#0F3A3A', '#071D1E'] },
  3: { edge: '#60A5FA', fill: ['#13294D', '#091426'] },
  4: { edge: '#F472B6', fill: ['#43103F', '#1F081D'] },
  5: { edge: '#FCD34D', fill: ['#3D2A0C', '#1C1306'] },
};
const tierOf = (t: number | null | undefined) => Math.min(5, Math.max(0, Math.floor(Number(t) || 0)));
export const rankChatTintOf = (tier: number | null | undefined) => TINTS[tierOf(tier)] ?? null;
export const rankBandOf = (tier: number | null | undefined) => BANDS[tierOf(tier)] ?? null;
