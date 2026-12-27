// The web has no camera effects, so no preview either (lib/beauty beautyAvailable is false there).
export type SelfCameraState = 'opening' | 'on' | 'denied' | 'failed';
export function SelfCamera(_: { front: boolean; onState: (s: SelfCameraState) => void }) {
  return null;
}
