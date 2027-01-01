// Seviye kutlaması's banner (lib/live/room-level-news, server/api/room-celebrate.mjs): a room somewhere reached a high
// level; it shows in the banner line of the room I am in (lib/broadcast), in that level's own colour with its badge. A
// tap goes to that room (the room screen asks before leaving this one and checks bans and the room's rules).
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';

import { roomLevelArt } from '@/components/RoomArt';
import { Text } from '@/components/text';
import { NEWS_TTL_MS, shiftWinNews, type WinNews } from '@/lib/broadcast';
import type { RoomLevelNews } from '@/lib/room-level-news-core';
import { levelPalette, roomLevelTheme } from '@/lib/room-level-theme';
import { getSession } from '@/lib/room-session';
import { router } from '@/lib/router';

/** As long as a global gift's: it can be tapped. */
const HOLD_MS = 4500;

export function RoomLevelBanner({ news, item: n, top, still, onGo }: { news: WinNews; item: RoomLevelNews; top: number; still?: boolean; onGo?: () => void }) {
  const [enter] = useState(() => new Animated.Value(0));
  const [sweep] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(320);
  const id = useRef(news.id);
  const here = getSession().session?.roomId === n.room.id;
  const th = roomLevelTheme(n.level);
  const pal = levelPalette(th);
  const name = n.name || th.name;

  useEffect(() => {
    // Announced while I was outside a room: too old to show now.
    if (Date.now() - news.at > NEWS_TTL_MS) {
      shiftWinNews(id.current);
      return;
    }
    const show = Animated.sequence([
      Animated.spring(enter, { toValue: 1, friction: 7, tension: 60, useNativeDriver: true }),
      Animated.delay(HOLD_MS),
      Animated.timing(enter, { toValue: 0, duration: 280, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    const shine = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    show.start(({ finished }) => finished && shiftWinNews(id.current));
    if (!still) shine.start();
    return () => {
      show.stop();
      shine.stop();
    };
  }, [enter, sweep, still, news.at]);

  const tap = () => {
    shiftWinNews(id.current);
    if (here) return;
    onGo?.();
    router.push({ pathname: '/oda/[id]', params: { id: n.room.id } });
  };
  const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [-70, 0] });
  const scale = enter.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });
  const sweepX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-80, width + 80] });

  return (
    <View pointerEvents="box-none" style={[s.wrap, { top }]}>
      <Animated.View style={[s.shadow, { shadowColor: th.accent, opacity: enter, transform: [{ translateY }, { scale }] }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <Pressable
          onPress={tap}
          accessibilityRole="button"
          accessibilityLabel={here ? `${n.room.title} Oda Lv.${n.level} ${name} oldu` : `${n.room.title} Oda Lv.${n.level} ${name} oldu. Odaya gitmek için dokun`}
          accessibilityLiveRegion="polite">
          <LinearGradient colors={pal.card} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.card, { borderColor: th.accent }]}>
            {!still && <Animated.View style={[s.sweep, { transform: [{ translateX: sweepX }, { rotate: '18deg' }] }]} />}
            <Image source={roomLevelArt(n.level)} style={s.badge} resizeMode="contain" accessibilityIgnoresInvertColors />
            <View style={s.body}>
              <Text style={s.what} numberOfLines={1}>
                {`Oda Lv.${n.level} ${name} oldu!`}
              </Text>
              <Text style={s.title} numberOfLines={1}>
                {n.room.title}
              </Text>
            </View>
            {!here && <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />}
          </LinearGradient>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 91, paddingHorizontal: 12 },
  shadow: { maxWidth: 380, width: '100%', borderRadius: 18, shadowOpacity: 0.6, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 9 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingLeft: 7, paddingRight: 10, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  sweep: { position: 'absolute', top: -24, bottom: -24, width: 34, backgroundColor: 'rgba(255,255,255,0.18)' },
  badge: { width: 42, height: 42 },
  body: { flex: 1, minWidth: 0, gap: 1 },
  what: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  title: { color: '#E0DCE7', fontSize: 12, fontWeight: '800' },
});
