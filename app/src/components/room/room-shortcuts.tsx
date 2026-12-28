// The room's right-side sliding icon (owners, 3 Dec 2026): first the Oda roketi while the room's rocket is on, second the
// Çiftler Sıralaması. It slides by itself every few seconds and with a finger; a tap opens what it shows. With one icon,
// or with reduced motion, it doesn't slide by itself. Over it stands the rooms' game (owners, 24 Dec 2026), for whom the
// server names one: its picture and name come from there (lib/api-games-core `inRoom`), a tap opens it over the room.
import { router } from '@/lib/router';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Image, Pressable, ScrollView, View } from 'react-native';

import { RocketShortcut } from '@/components/room/room-rocket';
import { Text } from '@/components/text';
import type { RoomGame } from '@/lib/api-games-core';
import { useCycle } from '@/lib/beat';
import type { RoomRocket } from '@/lib/room-rocket-core';
import { useSettings } from '@/store';
import { tonedSheet } from '@/theme';

const W = 54;
const EVERY_MS = 4500;
const COUPLES: number = require('../../../assets/siralama/ciftler.webp');

/** One small sway of the game's icon, then a long rest (ms). */
const SWAY_MS = 7_500;
function GameShortcut({ game, onPress }: { game: RoomGame; onPress: () => void }) {
  const { reduceMotion } = useSettings();
  const t = useCycle(SWAY_MS, !reduceMotion);
  const rotate = useMemo(() => t.interpolate({ inputRange: [0, 0.03, 0.08, 0.12, 0.15, 1], outputRange: ['0deg', '-7deg', '6deg', '-3deg', '0deg', '0deg'] }), [t]);
  // Its picture didn't come: nothing stands there, and it is asked for again a little later.
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (!lost) return;
    const again = setTimeout(() => setLost(false), 20_000);
    return () => clearTimeout(again);
  }, [lost]);
  if (lost) return null;
  return (
    <Pressable onPress={onPress} style={s.item} accessibilityRole="button" accessibilityLabel={game.name}>
      <Animated.View style={{ transform: [{ rotate }] }}>
        <Image source={{ uri: game.icon }} style={s.game} resizeMode="contain" onError={() => setLost(true)} />
      </Animated.View>
      <Text style={s.text} numberOfLines={1}>
        {game.name}
      </Text>
    </Pressable>
  );
}

type Props = { game: RoomGame | null; onGame: (g: RoomGame) => void; rocket: RoomRocket | null; onRocket: () => void; style?: object };
export function RoomShortcuts({ game, onGame, rocket, onRocket, style }: Props) {
  const { reduceMotion } = useSettings();
  const count = rocket ? 2 : 1;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const at = Math.min(index, count - 1);
  useEffect(() => {
    if (count < 2 || held || reduceMotion) return;
    const t = setTimeout(() => {
      const next = (at + 1) % count;
      scroller.current?.scrollTo({ x: next * W, animated: true });
      setIndex(next);
    }, EVERY_MS);
    return () => clearTimeout(t);
  }, [count, held, at, reduceMotion]);
  return (
    <View style={[s.box, style]}>
      {game && <GameShortcut game={game} onPress={() => onGame(game)} />}
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        nestedScrollEnabled
        style={{ width: W, flexGrow: 0 }}
        onScrollBeginDrag={() => setHeld(true)}
        onMomentumScrollEnd={(e) => {
          setIndex(Math.max(0, Math.min(count - 1, Math.round(e.nativeEvent.contentOffset.x / W))));
          setHeld(false);
        }}>
        {rocket && <RocketShortcut rocket={rocket} onPress={onRocket} />}
        <Pressable onPress={() => router.push('/iliski/siralama')} style={s.item} accessibilityRole="button" accessibilityLabel="Çiftler Sıralaması">
          <Image source={COUPLES} style={s.art} resizeMode="contain" />
          <Text style={s.text} numberOfLines={1}>
            Çiftler
          </Text>
        </Pressable>
      </ScrollView>
      {count > 1 && (
        <View style={s.dots} pointerEvents="none">
          {[0, 1].map((i) => (
            <View key={i} style={[s.dot, i === at && s.dotOn]} />
          ))}
        </View>
      )}
    </View>
  );
}

const s = tonedSheet({
  box: { width: W, alignItems: 'center', gap: 3 },
  item: { width: W, alignItems: 'center', gap: 3 },
  art: { width: 50, height: 50 },
  game: { width: 52, height: 52 },
  text: { color: '#fff', fontSize: 10, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotOn: { width: 10, backgroundColor: '#fff' },
});
