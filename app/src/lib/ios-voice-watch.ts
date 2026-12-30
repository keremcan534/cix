// iPhone: the room's voices come back after a phone call (owners, 24 Dec 2026: "aramadan sonra odanın sesi hiç gelmiyor,
// uygulamayı kapatıp açmalıyım").
//
// A call stops the voice engine (WebRTC's AVAudioEngine), and WebRTC starts it once more when the call ends. When that
// one start fails (the phone still holds the audio), WebRTC goes on believing the engine runs, so every later "play"
// changes nothing and the room stays silent until the app is started anew (webrtc-sdk/webrtc#347, in no release yet).
// Or the engine was shut down whole during the call, and only a new voice stream would start it.
//
// So while a room or a call is open and the app is on screen, this looks whether the engine really runs. It only looks as
// long as it does: a working sound is never touched. Pure, so tests can read it; lib/webrtc-globals applies it.

export type VoiceDevice = {
  /** The engine really runs. */
  running(): boolean;
  /** WebRTC believes it plays or records. */
  believed(): boolean;
  /** WebRTC may use the phone's sound and mic (always, but for a restart of ours that failed halfway). */
  available(): boolean;
  setAvailable(on: boolean): Promise<void>;
  /** Takes the phone's audio session; rejects while a phone call still holds it. */
  activate(): Promise<void>;
};
export type VoiceWatch = {
  device: VoiceDevice;
  /** A room or a call is open and the app is on screen. */
  due(): boolean;
  /** Someone's voice comes to this phone now, so the engine has something to play. */
  voices(): boolean;
  /** Joins the voice room anew, with everything as it was. */
  rejoin(): void;
};
export type VoiceLook = 'off' | 'runs' | 'idle' | 'wait' | 'busy' | 'restarted' | 'rejoined' | 'failed';

/** How often it looks while there is a reason to: just back on screen, or the last look found the voices silent. */
export const LOOK_MS = 1_500;
/** Back on screen this long, with the voices running: it looks rarely. A look asks WebRTC's own thread and the app waits
 *  for the answer; while that thread opens a mic, a look every LOOK_MS would hold the screen up now and then. */
const SOON_MS = 20_000;
const CALM_MS = 15_000;
/** The first moment back on screen is WebRTC's own: it starts the engine then. */
const SETTLE_MS = 1_000;
const QUIET: VoiceLook[] = ['runs', 'idle', 'off'];
/** Whether to look now. `frontAt`: when the app came on screen or the room opened; `last`: the look before this one. */
export function timeToLook(now: number, frontAt: number, last: { at: number; found: VoiceLook }) {
  if (now - frontAt < SETTLE_MS) return false;
  const wait = now - frontAt < SOON_MS || !QUIET.includes(last.found) ? LOOK_MS : CALM_MS;
  // A timer comes a little early or late.
  return now - last.at >= wait - 100;
}
/** Silent this many looks in a row before a restart: WebRTC's own one comes first. */
const STUCK = 2;
const GONE = 4;
/** Joins anew at most this often without the engine running in between. */
const REJOINS = 2;

export function createVoiceWatch({ device, due, voices, rejoin }: VoiceWatch) {
  // A phone whose engine was never seen running isn't judged: there is nothing to bring back.
  let seen = false;
  let silent = 0;
  let rejoins = 0;
  let working = false;

  async function look(): Promise<VoiceLook> {
    if (working) return 'wait';
    if (!due()) {
      silent = 0;
      return 'off';
    }
    if (device.running()) {
      seen = true;
      silent = 0;
      rejoins = 0;
      return 'runs';
    }
    const half = !device.available();
    const stuck = half || (seen && device.believed());
    const gone = !stuck && seen && voices();
    // Nobody on a mic: WebRTC stops the engine itself.
    if (!stuck && !gone) {
      silent = 0;
      return 'idle';
    }
    silent += 1;
    if (!half && silent < (stuck ? STUCK : GONE)) return 'wait';
    if (gone && rejoins >= REJOINS) return 'failed';
    silent = 0;
    working = true;
    try {
      // Tried while the call goes on, a restart would take WebRTC's own one away: the phone's audio has to be free first.
      try {
        await device.activate();
      } catch {
        return 'busy';
      }
      // The call's end started it meanwhile, or the room was left.
      if (!due() || device.running()) return 'wait';
      if (gone) {
        rejoins += 1;
        rejoin();
        return 'rejoined';
      }
      // Off and on: WebRTC lets the dead engine go and builds a new one, with the session and the mic as they were.
      if (!half) await device.setAvailable(false);
      await device.setAvailable(true);
      return 'restarted';
    } catch {
      return 'failed';
    } finally {
      working = false;
    }
  }
  return { look };
}
