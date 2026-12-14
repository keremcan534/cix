// One photo over the whole screen (a moment's photo, a chat's photo message, the private album), shown whole and at
// the full size it was stored at (never cropped). Two fingers enlarge it, one finger moves an enlarged photo, a double
// tap enlarges it there and back, and a tap, a downward swipe, the close button or the phone's back button end it.
// The arithmetic is lib/photo-zoom.ts.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Image, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backdropFade, clampOffset, containSize, doubleTap, pinch, swipeCloses, type Offset, type Size } from '@/lib/photo-zoom';
import { useSettings } from '@/store';

export function PhotoViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  return (
    <Modal visible={!!uri} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {uri && <ZoomPhoto key={uri} uri={uri} onClose={onClose} />}
    </Modal>
  );
}

/** Two taps closer than this (ms, dp) are a double tap; a single tap waits as long before it closes the photo. */
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_DP = 40;
/** A touch that moved less than this (dp) is a tap. */
const TAP_SLOP = 8;

type Touch = { pageX: number; pageY: number };
type ZoomState = { scale: number; offset: Offset };

function touchesOf(e: GestureResponderEvent): Touch[] {
  const t = e.nativeEvent.touches;
  // A mouse on the web build sends no touch list.
  if (t && t.length) return Array.from(t);
  return [{ pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY }];
}

/** The photo's zoom, move and close gestures; its sizes come from the screen (setSizes). */
class Zoom {
  readonly scale = new Animated.Value(1);
  readonly tx = new Animated.Value(0);
  readonly ty = new Animated.Value(0);
  readonly fade = new Animated.Value(1);
  private cur: ZoomState = { scale: 1, offset: { x: 0, y: 0 } };
  private drawn: Size = { width: 0, height: 0 };
  private box: Size = { width: 0, height: 0 };
  private reduceMotion = false;
  private mode: 'none' | 'pan' | 'pinch' = 'none';
  private startTouch: Offset = { x: 0, y: 0 };
  private startDist = 1;
  private startFocal: Offset = { x: 0, y: 0 };
  private start: ZoomState = { scale: 1, offset: { x: 0, y: 0 } };
  private moved = false;
  private pinched = false;
  private lastTap: { at: number; x: number; y: number } | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private onClose: () => void) {}

  setSizes(drawn: Size, box: Size, reduceMotion: boolean, onClose: () => void) {
    this.drawn = drawn;
    this.box = box;
    this.reduceMotion = reduceMotion;
    this.onClose = onClose;
  }

  stop() {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  private fromCentre(t: Touch): Offset {
    return { x: t.pageX - this.box.width / 2, y: t.pageY - this.box.height / 2 };
  }

  private show(next: ZoomState, animate: boolean) {
    this.cur = next;
    if (animate && !this.reduceMotion) {
      Animated.parallel([
        Animated.timing(this.scale, { toValue: next.scale, duration: 200, useNativeDriver: false }),
        Animated.timing(this.tx, { toValue: next.offset.x, duration: 200, useNativeDriver: false }),
        Animated.timing(this.ty, { toValue: next.offset.y, duration: 200, useNativeDriver: false }),
      ]).start();
    } else {
      this.scale.setValue(next.scale);
      this.tx.setValue(next.offset.x);
      this.ty.setValue(next.offset.y);
    }
  }

  private begin(touches: Touch[]) {
    this.start = { scale: this.cur.scale, offset: { ...this.cur.offset } };
    if (touches.length >= 2) {
      const [a, b] = touches;
      this.mode = 'pinch';
      this.pinched = true;
      this.startDist = Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY));
      this.startFocal = this.fromCentre({ pageX: (a.pageX + b.pageX) / 2, pageY: (a.pageY + b.pageY) / 2 });
    } else {
      this.mode = 'pan';
      this.startTouch = { x: touches[0].pageX, y: touches[0].pageY };
    }
  }

  private move(touches: Touch[]) {
    if (touches.length >= 2) {
      if (this.mode !== 'pinch') this.begin(touches);
      const [p, q] = touches;
      const ratio = Math.hypot(p.pageX - q.pageX, p.pageY - q.pageY) / this.startDist;
      const focal = this.fromCentre({ pageX: (p.pageX + q.pageX) / 2, pageY: (p.pageY + q.pageY) / 2 });
      this.moved = true;
      this.show(pinch(this.start, ratio, this.startFocal, focal, this.drawn, this.box), false);
      return;
    }
    // One finger left after a pinch: it carries on moving the photo from where it is.
    if (this.mode !== 'pan') this.begin(touches);
    const dx = touches[0].pageX - this.startTouch.x;
    const dy = touches[0].pageY - this.startTouch.y;
    if (Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) this.moved = true;
    if (this.start.scale > 1.01) {
      const o = this.start.offset;
      this.show({ scale: this.start.scale, offset: clampOffset({ x: o.x + dx, y: o.y + dy }, this.start.scale, this.drawn, this.box) }, false);
    } else if (!this.pinched) {
      // An unenlarged photo follows a vertical drag away, its backdrop fading.
      this.ty.setValue(dy);
      this.fade.setValue(backdropFade(dy, this.box.height));
    }
  }

  private release(t: Touch, dy: number, vy: number) {
    const wasPinch = this.pinched;
    this.mode = 'none';
    if (this.cur.scale <= 1.01 && !wasPinch && this.moved) {
      if (swipeCloses(this.cur.scale, dy, vy)) return this.onClose();
      Animated.parallel([
        Animated.spring(this.ty, { toValue: 0, useNativeDriver: false }),
        Animated.timing(this.fade, { toValue: 1, duration: 150, useNativeDriver: false }),
      ]).start();
      return;
    }
    if (wasPinch && this.cur.scale <= 1.01) this.show({ scale: 1, offset: { x: 0, y: 0 } }, true);
    if (this.moved || wasPinch) return;
    // A tap: a second one soon after at about the same place enlarges or restores; a lone one on an unenlarged photo closes it.
    const now = Date.now();
    const prev = this.lastTap;
    if (prev && now - prev.at < DOUBLE_TAP_MS && Math.hypot(t.pageX - prev.x, t.pageY - prev.y) < DOUBLE_TAP_DP) {
      this.lastTap = null;
      this.stop();
      this.show(doubleTap(this.cur.scale, this.fromCentre(t), this.drawn, this.box), true);
      return;
    }
    this.lastTap = { at: now, x: t.pageX, y: t.pageY };
    if (this.cur.scale <= 1.01) {
      this.stop();
      this.closeTimer = setTimeout(() => this.onClose(), DOUBLE_TAP_MS);
    }
  }

  readonly pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      this.moved = false;
      this.pinched = false;
      this.begin(touchesOf(e));
    },
    onPanResponderMove: (e) => this.move(touchesOf(e)),
    onPanResponderRelease: (e, g) => this.release({ pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY }, g.dy, g.vy),
  });
}

function ZoomPhoto({ uri, onClose }: { uri: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { reduceMotion } = useSettings();
  const win = useWindowDimensions();
  const [photo, setPhoto] = useState<Size | null>(null);
  const [loaded, setLoaded] = useState(false);
  const box: Size = { width: win.width, height: win.height };
  const drawn = photo ? containSize(photo, box) : box;
  const [z] = useState(() => new Zoom(onClose));

  useEffect(() => {
    z.setSizes(drawn, box, reduceMotion, onClose);
  });
  useEffect(() => () => z.stop(), [z]);

  // The stored photo's own size, so the zoom knows where its edges are (the load event carries it on some platforms only).
  useEffect(() => {
    let on = true;
    Image.getSize(
      uri,
      (width, height) => {
        if (on) setPhoto({ width, height });
      },
      () => {},
    );
    return () => {
      on = false;
    };
  }, [uri]);

  return (
    <View style={s.root}>
      <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, { opacity: z.fade }]} />
      {!loaded && <ActivityIndicator style={StyleSheet.absoluteFill} color="#fff" />}
      <View style={s.stage} {...z.pan.panHandlers} accessibilityLabel="Fotoğraf. Kapatmak için dokunun, büyütmek için iki kez dokunun.">
        <Animated.View style={{ transform: [{ translateX: z.tx }, { translateY: z.ty }, { scale: z.scale }] }}>
          <Image
            source={{ uri }}
            style={{ width: drawn.width, height: drawn.height }}
            resizeMode="contain"
            onLoad={(ev) => {
              const src = ev.nativeEvent?.source;
              if (src && src.width > 0 && src.height > 0) setPhoto((p) => p ?? { width: src.width, height: src.height });
            }}
            onLoadEnd={() => setLoaded(true)}
            accessibilityIgnoresInvertColors
          />
        </Animated.View>
      </View>
      <Pressable onPress={onClose} hitSlop={10} style={[s.close, { top: insets.top + 10 }]} accessibilityRole="button" accessibilityLabel="Fotoğrafı kapat">
        <Ionicons name="close" size={26} color="#fff" />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: '#000' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  close: { position: 'absolute', right: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
});
