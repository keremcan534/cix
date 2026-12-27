// The panel's slider: from 0, or from the middle for a setting that goes both ways. It moves the picture while the
// finger is on it; `onChange(value, done)` says when it was lifted.
import { useRef } from 'react';
import { View } from 'react-native';

import { tapHaptic } from '@/lib/haptics';
import { colors, tonedSheet } from '@/theme';

const THUMB = 22;

export function BeautySlider({ value, both, label, onChange }: { value: number; both?: boolean; label: string; onChange: (v: number, done: boolean) => void }) {
  const low = both ? -100 : 0;
  const width = useRef(1);
  // Where the finger came down: along the slider and on the screen; a move is read from the screen.
  const start = useRef({ x: 0, page: 0 });
  const last = useRef(value);
  const at = (pageX: number) => {
    const part = Math.min(1, Math.max(0, (start.current.x + pageX - start.current.page) / width.current));
    let v = Math.round(low + part * (100 - low));
    // The middle holds the finger a little, so 0 is easy to come back to.
    if (both && Math.abs(v) < 5) v = 0;
    if (v === last.current) return;
    if (v === 0 || v === 100 || v === low) tapHaptic();
    last.current = v;
    onChange(v, false);
  };
  const part = ((value - low) / (100 - low)) * 100;
  const step = (d: number) => onChange(Math.min(100, Math.max(low, value + d)), true);
  return (
    <View
      style={s.box}
      onLayout={(e) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        last.current = value;
        start.current = { x: e.nativeEvent.locationX, page: e.nativeEvent.pageX };
        at(e.nativeEvent.pageX);
      }}
      onResponderMove={(e) => at(e.nativeEvent.pageX)}
      onResponderRelease={() => onChange(last.current, true)}
      onResponderTerminate={() => onChange(last.current, true)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: low, max: 100, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 5 : -5)}>
      <View style={s.track} pointerEvents="none">
        <View style={[s.fill, both ? { left: `${Math.min(50, part)}%`, width: `${Math.abs(part - 50)}%` } : { left: 0, width: `${part}%` }]} />
      </View>
      {both && <View style={s.middle} pointerEvents="none" />}
      <View style={[s.thumb, { left: `${part}%` }]} pointerEvents="none" />
    </View>
  );
}

const s = tonedSheet({
  box: { flex: 1, height: 40, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.primaryText },
  middle: { position: 'absolute', left: '50%', marginLeft: -1, width: 2, height: 12, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.55)' },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, marginLeft: -THUMB / 2, backgroundColor: '#fff', borderWidth: 3, borderColor: colors.primaryText, boxShadow: '0 1px 5px rgba(0,0,0,0.45)' },
});
