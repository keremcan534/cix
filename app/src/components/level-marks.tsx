// The two levels' small marks, drawn before the level number on every Cömertlik and Yankı badge (the room's person
// card, the profile, Ben, the lists, the level screen): Cömertlik's 💎, Yankı's sound wave. The owners, 17 Dec 2026:
// a Yankı badge showed its number alone beside "💎 4", and the two read as one level that didn't add up.
import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';

import type { LevelKind } from '@/lib/level-link';

/** Yankı's mark: three rounded sound-wave bars, the echo of their voice (and of the gifts sent to it). */
export function EchoMark({ size, color = '#fff' }: { size: number; color?: string }) {
  const bar = Math.max(2, Math.round(size * 0.22));
  const gap = Math.max(1, Math.round(size * 0.12));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: size, gap }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      {ECHO_BARS.map((h, i) => (
        <View key={i} style={{ width: bar, height: Math.max(bar, Math.round(size * h)), borderRadius: bar / 2, backgroundColor: color }} />
      ))}
    </View>
  );
}
/** The bars' heights over the mark's: low, high, middle. */
const ECHO_BARS = [0.5, 1, 0.72];

/** A level's mark, `size` points tall: 💎 for Cömertlik, the sound wave for Yankı. Decoration: the badge carries the label. */
export function LevelMark({ kind, size, color = '#fff' }: { kind: LevelKind; size: number; color?: string }) {
  if (kind === 'charm') return <EchoMark size={size} color={color} />;
  return <Ionicons name="diamond" size={size} color={color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}
