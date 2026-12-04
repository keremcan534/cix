// The felt with its people round it, and the movements the games share: cards gathered to whoever took them, the glow
// on what may be taken now.
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View, type ViewStyle } from 'react-native';

import { Felt, FROM, Seat, seatView, useBreath, useTableFx } from '@/components/tables/kit';
import { GOLD } from '@/components/tables/art';
import { placeOf, type GameTable, type Place } from '@/lib/tables/view';

export function Stage({ t, onSit, notes, badges, lit, children }: { t: GameTable; onSit: ((seat: number) => void) | null; notes?: (string | null)[]; badges?: ReactNode[]; lit?: boolean; children?: ReactNode }) {
  const n = t.seats.length;
  return (
    <View style={s.stage}>
      <Felt game={t.game} lit={lit} />
      <View style={s.over} pointerEvents="box-none">
        {children}
      </View>
      {t.seats.map((_, i) => (
        <View key={i} pointerEvents="box-none" style={[s.seat, AT[placeOf(i, t.mySeat, n)]]}>
          <Seat v={seatView(t, i)} note={notes?.[i]} badge={badges?.[i]} onSit={onSit} />
        </View>
      ))}
    </View>
  );
}

/** Its children slide to `to` and fade (a trick or a pile taken) while `to` is set; they stand still otherwise. */
export function Gather({ to, after = 700, children, style }: { to: Place | null; after?: number; children: ReactNode; style?: ViewStyle }) {
  const { still } = useTableFx();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    v.setValue(0);
    if (!to || still) return;
    const a = Animated.timing(v, { toValue: 1, duration: 420, delay: after, easing: Easing.in(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [to, after, still, v]);
  const d = to ? FROM[to] : { x: 0, y: 0 };
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        style,
        {
          opacity: v.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.9, 0] }),
          transform: [
            { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, d.x] }) },
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, d.y] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** The gold breath round something to touch now. Fill it with the piece. */
export function Glow({ on, radius, color = GOLD.base, children }: { on: boolean; radius: number; color?: string; children: ReactNode }) {
  const { fx } = useTableFx();
  const v = useBreath(on, fx);
  return (
    <View>
      {on && <Animated.View pointerEvents="none" style={[s.glow, { borderRadius: radius + 4, borderColor: color, boxShadow: `0 0 16px 3px ${color}`, opacity: v }]} />}
      {children}
    </View>
  );
}

const AT: Record<Place, ViewStyle> = {
  bottom: { left: 0, right: 0, bottom: -8 },
  top: { left: 0, right: 0, top: 0 },
  // −8: the stage's edge is 8 from the screen's, so a 100-wide place never leaves a 360-wide screen.
  left: { left: -8, top: '38%' },
  right: { right: -8, top: '38%' },
};
const s = StyleSheet.create({
  stage: { flex: 1, minHeight: 250, paddingHorizontal: 6, paddingTop: 36, paddingBottom: 30 },
  over: { position: 'absolute', left: 6, right: 6, top: 36, bottom: 30 },
  seat: { position: 'absolute', alignItems: 'center' },
  glow: { position: 'absolute', left: -4, right: -4, top: -4, bottom: -4, borderWidth: 2 },
});
