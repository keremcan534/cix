// Android: a room or a call plays in the phone's call mode (MODE_IN_COMMUNICATION, set by LiveKit's audio session),
// where the phone's echo cancellation works. Users reported echo in rooms (owners, 14 Dec 2026: "yankı yapıyor, kimisi
// odadan çıkıp girince düzeliyor"). The mode can leave call mode under a running room and LiveKit never puts it back:
// a phone call or another app's call ending (Android resets to normal mode), or a start of the audio session that
// LiveKit skipped (its start() is a no-op while the previous stop() hasn't run on the main thread yet). In normal mode
// the room's voices come out of the speaker as media and the mic sends them back: the others hear themselves.
// Leaving and entering the room started a fresh session, which is why that fixed it for some.
//
// So while a room or a call holds the audio, the mode is checked every GUARD_MS (and when the app comes back on
// screen) and put back to call mode when it is normal (modules/similar-room-service callMode); a phone call (in-call
// mode) or another app's call (communication mode) is left alone. And a new session starts at least START_GAP_MS
// after the last stop, so LiveKit's start isn't skipped.

/** How often the call mode is checked while a room or a call holds the audio. */
export const GUARD_MS = 2_000;
/** A new audio session starts at least this long after the last stop. */
export const START_GAP_MS = 800;

/** How long to wait before starting the audio session, `lastStopAt` the last stop's time (0: none). */
export const startDelay = (now: number, lastStopAt: number, gapMs = START_GAP_MS) => (lastStopAt > 0 ? Math.max(0, lastStopAt + gapMs - now) : 0);

/** Whether the call-mode guard runs: Android, while a room or a call holds the audio. */
export const guardCallMode = (platform: string, held: number) => platform === 'android' && held > 0;
