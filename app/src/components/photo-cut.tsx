// Framing a photo that must have a shape (a profile photo, a cover, a room's picture): one finger moves it, two enlarge
// it, and what shows in the frame is kept. The phone's own crop screen comes only with its own gallery, so a photo picked
// in our grid is framed here. The arithmetic is lib/photo-grid (cutOf) and lib/photo-zoom.
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Image, PanResponder, View, type GestureResponderEvent } from 'react-native';

import type { PhotoAsset } from '@/components/photo-picker';
import { Text } from '@/components/text';
import { Button } from '@/components/ui';
import { coverSize, cutOf } from '@/lib/photo-grid';
import { clampOffset, pinch, type Offset, type Size } from '@/lib/photo-zoom';
import { makeStyles } from '@/theme';

type Zoomed = { scale: number; offset: Offset };
type Finger = { pageX: number; pageY: number };
const REST: Zoomed = { scale: 1, offset: { x: 0, y: 0 } };

const fingers = (e: GestureResponderEvent): Finger[] => {
  const t = e.nativeEvent.touches;
  return t?.length ? Array.from(t) : [{ pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY }];
};

/** The photo's place under the fingers; the frame and its centre come from the screen. */
class Framing {
  readonly scale = new Animated.Value(1);
  readonly x = new Animated.Value(0);
  readonly y = new Animated.Value(0);
  now: Zoomed = REST;
  private drawn: Size = { width: 1, height: 1 };
  private frame: Size = { width: 1, height: 1 };
  private centre: Offset = { x: 0, y: 0 };
  private start: Zoomed = REST;
  private count = 0;
  private from: Offset = { x: 0, y: 0 };
  private apart = 1;

  setSizes(drawn: Size, frame: Size) {
    this.drawn = drawn;
    this.frame = frame;
  }

  setCentre(centre: Offset) {
    this.centre = centre;
  }

  private mid(t: Finger[]): Offset {
    const two = t.length > 1 ? [t[0], t[1]] : [t[0], t[0]];
    return { x: (two[0].pageX + two[1].pageX) / 2 - this.centre.x, y: (two[0].pageY + two[1].pageY) / 2 - this.centre.y };
  }

  private spread = (t: Finger[]) => (t.length > 1 ? Math.max(1, Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY)) : 1);

  private begin(t: Finger[]) {
    this.count = Math.min(2, t.length);
    this.start = this.now;
    this.from = this.mid(t);
    this.apart = this.spread(t);
  }

  private move(t: Finger[]) {
    // A finger came or went: the rest go on from where the photo is.
    if (Math.min(2, t.length) !== this.count) return this.begin(t);
    const at = this.mid(t);
    if (this.count > 1) this.show(pinch(this.start, this.spread(t) / this.apart, this.from, at, this.drawn, this.frame));
    else {
      const o = this.start.offset;
      this.show({ scale: this.start.scale, offset: clampOffset({ x: o.x + at.x - this.from.x, y: o.y + at.y - this.from.y }, this.start.scale, this.drawn, this.frame) });
    }
  }

  show(next: Zoomed) {
    this.now = next;
    this.scale.setValue(next.scale);
    this.x.setValue(next.offset.x);
    this.y.setValue(next.offset.y);
  }

  readonly pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => this.begin(fingers(e)),
    onPanResponderMove: (e) => this.move(fingers(e)),
  });
}

export function PhotoCut({ photo, aspect, quality, onBack, onDone, onFail }: { photo: PhotoAsset; aspect: [number, number]; quality: number; onBack: () => void; onDone: (cut: PhotoAsset) => void; onFail: () => void }) {
  const s = useStyles();
  const [room, setRoom] = useState<Size | null>(null);
  const [saving, setSaving] = useState(false);
  const [f] = useState(() => new Framing());
  const box = useRef<ComponentRef<typeof View>>(null);
  const shape = aspect[0] / aspect[1];
  const width = room ? Math.min(room.width, room.height * shape) : 0;
  const frame: Size = { width, height: width / shape };
  const drawn = width > 0 ? coverSize(photo, frame) : frame;
  useEffect(() => {
    f.setSizes(drawn, frame);
  });
  const place = () => box.current?.measureInWindow((x, y, w, h) => f.setCentre({ x: x + w / 2, y: y + h / 2 }));

  const save = async () => {
    if (saving || !room) return;
    setSaving(true);
    try {
      const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
      const ref = await ImageManipulator.manipulate(photo.uri).crop(cutOf(photo, frame, f.now.scale, f.now.offset)).renderAsync();
      const out = await ref.saveAsync({ compress: quality, format: SaveFormat.JPEG });
      onDone({ uri: out.uri, width: out.width, height: out.height, mimeType: 'image/jpeg', type: 'image' });
    } catch {
      onFail();
    }
  };

  return (
    <View style={s.root}>
      <View style={s.stage} onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {width > 0 && (
          <View ref={box} onLayout={place} style={[s.frame, frame]} {...f.pan.panHandlers} accessibilityLabel="Fotoğrafı kaydır, iki parmağınla büyüt">
            <Animated.View pointerEvents="none" style={{ transform: [{ translateX: f.x }, { translateY: f.y }, { scale: f.scale }] }}>
              <Image source={{ uri: photo.uri }} style={drawn} resizeMode="cover" resizeMethod="resize" accessibilityIgnoresInvertColors />
            </Animated.View>
          </View>
        )}
      </View>
      <Text style={s.hint}>Fotoğrafı kaydır, iki parmağınla büyüt</Text>
      <View style={s.buttons}>
        <Button title="Geri" variant="tonal" onPress={onBack} disabled={saving} style={{ flex: 1 }} />
        <Button title="Kullan" onPress={() => void save()} disabled={saving} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, paddingHorizontal: 16, paddingBottom: 8, gap: 10 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  frame: { overflow: 'hidden', borderRadius: 12, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' },
  hint: { color: colors.textDim, fontSize: 12, textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 10 },
}));
