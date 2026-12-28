// "Mikrofon denoise" (AI, Android): DeepFilterNet3 on the phone's mic (android/, AiDenoise; RNNoise while it loads and
// on a phone it is too heavy for), cleaning background noise
// (fans, traffic, keyboards, a TV) from every voice this phone sends, after the phone's own noise suppression. Not on
// iOS or the web: there is no switch there, the voice engine's own noise suppression is always on.
import { requireOptionalNativeModule } from 'expo';

/** In the mic's path yet, and how many 10 ms frames it has cleaned since the app started. */
export type AiDenoiseStatus = {
  attached: boolean;
  frames: number;
  /** What cleaned the last frame: DeepFilterNet ("strong") or RNNoise ("light"). Missing from an older APK. */
  engine?: 'strong' | 'light' | 'none';
  /** The phone couldn't keep up with the strong cleaning; the light one cleans until the app is opened again. */
  tooHeavy?: boolean;
  /** The strong cleaning's average time for a 10 ms frame, in ms. */
  strongMs?: number;
};

const native = requireOptionalNativeModule<{
  setEnabled(on: boolean): boolean;
  status?(): AiDenoiseStatus;
  setPhoneNs?(on: boolean): boolean;
  setPlainMic?(on: boolean): boolean;
  roomVoicesOut?(trackId: string): boolean;
}>('SimilarDenoise');

/** This build has the AI denoise (an Android APK with the module). */
export const aiDenoiseAvailable = () => native !== null;

/** On or off; true once it is in the mic's path (it attaches once the voice engine has started). */
export function setAiDenoise(on: boolean): boolean {
  try {
    return native?.setEnabled(on) ?? false;
  } catch {
    return false;
  }
}

/** What it reports; null without it (or from an APK older than status()). */
export function aiDenoiseStatus(): AiDenoiseStatus | null {
  try {
    return native?.status?.() ?? null;
  } catch {
    return null;
  }
}

/**
 * The phone's own noise suppressor (Android's, which the voice engine starts with the mic): off for "Ham mikrofon".
 * True when the phone took it, at once; false while the mic is closed (the next mic opens as it is captured), on a phone
 * without one or older than Android 10, or without the module.
 */
export function setPhoneNoiseSuppressor(on: boolean): boolean {
  try {
    return native?.setPhoneNs?.(on) ?? false;
  } catch {
    return false;
  }
}

/** This build can open the mic as a plain recording (an Android app with the module's newer part). */
export const plainMicAvailable = () => typeof native?.setPlainMic === 'function';

/**
 * The mics opened from now on record plainly, not as a phone call: many phones take what their own speaker plays out of
 * a call's mic, so music from it never reached the room. Off: as the voice engine opens them.
 */
export function setPlainMic(on: boolean): boolean {
  try {
    return native?.setPlainMic?.(on) ?? false;
  } catch {
    return false;
  }
}

/** The room's voices, played by this phone's speaker, are taken out of this mic track in software; other apps' music stays. */
export function roomVoicesOut(trackId: string): boolean {
  try {
    return native?.roomVoicesOut?.(trackId) ?? false;
  } catch {
    return false;
  }
}
