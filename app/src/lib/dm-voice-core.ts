// Sesli mesaj in a direct chat (owners, 17 Dec 2026): the rules of the hold-to-record microphone and the voice bubble.
// Pure (no React, no expo-audio), so the node tests can check them; components/dm-voice draws them.
//
// Hold the microphone to record, let go to send; slide left or up past CANCEL_PX to drop it. A recording under
// VOICE_MIN_MS is never sent (a tap shows how it works instead); one reaching the panel's dm_voice_seconds (the
// server's pair.voice.seconds) stops and goes by itself.

/** The shortest voice message sent, as the server's (voice-intro.mjs VOICE_LIMITS.minMs). */
export const VOICE_MIN_MS = 1000;
/** How far a finger slides (left or up) before the recording is dropped. */
export const CANCEL_PX = 80;
/** A voice message's longest length when the server didn't say (an older server): the panel's default, 60 s. */
export const DEFAULT_SECONDS = 60;

/** The longest recording in ms, from the server's seconds (5–180; anything else: the default). */
export function maxMsOf(seconds: unknown): number {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 5 && seconds <= 180 ? Math.round(seconds) * 1000 : DEFAULT_SECONDS * 1000;
}

/** Whether a finger that moved (dx, dy) from where it pressed has slid far enough to drop the recording. */
export const slidOff = (dx: number, dy: number) => dx <= -CANCEL_PX || dy <= -CANCEL_PX;

/** What letting go does: drop it (slid off), nothing but a hint (too short: a tap), or send it. */
export function onRelease(tookMs: number, slid: boolean): 'cancel' | 'short' | 'send' {
  if (slid) return 'cancel';
  return tookMs < VOICE_MIN_MS ? 'short' : 'send';
}

/** A length as 0:07 / 1:00. */
export function clock(ms: number) {
  const s = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Why the microphone or a voice bubble can't be used now, in words, or null. A room or a call holds the phone's
 * audio: recording beside it cuts voices, and a voice message playing over a room mixes into what the room hears from
 * an open microphone (owners' choice of 17 Dec 2026: not at the same time).
 */
export function audioBusy(what: 'record' | 'play', inRoom: boolean, inCall: boolean): { title: string; text: string } | null {
  if (inRoom)
    return what === 'record'
      ? { title: 'Odadasın', text: 'Odadayken sesli mesaj kaydedilemez. Önce odadan çık.' }
      : { title: 'Odadasın', text: 'Odadayken sesli mesaj dinlenemez; oda sesiyle karışır. Odadan çıkınca dinle.' };
  if (inCall)
    return what === 'record'
      ? { title: 'Görüşmedesin', text: 'Görüşme sürerken ses kaydı yapılamaz. Görüşme bitince kaydet.' }
      : { title: 'Görüşmedesin', text: 'Görüşme sürerken sesli mesaj dinlenemez. Görüşme bitince dinle.' };
  return null;
}

/** The same bars for the same message on every phone (from its address), not its real loudness. */
export function barsOf(url: string, n = 24): number[] {
  let h = 0;
  for (const c of url) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: n }, (_, i) => Math.min(1, 0.3 + ((((h >>> i % 24) ^ (i * 7)) >>> 0) % 10) / 14));
}

/**
 * One voice message plays at a time: starting one stops the one before (another bubble, in this chat or another).
 * `play(stop)` takes the turn and returns a function that gives it back (only if it is still this one's).
 */
let playing: (() => void) | null = null;
export function takeTurn(stop: () => void): () => void {
  if (playing && playing !== stop) playing();
  playing = stop;
  return () => {
    if (playing === stop) playing = null;
  };
}
/** Stops whatever voice message plays (leaving the chat, a room opening). */
export function stopVoices() {
  const p = playing;
  playing = null;
  p?.();
}
