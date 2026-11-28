// The web build's stand-in for the Skia voice waves (components/room/wave-skia.native.tsx): Skia on the web would need
// its own engine loaded first, so the browser draws the plain styles of components/room/voice-wave instead.
import type { Animated } from 'react-native';

import type { WaveLook } from '@/lib/shop-live-core';
import type { Band } from '@/lib/wave-motion';

export const SKIA_WAVES = false;

export type SkiaWaveProps = { look: WaveLook; side: number; band: Band; level?: Animated.Value; still?: boolean };

export function SkiaWave(_props: SkiaWaveProps) {
  return null;
}
