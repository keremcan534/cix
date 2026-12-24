// iPhone's swipe to delete: a row dragged to the left shows a red button at its right end, and only that button acts
// (a swipe alone never does). A tap on the open row, another row opening or a drag back closes it. On Android the
// row is drawn as it is: its own menu does the same. VoiceOver finds the button in the row's actions (swipeActions).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { Text } from '@/components/text';
import { shown } from '@/lib/i18n';
import { SWIPE_WIDTH, swipeAt, swipeOpens } from '@/lib/swipe-row-core';
import { isSideMove } from '@/lib/vip-screen';

const IOS = Platform.OS === 'ios';

/** The open row's close: one row is open at a time. */
let closeOther: (() => void) | null = null;

/** For the row's own Pressable: the swipe's button as a VoiceOver action. */
export const swipeActions = (label: string | undefined, onAction: (() => void) | undefined) =>
  IOS && label && onAction
    ? { accessibilityActions: [{ name: 'swipe', label: shown(label) }], onAccessibilityAction: (e: AccessibilityActionEvent) => e.nativeEvent.actionName === 'swipe' && onAction() }
    : undefined;

export function SwipeRow({ label, onAction, children }: { /** The red button's words; none: the row doesn't swipe. */ label?: string; onAction?: () => void; children: ReactNode }) {
  if (!IOS || !label || !onAction) return <>{children}</>;
  return (
    <Swiping label={label} onAction={onAction}>
      {children}
    </Swiping>
  );
}

function Swiping({ label, onAction, children }: { label: string; onAction: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [row] = useState(() => {
    const x = new Animated.Value(0);
    let isOpen = false;
    // Where the finger was when the row took the gesture, so the row doesn't jump there.
    let from = 0;
    const settle = (to: boolean) => {
      isOpen = to;
      setOpen(to);
      if (to) {
        if (closeOther !== close) closeOther?.();
        closeOther = close;
      } else if (closeOther === close) closeOther = null;
      Animated.spring(x, { toValue: to ? -SWIPE_WIDTH : 0, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
    };
    const close = () => settle(false);
    const pan = PanResponder.create({
      // Only a clearly sideways move, so up and down stays the list's scroll; a closed row only opens to the left.
      onMoveShouldSetPanResponderCapture: (_, g) => isSideMove(g.dx, g.dy) && (isOpen || g.dx < 0),
      onPanResponderGrant: (_, g) => {
        from = g.dx;
        x.stopAnimation();
      },
      onPanResponderMove: (_, g) => x.setValue(swipeAt(isOpen, g.dx - from)),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_, g) => settle(swipeOpens(isOpen, g.dx - from, g.vx)),
      onPanResponderTerminate: () => settle(isOpen),
    });
    return { x, close, pan };
  });
  // A row that leaves the list (deleted, scrolled away) is no longer the open one.
  const closeRef = useRef(row.close);
  useEffect(() => {
    const close = closeRef.current;
    return () => {
      if (closeOther === close) closeOther = null;
    };
  }, []);
  return (
    <View style={styles.box} {...row.pan.panHandlers}>
      <Animated.View style={{ transform: [{ translateX: row.x }] }}>
        {children}
        {open && <Pressable style={StyleSheet.absoluteFill} onPress={row.close} accessibilityLabel="Kapat" />}
        {/* Beside the row, past its right end: it comes in with the row, and the red goes on under a longer drag. */}
        <View style={styles.red}>
          <Pressable
            style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }]}
            onPress={() => {
              row.close();
              onAction();
            }}
            accessibilityElementsHidden={!open}
            accessibilityRole="button"
          >
            <Text style={styles.label} numberOfLines={2}>
              {label}
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
  red: { position: 'absolute', left: '100%', top: 0, bottom: 0, width: SWIPE_WIDTH * 3, backgroundColor: '#DC2626' },
  button: { width: SWIPE_WIDTH, flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  label: { color: '#fff', fontWeight: '700', fontSize: 14, textAlign: 'center' },
});
