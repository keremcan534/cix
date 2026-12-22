// The small settings button at the corner of the Ludo and Fiske boards: a card floats in with two bars, the music and the game's
// sounds, each as loud as its bar on this phone (lib/table-sound). What they change is heard while the finger is on them.
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/fx/surface';
import { GOLD } from '@/components/tables/art';
import { useTableFx } from '@/components/tables/kit';
import { Text } from '@/components/text';
import { tapHaptic } from '@/lib/haptics';
import { playTable, setTableLevel, useTableLevel, type Levels, type TableSound } from '@/lib/table-sound';

const OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** `children`: what stands beside the button, over the board. `height` of that row; `sound`: heard when the game's bar is let go; `onRules`: opens how the game is played. */
export const LudoSounds = memo(function LudoSounds({ children, height = 40, sound = 'dice', onRules }: { children?: ReactNode; height?: number; sound?: TableSound; onRules?: () => void }) {
  const { still } = useTableFx();
  const [open, setOpen] = useState(false);
  const [v] = useState(() => new Animated.Value(0));
  const float = (toValue: number, then?: () => void) => Animated.timing(v, { toValue, duration: still ? 0 : toValue ? 220 : 130, easing: OUT, useNativeDriver: true }).start(then);
  const toggle = () => {
    tapHaptic();
    if (open) return float(0, () => setOpen(false));
    setOpen(true);
    float(1);
  };
  return (
    <View pointerEvents="box-none" style={[s.row, { height }]}>
      {children}
      {open && <Pressable style={s.away} onPress={toggle} accessibilityRole="button" accessibilityLabel="Kapat" />}
      <PressableScale onPress={toggle} accessibilityRole="button" accessibilityLabel={onRules ? 'Oyun ayarı' : 'Ses ayarı'} accessibilityState={{ expanded: open }} hitSlop={6} style={[s.gear, open && s.gearOn]}>
        <Ionicons name="settings-sharp" size={17} color={open ? GOLD.ink : GOLD.light} />
      </PressableScale>
      {open && (
        <Animated.View style={[s.card, { top: height + 4, opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>
          <Bar which="music" label="Müzik" sound={sound} on="musical-notes" off="musical-notes-outline" />
          <Bar which="game" label="Oyun sesi" sound={sound} on="volume-high" off="volume-mute" />
          {onRules && (
            <Pressable onPress={() => (toggle(), onRules())} accessibilityRole="button" style={s.rules}>
              <Ionicons name="book-outline" size={18} color={GOLD.light} />
              <Text style={s.rulesText}>Nasıl oynanır ve kurallar</Text>
              <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.5)" />
            </Pressable>
          )}
        </Animated.View>
      )}
    </View>
  );
});

const near = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 100) / 100;
/** One bar, 0–1: drag or tap along it. */
function Bar({ which, label, sound, on, off }: { which: keyof Levels; label: string; sound: TableSound; on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap }) {
  const v = useTableLevel(which);
  const width = useRef(1);
  // Where the finger came down, along the bar and on the screen; a move is read from the screen.
  const start = useRef({ x: 0, page: 0 });
  const last = useRef(v);
  const set = (x: number, keep: boolean) => {
    last.current = near(x);
    setTableLevel(which, last.current, keep);
  };
  const drag = (pageX: number) => set((start.current.x + pageX - start.current.page) / width.current, false);
  const end = () => {
    set(last.current, true);
    if (which === 'game') playTable(sound);
  };
  return (
    <View style={s.bar}>
      <Ionicons name={v > 0 ? on : off} size={18} color={v > 0 ? GOLD.light : 'rgba(255,255,255,0.45)'} />
      <Text style={s.label} numberOfLines={1}>
        {label}
      </Text>
      <View
        style={s.slide}
        onLayout={(e) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          start.current = { x: e.nativeEvent.locationX, page: e.nativeEvent.pageX };
          drag(e.nativeEvent.pageX);
        }}
        onResponderMove={(e) => drag(e.nativeEvent.pageX)}
        onResponderRelease={end}
        onResponderTerminate={end}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => set(v + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1), true)}
      >
        <View style={s.track} pointerEvents="none">
          <View style={[s.full, { width: `${v * 100}%` }]} />
        </View>
        <View style={[s.knob, { left: `${v * 100}%` }]} pointerEvents="none" />
      </View>
    </View>
  );
}

const KNOB = 20;
const s = StyleSheet.create({
  // Over the board: the card opens onto it.
  row: { zIndex: 10, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 4 },
  away: { position: 'absolute', left: -40, right: -40, top: -400, height: 1600 },
  gear: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,4,8,0.72)', borderWidth: 1.2, borderColor: 'rgba(242,199,110,0.6)' },
  gearOn: { backgroundColor: GOLD.base, borderColor: GOLD.light },
  card: { position: 'absolute', right: 2, width: 268, gap: 4, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, transformOrigin: 'top right', backgroundColor: 'rgba(20,8,14,0.96)', borderWidth: 1.2, borderColor: 'rgba(242,199,110,0.6)', boxShadow: '0 12px 30px rgba(0,0,0,0.6)' },
  bar: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 9 },
  rules: { height: 46, flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 4, borderTopWidth: 1, borderTopColor: 'rgba(242,199,110,0.22)' },
  rulesText: { flex: 1, color: '#FFF4DC', fontSize: 13, lineHeight: 17, fontWeight: '700' },
  label: { width: 70, color: '#FFF4DC', fontSize: 13, lineHeight: 17, fontWeight: '700' },
  slide: { flex: 1, height: 44, justifyContent: 'center', marginRight: KNOB / 2 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.18)' },
  full: { height: 6, backgroundColor: GOLD.base },
  knob: { position: 'absolute', width: KNOB, height: KNOB, borderRadius: KNOB / 2, marginLeft: -KNOB / 2, backgroundColor: '#FFF4DC', boxShadow: '0 1px 5px rgba(0,0,0,0.6)' },
});
