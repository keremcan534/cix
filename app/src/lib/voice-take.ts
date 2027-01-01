// One voice recording, as the private chat, the family and agency chat and the voice intro make it. It knows whether the
// phone really records.
//
// Owners, 30 Dec 2026 (iPhone): six seconds held, then "Ses kaydı en az 1 saniye olmalı", three times in a row. iPhone had
// stopped the recorder by itself in the first moment. A stopped recorder says currentTime 0, and the screens then counted on
// with the clock: the person talked to a recording that no longer ran, and the file sent held less than a second.
//
// So the time shown and sent is the recorder's own, and only while it runs. One that stopped in its first moments is
// started again at once (its clock starts over); one that stopped later is not sent as if it were whole.
// Pure (no React, no expo-audio), so the node tests can check it.

/** The part of expo-audio's AudioRecorder used here. */
export type TakeRecorder = {
  readonly isRecording: boolean;
  /** Seconds; 0 once it stopped (iPhone). */
  readonly currentTime: number;
  readonly uri: string | null;
  prepareToRecordAsync(): Promise<void>;
  record(): unknown;
  stop(): Promise<void>;
};

/** Stopped by the phone before this much was recorded: started again, little was said yet. */
export const EARLY_MS = 1500;
/** Recordings begun for one press, the first among them. */
export const TRIES = 3;
/** A recording begun anew: this much of the press may be missing from it before a short one is the phone's doing. */
const LATE_MS = 500;

export type Look = { state: 'on' | 'again' | 'lost'; ms: number };
export type TakeEnd = { uri: string | null; ms: number; heldMs: number; cut: boolean; tries: number };

/** What a finished recording is: too short a press, cut by the phone, or one to send. */
export function takeEnd({ heldMs, ms, cut }: Pick<TakeEnd, 'heldMs' | 'ms' | 'cut'>, minMs: number): 'short' | 'cut' | 'send' {
  if (heldMs < minMs) return 'short';
  if (cut) return 'cut';
  if (ms >= minMs) return 'send';
  return heldMs - ms > LATE_MS ? 'cut' : 'short';
}

/** `ready` sets the phone's audio mode (lib/audio-mode mixForTake) before each beginning. */
export function createTake(rec: TakeRecorder, ready: () => void | Promise<void>, now: () => number = Date.now) {
  let pressed = 0;
  let begun = 0;
  let tries = 0;
  // The recorder's time when it was last seen running.
  let heard = 0;
  let over = false;
  let restarting: Promise<void> | null = null;

  const begin = async () => {
    tries += 1;
    await ready();
    await rec.prepareToRecordAsync();
    if (over) return;
    rec.record();
    begun = now();
    heard = 0;
  };
  const running = () => {
    try {
      if (!rec.isRecording) return false;
      // Its first instants have no time of their own yet.
      heard = Math.round(rec.currentTime * 1000) || now() - begun;
      return true;
    } catch {
      // The screen closed and took the recorder with it.
      return false;
    }
  };

  return {
    /** Begins; rejects when the microphone can't be used. */
    async start() {
      await begin();
      pressed = begun;
    },
    /** How it goes, asked every moment while recording. 'lost': the phone stopped it for good. */
    async look(): Promise<Look> {
      if (restarting) return { state: 'again', ms: 0 };
      if (over || running()) return { state: 'on', ms: heard };
      if (heard >= EARLY_MS || tries >= TRIES) return { state: 'lost', ms: heard };
      restarting = (async () => {
        // Lets the dead one go: Android won't prepare over it.
        await rec.stop().catch(() => {});
        if (!over) await begin();
      })();
      try {
        await restarting;
      } catch {
        // Refused this time: the next look tries again, or says it is lost.
      } finally {
        restarting = null;
      }
      return { state: 'again', ms: 0 };
    },
    /** Ends it. `cut`: the phone had already stopped it. */
    async stop(): Promise<TakeEnd> {
      const again = restarting;
      const cut = !!again || !running();
      const heldMs = pressed ? now() - pressed : 0;
      over = true;
      await again?.catch(() => {});
      let uri: string | null = null;
      try {
        await rec.stop();
      } catch {
        // Already stopped, or gone with its screen.
      }
      try {
        uri = rec.uri;
      } catch {
        // No file: the caller says so.
      }
      return { uri, ms: heard, heldMs, cut, tries };
    },
  };
}
export type Take = ReturnType<typeof createTake>;
