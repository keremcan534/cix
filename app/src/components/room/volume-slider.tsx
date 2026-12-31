// The room's volume slider (the music sheet, Telefon sesi).
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { makeStyles } from '@/theme';

const THUMB = 18;

const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;

/** A horizontal slider, 0–1: drag or tap along it; the value is set when the finger lifts. */
export function VolumeSlider({ value, onChange, label = 'Bu telefonda müziğin sesi' }: { value: number; onChange: (v: number) => void; label?: string }) {
  const s = useStyles();
  const [drag, setDrag] = useState<number | null>(null);
  const width = useRef(1);
  // Where the finger came down: along the slider and on the screen; a move is read from the screen.
  const start = useRef({ x: 0, page: 0 });
  const last = useRef(value);
  const to = (pageX: number) => {
    last.current = clamp((start.current.x + pageX - start.current.page) / width.current);
    setDrag(last.current);
  };
  const end = () => {
    onChange(last.current);
    setDrag(null);
  };
  const v = drag ?? value;
  return (
    <View
      style={s.slider}
      hitSlop={{ top: 8, bottom: 8 }}
      onLayout={(e) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        start.current = { x: e.nativeEvent.locationX, page: e.nativeEvent.pageX };
        to(e.nativeEvent.pageX);
      }}
      onResponderMove={(e) => to(e.nativeEvent.pageX)}
      onResponderRelease={end}
      onResponderTerminate={end}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(clamp(value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1)))}
    >
      <View style={s.sliderTrack} pointerEvents="none">
        <View style={[s.sliderFill, { width: `${v * 100}%` }]} />
      </View>
      <View style={[s.sliderThumb, { left: `${v * 100}%` }]} pointerEvents="none" />
    </View>
  );
}

const useStyles = makeStyles(({ colors, ink }) => ({
  slider: { flex: 1, height: 28, justifyContent: 'center' },
  sliderTrack: { height: 4, borderRadius: 2, backgroundColor: ink(0.12), overflow: 'hidden' },
  sliderFill: { height: 4, backgroundColor: colors.textDim },
  sliderThumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, marginLeft: -THUMB / 2, backgroundColor: colors.text, boxShadow: '0 1px 4px rgba(0,0,0,0.4)' },
}));
