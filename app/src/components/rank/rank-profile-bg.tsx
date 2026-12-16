// Özel profil arka planı (the owners' Rütbe şartnamesi §19; made whole 16 Dec 2026): the tier's own picture behind the
// profile's top (app/assets/rank/profil-rutbe-N.webp: night blue with the tier's ornaments, richer toward Dük), fading
// into the page under the name. Behind everything, never catching a tap. The server says whether it shows
// (rank.profileBg: their tier opens it and they didn't turn it off).
import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View } from 'react-native';

const PICTURES: Record<number, number> = {
  1: require('../../../assets/rank/profil-rutbe-1.webp'),
  2: require('../../../assets/rank/profil-rutbe-2.webp'),
  3: require('../../../assets/rank/profil-rutbe-3.webp'),
  4: require('../../../assets/rank/profil-rutbe-4.webp'),
  5: require('../../../assets/rank/profil-rutbe-5.webp'),
};

export function RankProfileBackground({ tier, page }: { tier: number; page: string }) {
  const pic = PICTURES[Math.floor(Number(tier) || 0)];
  if (!pic) return null;
  return (
    <View style={s.fill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={pic} style={s.fill} resizeMode="cover" />
      <LinearGradient colors={['transparent', page]} start={{ x: 0, y: 0.55 }} end={{ x: 0, y: 1 }} style={s.fill} />
    </View>
  );
}

const s = StyleSheet.create({ fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } });
