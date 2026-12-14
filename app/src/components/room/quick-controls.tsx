// Hızlı kontroller: what the room's settings button in its top bar opens for the owner and the room's staff. A short
// panel that comes down from the top of the screen (owners, 29 Nov 2026: "yukarıdan aşağı inecek, çok büyük
// olmayacak") with round controls in the app's own colors: the switches show their state on the icon, the rest open
// the room's sheets. "Tüm ayarlar" opens the full settings page.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sheetClosed } from '@/lib/closed-sheet';
import { Text } from '@/components/text';
import { EdgeLight, PressableScale } from '@/components/fx/surface';
import { SCRIM, colors, fonts, semantic, tonedSheet } from '@/theme';
import { afterSheet } from '@/lib/sheet-gap';

export type QuickControl = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** The control's own color (its light and icon). */
  hue: string;
  /** A switch: its state on the icon (on: lit, a green tick; off: dim, a grey cross). */
  on?: boolean;
  /** A short line under the label (a switch's state, a count). */
  hint?: string;
  /** Working: the tap is ignored and the icon dims. */
  busy?: boolean;
  onPress: () => void;
  /** Leaves the panel open after the tap (a switch); otherwise the panel closes and the control opens its own. */
  stay?: boolean;
};

const PANEL = '#141A33';
/** How far above the screen the panel starts before it comes down. */
const DROP = 360;

export function QuickControlsSheet({ visible, onClose, controls, title = 'Hızlı kontroller' }: { visible: boolean; onClose: () => void; controls: QuickControl[]; title?: string }) {
  const { top } = useSafeAreaInsets();
  const [y] = useState(() => new Animated.Value(-DROP));
  useEffect(() => {
    if (!visible) return;
    y.setValue(-DROP);
    Animated.timing(y, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, y]);
  if (sheetClosed(visible)) return null;
  return (
    // The veil fades in; the panel itself comes down from the top edge.
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
      <Animated.View style={[styles.wrap, { transform: [{ translateY: y }] }]}>
        <LinearGradient colors={[PANEL, '#2A1F4D']} locations={[0.45, 1]} style={[styles.panel, { paddingTop: top + 10 }]}>
          <EdgeLight inset={40} strength={0.35} />
          <View style={styles.head}>
            <Ionicons name="flash" size={16} color={colors.gold} />
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Kapat">
              <Ionicons name="chevron-up" size={20} color="#C9D1E6" />
            </Pressable>
          </View>
          <View style={styles.grid}>
            {controls.map((c) => {
              const lit = c.on !== false;
              const press = () => {
                if (c.busy) return;
                if (c.stay) return c.onPress();
                onClose();
                afterSheet(c.onPress);
              };
              return (
                <View key={c.key} style={styles.cellBox}>
                  <PressableScale
                    style={styles.cell}
                    onPress={press}
                    accessibilityRole={c.on === undefined ? 'button' : 'switch'}
                    accessibilityState={c.on === undefined ? { busy: c.busy } : { checked: c.on, busy: c.busy }}
                    accessibilityLabel={c.hint ? `${c.label}, ${c.hint}` : c.label}
                  >
                    <View style={c.busy ? { opacity: 0.5 } : undefined}>
                      <View style={[styles.round, { borderColor: lit ? `${c.hue}66` : 'rgba(255,255,255,0.12)' }, lit && { boxShadow: `0 0 14px ${c.hue}40` }]}>
                        <LinearGradient colors={lit ? [`${c.hue}40`, `${c.hue}10`] : ['rgba(255,255,255,0.08)', 'rgba(255,255,255,0.02)']} style={StyleSheet.absoluteFill} />
                        <Ionicons name={c.icon} size={24} color={lit ? c.hue : '#8A93AE'} />
                      </View>
                      {c.on !== undefined && (
                        <View style={[styles.state, { backgroundColor: c.on ? colors.green : '#555C70' }]}>
                          <Ionicons name={c.on ? 'checkmark' : 'close'} size={11} color={c.on ? semantic.successInk : '#fff'} />
                        </View>
                      )}
                    </View>
                    <Text style={styles.label} numberOfLines={2} maxFontSizeMultiplier={1.2}>
                      {c.label}
                    </Text>
                    {c.hint ? (
                      <Text style={[styles.hint, c.on && { color: colors.green }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                        {c.hint}
                      </Text>
                    ) : null}
                  </PressableScale>
                </View>
              );
            })}
          </View>
          <View style={styles.handle} />
        </LinearGradient>
      </Animated.View>
    </Modal>
  );
}

const styles = tonedSheet({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: SCRIM },
  wrap: { position: 'absolute', top: 0, left: 0, right: 0 },
  panel: {
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    paddingHorizontal: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
    overflow: 'hidden',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 10, marginBottom: 2 },
  title: { flex: 1, color: '#fff', fontFamily: fonts.display, fontSize: 18, lineHeight: 24 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', marginRight: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  // PressableScale styles its inner view, so the grid width sits on a plain wrapper.
  cellBox: { width: '25%' },
  cell: { alignItems: 'center', gap: 6, paddingVertical: 10 },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  state: { position: 'absolute', right: -2, bottom: -2, width: 19, height: 19, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: PANEL },
  label: { color: '#E6ECF7', fontSize: 12, lineHeight: 15, textAlign: 'center', maxWidth: 84 },
  hint: { color: colors.textDim, fontSize: 10.5, lineHeight: 13, marginTop: -4 },
  // The pull bar at the bottom edge: the panel came from above and goes back up.
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', marginTop: 4 },
});
