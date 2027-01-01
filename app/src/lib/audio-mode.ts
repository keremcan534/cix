// expo-audio's mode for our own sounds (room music, game effects): mixed with the room's voices, so they take no
// audio focus from them and the microphone stays on.
//
// On Android, setAudioModeAsync also puts the phone in normal mode with the speaker on. Done while a room or a call
// is open, that takes LiveKit out of call mode: its echo and noise cancellation stop, voices may move to the
// earpiece and you hear yourself. So on Android the mode is set once, when the app starts (before any room), and
// later asks do nothing. iOS sets it before each first player, as before, but not while a room or a call holds the
// voice engine's audio (lib/ios-audio-policy): setting the category behind WebRTC's back then left the room's first
// mic silent until it was turned off and on, and the session is already one our sounds play in (mixed, speaker).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';

import { ownSoundsMaySetMode, voiceAudio } from '@/lib/ios-audio-policy';
import { createStayAwake } from '@/lib/stay-awake';

let set = false;

/**
 * For a player whose status nobody reads (a game sound, the cash sound). expo-audio reports on every player twice a second
 * from its first sound until it is let go, playing or not, and wakes the app's main thread for each: once an hour here.
 */
export const UNWATCHED = { updateInterval: 3_600_000 };

const setMode = () => {
  set = true;
  return setAudioModeAsync({ interruptionMode: 'mixWithOthers', allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {});
};

export function mixWithVoices() {
  if (ownSoundsMaySetMode(Platform.OS, voiceAudio.held(), set)) void setMode();
}

/**
 * Before a voice recording (lib/room-take). On iPhone also while a room is open: without this mode expo-audio refuses to
 * record, and its recorder sets the same category by itself. The room's mic is let go by then, so no voice processing is
 * disturbed, and the room's own category is put back right after the recording (lib/webrtc-globals roomAudioBack).
 */
export async function mixForTake() {
  if (Platform.OS === 'ios') await setMode();
  else mixWithVoices();
}

/** At start-up, before any room or call (Android only, see above). */
export function prepareAudioMode() {
  if (Platform.OS === 'android') mixWithVoices();
}

/**
 * iPhone: our own sounds must never end the phone's audio session under a room or a call. expo-audio deactivates the
 * whole session once one of its players ends or pauses (a table tile's click, the entry music, a voice intro), and
 * WebRTC's voices, which share that session, stopped both ways with it: at the okey table the room went quiet after
 * the first move and came and went with the game's sounds (owners, iPhone, 14 Dec 2026). A player made with
 * keepAudioSessionActive and never let go keeps expo-audio from deactivating it at all; it plays once, silently, when
 * the first room or call takes the audio (lib/webrtc-globals). The voice engine still ends the session itself.
 */
let keeper: AudioPlayer | undefined;
export function keepSessionForVoices() {
  if (Platform.OS !== 'ios' || keeper) return;
  try {
    keeper = createAudioPlayer(require('../../assets/sfx/tap.wav'), { ...UNWATCHED, keepAudioSessionActive: true });
    keeper.volume = 0;
    keeper.play();
  } catch {
    keeper = undefined;
  }
}

/**
 * iPhone: a room or a call is open and the app is in the background (`on`), so the app must not fall asleep
 * (lib/stay-awake). Its own player, silent, in the session as the voices left it: neither the mode nor the room's volume
 * is touched, and like the keeper above it never makes expo-audio close the session.
 */
let awakeSound: AudioPlayer | undefined;
const awake = createStayAwake({
  play: () => {
    if (!awakeSound) {
      awakeSound = createAudioPlayer(require('../../assets/sfx/sessiz.wav'), { keepAudioSessionActive: true });
      awakeSound.volume = 0;
      awakeSound.loop = true;
    }
    awakeSound.play();
  },
  pause: () => awakeSound?.pause(),
  playing: () => awakeSound?.playing ?? false,
});
export const awakeForVoices = (on: boolean) => awake.set(on);
