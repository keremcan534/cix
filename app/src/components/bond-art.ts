// Each bond kind's emblems (docs/BAGLAR.md › Seviye simgeleri): ten a kind, a richer one every two levels, plus a small
// one for what flies around them on the mics; and the kind's light there. Çift is the relationship's (kalp-heart).
import type { BondKind } from '@/data/bonds';
import { bondStage } from '@/lib/bond-link';

export type EmblemKind = Exclude<BondKind, 'cift'>;
const ART: Record<EmblemKind, readonly number[]> = {
  kardes: [
    require('../../assets/bonds/bag-kardes-1.webp'),
    require('../../assets/bonds/bag-kardes-2.webp'),
    require('../../assets/bonds/bag-kardes-3.webp'),
    require('../../assets/bonds/bag-kardes-4.webp'),
    require('../../assets/bonds/bag-kardes-5.webp'),
    require('../../assets/bonds/bag-kardes-6.webp'),
    require('../../assets/bonds/bag-kardes-7.webp'),
    require('../../assets/bonds/bag-kardes-8.webp'),
    require('../../assets/bonds/bag-kardes-9.webp'),
    require('../../assets/bonds/bag-kardes-10.webp'),
  ],
  baci: [
    require('../../assets/bonds/bag-baci-1.webp'),
    require('../../assets/bonds/bag-baci-2.webp'),
    require('../../assets/bonds/bag-baci-3.webp'),
    require('../../assets/bonds/bag-baci-4.webp'),
    require('../../assets/bonds/bag-baci-5.webp'),
    require('../../assets/bonds/bag-baci-6.webp'),
    require('../../assets/bonds/bag-baci-7.webp'),
    require('../../assets/bonds/bag-baci-8.webp'),
    require('../../assets/bonds/bag-baci-9.webp'),
    require('../../assets/bonds/bag-baci-10.webp'),
  ],
  agabey: [
    require('../../assets/bonds/bag-agabey-1.webp'),
    require('../../assets/bonds/bag-agabey-2.webp'),
    require('../../assets/bonds/bag-agabey-3.webp'),
    require('../../assets/bonds/bag-agabey-4.webp'),
    require('../../assets/bonds/bag-agabey-5.webp'),
    require('../../assets/bonds/bag-agabey-6.webp'),
    require('../../assets/bonds/bag-agabey-7.webp'),
    require('../../assets/bonds/bag-agabey-8.webp'),
    require('../../assets/bonds/bag-agabey-9.webp'),
    require('../../assets/bonds/bag-agabey-10.webp'),
  ],
  abla: [
    require('../../assets/bonds/bag-abla-1.webp'),
    require('../../assets/bonds/bag-abla-2.webp'),
    require('../../assets/bonds/bag-abla-3.webp'),
    require('../../assets/bonds/bag-abla-4.webp'),
    require('../../assets/bonds/bag-abla-5.webp'),
    require('../../assets/bonds/bag-abla-6.webp'),
    require('../../assets/bonds/bag-abla-7.webp'),
    require('../../assets/bonds/bag-abla-8.webp'),
    require('../../assets/bonds/bag-abla-9.webp'),
    require('../../assets/bonds/bag-abla-10.webp'),
  ],
  yenge: [
    require('../../assets/bonds/bag-yenge-1.webp'),
    require('../../assets/bonds/bag-yenge-2.webp'),
    require('../../assets/bonds/bag-yenge-3.webp'),
    require('../../assets/bonds/bag-yenge-4.webp'),
    require('../../assets/bonds/bag-yenge-5.webp'),
    require('../../assets/bonds/bag-yenge-6.webp'),
    require('../../assets/bonds/bag-yenge-7.webp'),
    require('../../assets/bonds/bag-yenge-8.webp'),
    require('../../assets/bonds/bag-yenge-9.webp'),
    require('../../assets/bonds/bag-yenge-10.webp'),
  ],
  enishte: [
    require('../../assets/bonds/bag-enishte-1.webp'),
    require('../../assets/bonds/bag-enishte-2.webp'),
    require('../../assets/bonds/bag-enishte-3.webp'),
    require('../../assets/bonds/bag-enishte-4.webp'),
    require('../../assets/bonds/bag-enishte-5.webp'),
    require('../../assets/bonds/bag-enishte-6.webp'),
    require('../../assets/bonds/bag-enishte-7.webp'),
    require('../../assets/bonds/bag-enishte-8.webp'),
    require('../../assets/bonds/bag-enishte-9.webp'),
    require('../../assets/bonds/bag-enishte-10.webp'),
  ],
  kanka: [
    require('../../assets/bonds/bag-kanka-1.webp'),
    require('../../assets/bonds/bag-kanka-2.webp'),
    require('../../assets/bonds/bag-kanka-3.webp'),
    require('../../assets/bonds/bag-kanka-4.webp'),
    require('../../assets/bonds/bag-kanka-5.webp'),
    require('../../assets/bonds/bag-kanka-6.webp'),
    require('../../assets/bonds/bag-kanka-7.webp'),
    require('../../assets/bonds/bag-kanka-8.webp'),
    require('../../assets/bonds/bag-kanka-9.webp'),
    require('../../assets/bonds/bag-kanka-10.webp'),
  ],
};
const MINI: Record<EmblemKind, number> = {
  kardes: require('../../assets/bonds/bag-kardes-s.webp'),
  baci: require('../../assets/bonds/bag-baci-s.webp'),
  agabey: require('../../assets/bonds/bag-agabey-s.webp'),
  abla: require('../../assets/bonds/bag-abla-s.webp'),
  yenge: require('../../assets/bonds/bag-yenge-s.webp'),
  enishte: require('../../assets/bonds/bag-enishte-s.webp'),
  kanka: require('../../assets/bonds/bag-kanka-s.webp'),
};
/** The kind's light between two people on the mics: its glow, its sparkles. */
const LIGHT: Record<EmblemKind, readonly [string, string]> = {
  kardes: ['#38D3E0', '#FFE08A'],
  baci: ['#FF8F8A', '#FFD9A0'],
  agabey: ['#5B8CFF', '#FFD978'],
  abla: ['#FF7F78', '#8FF0EA'],
  yenge: ['#FF9C86', '#FFF0DC'],
  enishte: ['#4F86FF', '#FFDE8A'],
  kanka: ['#FFB23F', '#8FEFE6'],
};

const isEmblem = (kind: BondKind): kind is EmblemKind => kind !== 'cift';
/** The app's own emblem of `kind` at `level`; null for Çift (its picture in a ring, the relationship its heart). */
export const bondEmblem = (kind: BondKind, level: number): number | null => (isEmblem(kind) ? ART[kind][bondStage(level) - 1] : null);
/** What a bond of `kind` sends around on the mics (null: Çift). */
export const bondSkin = (kind: BondKind) => (isEmblem(kind) ? { light: LIGHT[kind], mini: MINI[kind] } : null);
