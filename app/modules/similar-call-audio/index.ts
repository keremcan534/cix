// Where a 1v1 call sounds (lib/call-output): Android's order of outputs inside LiveKit's running audio session, where
// the sound is now (both phones), and the screen going dark at the ear; and the screen staying on (lib/screen-hold). iPhone's output is set through LiveKit
// (lib/webrtc-globals). Not on the web.
import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{
  /** Android only: 'ear' | 'open' | 'speaker'. */
  output?(mode: string): boolean;
  route(): string;
  darkAtEar(on: boolean): void;
  /** Since 30 Dec 2026: an older build has none. */
  keepScreen?(on: boolean): boolean;
}>('SimilarCallAudio');

export const callOutputAvailable = !!native;

export function setCallOutput(mode: 'ear' | 'open' | 'speaker'): boolean {
  try {
    return native?.output?.(mode) ?? false;
  } catch {
    return false;
  }
}

export function callRoute(): 'earpiece' | 'speaker' | 'headset' | 'bluetooth' | null {
  try {
    const r = native?.route();
    return r === 'earpiece' || r === 'speaker' || r === 'headset' || r === 'bluetooth' ? r : null;
  } catch {
    return null;
  }
}

/** While on, the screen goes dark with the phone at the ear, so a cheek presses nothing. */
export function darkAtEar(on: boolean) {
  try {
    native?.darkAtEar(on);
  } catch {
    // The phone has no such sensor.
  }
}

/** The phone's screen never dims or locks by itself while on; false on builds without it and on the web. */
export function keepScreen(on: boolean): boolean {
  try {
    return native?.keepScreen?.(on) ?? false;
  } catch {
    return false;
  }
}
