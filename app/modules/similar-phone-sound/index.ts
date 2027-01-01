// Telefon sesi (Android 10 and newer): what other apps play on the phone goes to the room in the mic's track, mixed in
// after the voice's own cleaning (android/, PhoneCapture and PhoneMix). Android asks the user itself every time, with
// its screen-capture question; no picture is ever taken. Not on iPhone or the web: they give no app another one's sound.
import { requireOptionalNativeModule } from 'expo';

/** What Android's question and the start came to: "refused" by the user, "mic": no microphone permission. */
export type PhoneSoundStart = 'on' | 'refused' | 'mic' | 'error';
/** Why it ended by itself: the notification's button, Android (its own stop, the lock screen), or a failure. */
export type PhoneSoundEnd = 'user' | 'system' | 'error';
/** The words of its notification; the app gives them in the user's language. */
export type PhoneSoundTexts = { title: string; text: string; stop: string; channel: string; pausedTitle: string; pausedText: string };

const native = requireOptionalNativeModule<{
  available(): boolean;
  start(texts: PhoneSoundTexts): Promise<unknown>;
  stop(): Promise<void>;
  set(volume: number, voice: boolean): boolean;
  say(title: string, text: string): boolean;
  status(): { on?: unknown; level?: unknown };
  addListener(event: 'onStop', listener: (e: { why?: unknown }) => void): { remove(): void };
}>('SimilarPhoneSound');

/** This build and this phone can do it. */
export function phoneSoundAvailable(): boolean {
  try {
    return native?.available() === true;
  } catch {
    return false;
  }
}

/** Asks the user (Android's own question) and starts. Never throws. */
export async function startPhoneSound(texts: PhoneSoundTexts): Promise<PhoneSoundStart> {
  try {
    const r = await native?.start(texts);
    return r === 'on' || r === 'refused' || r === 'mic' ? r : 'error';
  } catch {
    return 'error';
  }
}

export function stopPhoneSound() {
  native?.stop().catch(() => {});
}

/** How loud the phone's sound goes to the room (0-1), and whether my own voice goes along with it. */
export function setPhoneSound(volume: number, voice: boolean) {
  try {
    native?.set(volume, voice);
  } catch {
    // An older build: nothing to set.
  }
}

/** Its notification's words while it runs (paused, going on again). */
export function sayPhoneSound(title: string, text: string) {
  try {
    native?.say(title, text);
  } catch {
    // An older build: the first words stay.
  }
}

/** The loudest the phone's sound was since the last call (0-1): 0 when no app plays, or the app forbids it. */
export function phoneSoundLevel(): number {
  try {
    const v = native?.status().level;
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

/** It ended without the app asking. */
export function onPhoneSoundEnd(listener: (why: PhoneSoundEnd) => void): () => void {
  try {
    const sub = native?.addListener('onStop', (e) => listener(e?.why === 'user' || e?.why === 'system' ? e.why : 'error'));
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}
