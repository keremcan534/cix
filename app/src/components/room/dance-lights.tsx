// The web build's stand-in for Dans Pisti's lights (dance-lights.native.tsx): Skia on the web would need its own engine
// loaded first, so the browser keeps the floor's gradient and this draws nothing.
import type { DanceLightsProps } from '@/components/room/dance-look';

export function DanceLights(_: DanceLightsProps) {
  return null;
}
