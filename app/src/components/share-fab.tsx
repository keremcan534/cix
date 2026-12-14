// Anlar's Paylaş button. Scrolling down leaves only its "+", so it doesn't cover a post's own buttons; scrolling up, or
// the top of the feed, brings the word back.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { LuxeFace, useLuxeRound } from '@/components/luxe-face';
import { Text } from '@/components/text';
import { pressHaptic } from '@/lib/haptics';

const HEIGHT = 48;
/** A shorter move than this (a finger's tremble, the bounce at an end) changes nothing. */
const MOVE = 8;

export function useFabCollapse() {
  const [collapsed, setCollapsed] = useState(false);
  const last = useRef(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const moved = y - last.current;
    if (y < 24) setCollapsed(false);
    else if (Math.abs(moved) < MOVE) return;
    else setCollapsed(moved > 0);
    last.current = y;
  };
  return { collapsed, onScroll };
}

export function ShareFab({ collapsed, locked, onPress }: { collapsed: boolean; locked?: boolean; onPress: () => void }) {
  const round = useLuxeRound();
  return (
    <Pressable
      style={({ pressed }) => [s.fab, collapsed ? s.round : s.wide, pressed && { transform: [{ scale: 0.97 }] }]}
      onPress={() => {
        pressHaptic();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel="Yeni an paylaş"
    >
      {({ pressed }) => (
        <>
          {collapsed ? <Image source={round} style={s.face} accessibilityIgnoresInvertColors /> : <LuxeFace name="hero" h={HEIGHT} down="heroDown" pressed={pressed} />}
          <Ionicons name={locked ? 'lock-closed' : 'add'} size={locked ? 18 : 22} color="#fff" />
          {!collapsed && <Text style={s.text}>Paylaş</Text>}
        </>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  fab: { position: 'absolute', right: 18, bottom: 22, height: HEIGHT, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  wide: { paddingHorizontal: 22 },
  round: { width: HEIGHT },
  face: { position: 'absolute', left: 0, top: 0, width: HEIGHT, height: HEIGHT },
  text: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
