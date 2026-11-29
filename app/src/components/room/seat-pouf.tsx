// An empty or locked mic seat in any color (Koltuk rengi, data/seat-colors): three pictures of the same pouf stacked
// (components/RoomArt SEAT_LAYERS): its cushion in white, tinted with the color; its light and shade over it; its
// gold, kept as it is. So the panel can give the seats any color and each has the same folds and trim.
import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View } from 'react-native';

import { SEAT_LAYERS } from '@/components/RoomArt';

/** The Standart seat (data/seat-colors PLAIN_SEAT): a glass bubble lit from above, no cushion. */
export function SeatGlass({ size }: { size: number }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={['rgba(255,255,255,0.09)', 'rgba(255,255,255,0.02)']}
      style={{ width: size, height: size, borderRadius: size / 2, ...GLASS }}
    />
  );
}
/** The glass seat's rim and shade (components/room/parts draws the room's own the same). */
export const GLASS = {
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.08)',
  borderTopColor: 'rgba(255,255,255,0.2)',
  boxShadow: 'inset 0 -6px 12px rgba(0,0,0,0.25), 0 4px 10px rgba(0,0,0,0.25)',
} as const;

export function SeatPouf({ color, locked, size }: { color: string; locked?: boolean; size: number }) {
  const art = locked ? SEAT_LAYERS.locked : SEAT_LAYERS.empty;
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <Image source={art.color} style={[StyleSheet.absoluteFill, { width: size, height: size, tintColor: color }]} resizeMode="contain" accessibilityIgnoresInvertColors />
      <Image source={art.light} style={[StyleSheet.absoluteFill, { width: size, height: size }]} resizeMode="contain" accessibilityIgnoresInvertColors />
      <Image source={art.gold} style={[StyleSheet.absoluteFill, { width: size, height: size }]} resizeMode="contain" accessibilityIgnoresInvertColors />
    </View>
  );
}
