// iPhone puts an app in the background to sleep a few seconds after its sound stops, "audio" background mode or not. The
// voice engine closes the phone's audio session whenever nothing plays or records: the room's connection dropped, or I sit
// in a silent room without a mic. The app then slept before it could connect again (owners, 30 Dec 2026). While a room or a
// call is open and the app is away, a silent sound of our own goes on, and is started again when it was stopped under us.
// Pure, so tests can read it; lib/audio-mode gives the sound, lib/webrtc-globals says when.
type Sound = { play: () => void; pause: () => void; playing: () => boolean };

/** The phone gives a few seconds between the sound's end and sleep: looked at well inside them. */
export const LOOK_MS = 1_000;

export function createStayAwake(sound: Sound) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const look = () => {
    try {
      if (!sound.playing()) sound.play();
    } catch {
      // The phone says no for now (a call holds the sound): the next look tries again.
    }
  };
  return {
    set(on: boolean) {
      if (on === (timer !== undefined)) return;
      if (on) {
        timer = setInterval(look, LOOK_MS);
        return look();
      }
      clearInterval(timer);
      timer = undefined;
      try {
        sound.pause();
      } catch {
        // Already gone.
      }
    },
  };
}
