// Aile's look (docs/AILE_SISTEMI_PLAN.md, the screens in docs/aile-tasarim): the emblem's picture (the app's own 3B
// icons) and the shield's colors, by the ids the server keeps (server/api/family-rules.mjs FAMILY_EMBLEMS,
// FAMILY_COLORS; app/tests/server-catalog.test.ts keeps both lists the same).
import type { ImageSourcePropType } from 'react-native';
import { raw } from '@/lib/i18n';

export const FAMILY_EMBLEMS: { id: string; name: string; image: ImageSourcePropType }[] = [
  { id: 'cadir', name: 'Çadır', image: require('../../assets/icons/tent.png') },
  { id: 'tac', name: 'Taç', image: require('../../assets/icons/crown.png') },
  { id: 'kupa', name: 'Kupa', image: require('../../assets/icons/trophy.png') },
  { id: 'kilic', name: 'Kılıçlar', image: require('../../assets/icons/swords.png') },
  { id: 'kalp', name: 'Kalp', image: require('../../assets/icons/heart.png') },
  { id: 'mikrofon', name: 'Mikrofon', image: require('../../assets/icons/mic.png') },
  { id: 'sohbet', name: 'Sohbet', image: require('../../assets/icons/chat.png') },
  { id: 'simsek', name: 'Şimşek', image: require('../../assets/icons/bolt.png') },
  { id: 'elmas', name: 'Elmas', image: require('../../assets/icons/diamond.png') },
  { id: 'hediye', name: 'Hediye', image: require('../../assets/icons/gift.png') },
  { id: 'grup', name: 'Topluluk', image: require('../../assets/icons/group.png') },
  { id: 'yildiz', name: 'Yıldız', image: require('../../assets/art/rozet-haftanin-yildizi.webp') },
];
/**
 * Rütbe armaları (server family-rules.mjs RANK_FAMILY_EMBLEMS; the Rütbe right RANK_FAMILY_EMBLEM): drawn in code
 * (scripts/rutbe-arma.py), each from a Rütbe tier. Anyone sees a family's one; only the server says who may pick one.
 */
export const RANK_FAMILY_EMBLEMS: { id: string; name: string; minTier: number; image: ImageSourcePropType }[] = [
  { id: 'rutbekalkan', name: 'Şövalye Kalkanı', minTier: 1, image: require('../../assets/icons/rutbe-arma-kalkan.png') },
  { id: 'rutbegul', name: 'Vikont Gülü', minTier: 2, image: require('../../assets/icons/rutbe-arma-gul.png') },
  { id: 'rutbekale', name: 'Kont Kalesi', minTier: 3, image: require('../../assets/icons/rutbe-arma-kale.png') },
  { id: 'rutbeyildiz', name: 'Markiz Yıldızı', minTier: 4, image: require('../../assets/icons/rutbe-arma-yildiz.png') },
  { id: 'rutbetac', name: 'Dük Tacı', minTier: 5, image: require('../../assets/icons/rutbe-arma-tac.png') },
  { id: 'rutbegunes', name: 'Dük Güneşi', minTier: 5, image: require('../../assets/icons/rutbe-arma-gunes.png') },
];
/** The shield's fill, light to dark (a gold rim goes round every one). */
export const FAMILY_COLORS: { id: string; name: string; colors: readonly [string, string] }[] = [
  { id: 'turkuaz', name: 'Turkuaz', colors: ['#3FD3C2', '#0B5E57'] },
  { id: 'pembe', name: 'Pembe', colors: ['#FF7DB5', '#9C1857'] },
  { id: 'mavi', name: 'Mavi', colors: ['#6BB8F0', '#173F78'] },
  { id: 'turuncu', name: 'Turuncu', colors: ['#FFA36B', '#9A3412'] },
  { id: 'yesil', name: 'Yeşil', colors: ['#6EE7A0', '#14532D'] },
  { id: 'altin', name: 'Altın', colors: ['#FFD27A', '#9A6408'] },
  { id: 'kirmizi', name: 'Kırmızı', colors: ['#F87171', '#7F1D1D'] },
  { id: 'gece', name: 'Gece', colors: ['#60A5FA', '#0B1B3F'] },
];
/** An emblem by id, ordinary or Rütbe arması; one this app doesn't know draws its first (as older apps do). */
export const emblemOf = (id: string | undefined) => FAMILY_EMBLEMS.find((e) => e.id === id) ?? RANK_FAMILY_EMBLEMS.find((e) => e.id === id) ?? FAMILY_EMBLEMS[0];
export const colorOf = (id: string | undefined) => FAMILY_COLORS.find((c) => c.id === id) ?? FAMILY_COLORS[0];

/** The first categories (the panel may change them: the server's list wins, GET /api/family/found-check). */
export const FAMILY_CATEGORIES = raw(['Sohbet ve arkadaşlık', 'Eğlence', 'Oyun', 'Müzik', 'Kültür ve sanat', 'Rekabet', 'Sosyal dayanışma', 'Karma']);
