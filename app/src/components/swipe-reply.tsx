// iPhone's swipe to answer (owners, 26 Dec 2026, as in WhatsApp there): a message dragged to the right goes a little with
// the finger, an arrow comes in at its left, and letting go past it answers the message. A long press still opens the
// message's menu there, as it does in iPhone's own Messages. On Android the message is drawn as it is.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

import { ROWS_SWIPE } from '@/components/swipe-row';
import { tapHaptic } from '@/lib/haptics';
import { REPLY_AT, replyAt } from '@/lib/swipe-row-core';
import { isSideMove } from '@/lib/vip-screen';
import { useTheme } from '@/theme';

/** `onReply`: undefined for a message that can't be answered; it then doesn't move. */
export function SwipeReply({ onReply, children }: { onReply?: () => void; children: ReactNode }) {
  if (!ROWS_SWIPE || !onReply) return <>{children}</>;
  return <Replying onReply={onReply}>{children}</Replying>;
}

/** One message's gesture: made once, it calls the latest handler. */
class ReplyDrag {
  readonly x = new Animated.Value(0);
  private from = 0;
  private armed = false;
  private onReply?: () => void;
  set(onReply: () => void) {
    this.onReply = onReply;
  }
  private back() {
    Animated.spring(this.x, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
  }
  readonly pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => g.dx > 0 && isSideMove(g.dx, g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_, g) => {
      this.from = g.dx;
      this.armed = false;
      this.x.stopAnimation();
    },
    onPanResponderMove: (_, g) => {
      const dx = g.dx - this.from;
      this.x.setValue(replyAt(dx));
      // One tick where letting go starts to answer.
      if (dx >= REPLY_AT !== this.armed) {
        this.armed = !this.armed;
        if (this.armed) tapHaptic();
      }
    },
    onPanResponderRelease: () => {
      this.back();
      if (this.armed) this.onReply?.();
    },
    onPanResponderTerminate: () => this.back(),
  });
}

function Replying({ onReply, children }: { onReply: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const [drag] = useState(() => new ReplyDrag());
  useEffect(() => drag.set(onReply));
  const shownAt = drag.x.interpolate({ inputRange: [0, REPLY_AT * 0.4, REPLY_AT], outputRange: [0, 0, 1], extrapolate: 'clamp' });
  return (
    <View {...drag.pan.panHandlers}>
      <Animated.View style={[styles.arrow, { opacity: shownAt, transform: [{ scale: shownAt }] }]} pointerEvents="none">
        <Ionicons name="arrow-undo" size={18} color={colors.textDim} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: drag.x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  arrow: { position: 'absolute', left: 8, top: 0, bottom: 0, justifyContent: 'center' },
});
