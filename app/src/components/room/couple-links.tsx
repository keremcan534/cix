// Çift mikrofon bağlantısı (the owners' relationship spec §21; docs/ILISKI_SISTEMI_PLAN.md, Faz 5): when the two
// partners of a relationship sit SIDE BY SIDE on one mic row (seats 3 and 4; never 1 and 30, nor across rows: the
// owners, 30 Nov 2026), the line between their two seats is drawn in their Kalp Seviyesi's look (Lv4 a thin pink line …
// Lv10 the legendary one; from Lv7 it breathes), with their heart between them. The server says which seated people
// are such a couple (both chose "Mikrofon bağlantı efektini göster", Lv4 or more); which seats are side by side is the
// seats' own row (lib/bond-link: the classic grid's columns, a layout's rows), so the link is the seat's bond line in
// this look (components/room/room-bonds BondLine) and goes behind both frames, never over a face. "Efektleri kapat"
// leaves the plain bond line; "Animasyonları azalt" keeps it still.
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Animated } from 'react-native';

import type { SeatCouple } from '@/lib/bond-link';
import { toLocal, toServer } from '@/lib/live';
import { loadRoomCouples } from '@/lib/live/relationships';

/** Each level's colours and thickness (spec §21). */
const LOOK: Record<number, { colors: readonly [string, string, ...string[]]; h: number }> = {
  4: { colors: ['#FF8FC0', '#FF5FA2'], h: 2 },
  5: { colors: ['#FF4F6B', '#C2185B'], h: 3 },
  6: { colors: ['#BDE8FF', '#FFC4E1', '#BDE8FF'], h: 3 },
  7: { colors: ['#FFE08A', '#E7A93A', '#FFE08A'], h: 3 },
  8: { colors: ['#FFFFFF', '#9BD7FF', '#FFFFFF'], h: 3 },
  9: { colors: ['#FF8FC0', '#FFD36B', '#FF8FC0'], h: 4 },
  10: { colors: ['#FFD36B', '#FF4F8B', '#FFD36B'], h: 4 },
};
export const coupleLook = (level: number) => LOOK[Math.min(10, Math.max(4, level))];

const NONE: SeatCouple[] = [];

/** The linked couples seated now (local ids), read again when the seats change; none outside server rooms. */
export function useSeatCouples(seats: readonly (string | null)[], real: boolean): SeatCouple[] {
  const seated = useMemo(() => seats.filter((s): s is string => !!s), [seats]);
  const key = seated.join(',');
  const on = real && seated.length >= 2;
  // The answer is kept with the seats it is for: other seats show nothing until their own answer.
  const [got, setGot] = useState<{ key: string; pairs: SeatCouple[] }>({ key: '', pairs: [] });
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const ids = seated.map((s) => toServer(s)).filter((s): s is string => !!s);
    loadRoomCouples(ids)
      .then(
        (list) =>
          alive &&
          setGot({
            key,
            pairs: list.map((p) => ({ a: toLocal(p.a), b: toLocal(p.b), level: p.level })).filter((p) => seated.includes(p.a) && seated.includes(p.b)),
          }),
      )
      .catch(() => alive && setGot({ key, pairs: [] }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);
  return on && got.key === key ? got.pairs : NONE;
}

/** The link's line in its level's look (inside BondLine's box: the gap between the two faces); from Lv7 it breathes. */
export function CoupleLine({ level, still }: { level: number; still: boolean }) {
  const look = coupleLook(level);
  const breathe = level >= 7 && !still;
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!breathe) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [breathe, pulse]);
  return (
    <Animated.View style={[{ width: '100%', height: look.h }, breathe && { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }) }]}>
      <LinearGradient colors={look.colors} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ width: '100%', height: look.h, borderRadius: look.h }} />
    </Animated.View>
  );
}
