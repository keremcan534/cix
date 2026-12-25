// iPhone's row swipes (owners, 24 and 26 Dec 2026, as in WhatsApp there): a row dragged to the left shows its buttons at
// its right end (Diğer, Sil), one dragged to the right those at its left end (Okundu, Sabitle). Only a button acts, a
// swipe alone never does. A tap on the open row, another row opening or a drag back closes it. On Android the row is
// drawn as it is: there a long press opens its menu, which iPhone rows don't have (`ROWS_SWIPE`). VoiceOver finds the
// buttons in the row's actions (swipeActions).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { Text } from '@/components/text';
import { shown } from '@/lib/i18n';
import { swipeAt, swipeRest, swipeWidth } from '@/lib/swipe-row-core';
import { isSideMove } from '@/lib/vip-screen';

/** iPhone: rows are swiped. Elsewhere their menu opens with a long press. */
export const ROWS_SWIPE = Platform.OS === 'ios';

export type SwipeButton = {
  /** Its word: one or two short ones. */
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Red takes something away, green is about reading, grey is the rest. */
  tone: 'red' | 'green' | 'grey';
  onPress: () => void;
};
const TONE = { red: '#DC2626', green: '#1E8E5A', grey: '#6B7280' } as const;
const NONE: readonly SwipeButton[] = [];

/** For the row's own Pressable: its buttons as VoiceOver actions. */
export const swipeActions = (...sides: (readonly SwipeButton[] | undefined)[]) => {
  const all = ROWS_SWIPE ? sides.flatMap((s) => s ?? NONE) : NONE;
  if (!all.length) return undefined;
  return {
    accessibilityActions: all.map((b) => ({ name: b.label, label: shown(b.label) })),
    onAccessibilityAction: (e: AccessibilityActionEvent) => all.find((b) => b.label === e.nativeEvent.actionName)?.onPress(),
  };
};

type Sides = {
  /** At the row's right end, seen by dragging it to the left. The last one is at the screen's edge. */
  trailing?: readonly SwipeButton[];
  /** At its left end, seen by dragging it to the right. The first one is at the screen's edge. */
  leading?: readonly SwipeButton[];
};

export function SwipeRow({ trailing = NONE, leading = NONE, children }: Sides & { children: ReactNode }) {
  if (!ROWS_SWIPE || (!trailing.length && !leading.length)) return <>{children}</>;
  return (
    <Swiping trailing={trailing} leading={leading}>
      {children}
    </Swiping>
  );
}

/** The open row's close: one row is open at a time. */
let closeOther: (() => void) | null = null;

/** One row's gesture: made once, it reads the latest widths. */
class RowDrag {
  readonly x = new Animated.Value(0);
  /** Where the row rests: 0 closed. */
  private rest = 0;
  // Where the finger was when the row took the gesture, so the row doesn't jump there.
  private from = 0;
  private lead = 0;
  private trail = 0;
  private onRest?: (rest: number) => void;

  set(lead: number, trail: number, onRest: (rest: number) => void) {
    this.lead = lead;
    this.trail = trail;
    this.onRest = onRest;
    // Its buttons changed while they were out (a chat read elsewhere): it closes.
    if ((this.rest > 0 && this.rest !== lead) || (this.rest < 0 && this.rest !== -trail)) this.close();
  }

  private settle(to: number) {
    this.rest = to;
    this.onRest?.(to);
    if (to) {
      if (closeOther !== this.close) closeOther?.();
      closeOther = this.close;
    } else this.forget();
    Animated.spring(this.x, { toValue: to, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
  }

  readonly close = () => this.settle(0);

  /** A row that leaves the list (deleted, scrolled away) is no longer the open one. */
  readonly forget = () => {
    if (closeOther === this.close) closeOther = null;
  };

  readonly pan = PanResponder.create({
    // Only a clearly sideways move, so up and down stays the list's scroll; a closed row only opens to a side with buttons.
    onMoveShouldSetPanResponderCapture: (_, g) => isSideMove(g.dx, g.dy) && (this.rest !== 0 || (g.dx < 0 ? this.trail : this.lead) > 0),
    onPanResponderGrant: (_, g) => {
      this.from = g.dx;
      this.x.stopAnimation();
    },
    onPanResponderMove: (_, g) => this.x.setValue(swipeAt(this.rest, g.dx - this.from, this.lead, this.trail)),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => this.settle(swipeRest(this.rest, g.dx - this.from, g.vx, this.lead, this.trail)),
    onPanResponderTerminate: () => this.settle(this.rest),
  });
}

function Swiping({ trailing, leading, children }: Required<Sides> & { children: ReactNode }) {
  const [rest, setRest] = useState(0);
  const [row] = useState(() => new RowDrag());
  const lead = swipeWidth(leading);
  const trail = swipeWidth(trailing);
  useEffect(() => row.set(lead, trail, setRest), [row, lead, trail]);
  useEffect(() => row.forget, [row]);
  const button = (b: SwipeButton, out: boolean) => (
    <Pressable
      key={b.label}
      style={({ pressed }) => [styles.button, { width: swipeWidth([b]), backgroundColor: TONE[b.tone] }, pressed && { opacity: 0.7 }]}
      onPress={() => {
        row.close();
        b.onPress();
      }}
      accessibilityElementsHidden={!out}
      accessibilityRole="button"
    >
      {b.icon && <Ionicons name={b.icon} size={20} color="#fff" />}
      <Text style={[styles.label, !!b.icon && styles.small]} numberOfLines={2}>
        {b.label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.box} {...row.pan.panHandlers}>
      <Animated.View style={{ transform: [{ translateX: row.x }] }}>
        {children}
        {rest !== 0 && <Pressable style={StyleSheet.absoluteFill} onPress={row.close} accessibilityLabel="Kapat" />}
        {/* Beside the row, past its ends: they come in with it, and the outer one's colour goes on under a longer drag. */}
        {trail > 0 && <View style={[styles.side, { left: '100%', width: trail * 2, backgroundColor: TONE[trailing[trailing.length - 1].tone] }]}>{trailing.map((b) => button(b, rest < 0))}</View>}
        {lead > 0 && <View style={[styles.side, styles.leading, { right: '100%', width: lead * 2, backgroundColor: TONE[leading[0].tone] }]}>{leading.map((b) => button(b, rest > 0))}</View>}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
  side: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row' },
  leading: { justifyContent: 'flex-end' },
  button: { alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 6 },
  label: { color: '#fff', fontWeight: '700', fontSize: 14, textAlign: 'center' },
  small: { fontSize: 11.5, lineHeight: 14 },
});
