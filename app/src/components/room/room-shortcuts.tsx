// The room's right-side sliding icon (owners, 3 Dec 2026): first the Oda roketi while the room's rocket is on, second the
// Çiftler Sıralaması. It slides by itself every few seconds and with a finger; a tap opens what it shows. With one icon,
// or with reduced motion, it doesn't slide by itself.
import { router } from '@/lib/router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';

import { RocketShortcut } from '@/components/room/room-rocket';
import { Text } from '@/components/text';
import type { RoomRocket } from '@/lib/room-rocket-core';
import { useSettings } from '@/store';
import { tonedSheet } from '@/theme';

const W = 54;
const EVERY_MS = 4500;
const COUPLES: number = require('../../../assets/siralama/ciftler.webp');

export function RoomShortcuts({ rocket, onRocket, style }: { rocket: RoomRocket | null; onRocket: () => void; style?: object }) {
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
  text: { color: '#fff', fontSize: 10, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotOn: { width: 10, backgroundColor: '#fff' },
});
