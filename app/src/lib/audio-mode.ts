// expo-audio's mode for our own sounds (room music, game effects): mixed with the room's voices, so they take no
// audio focus from them and the microphone stays on.
//
// On Android, setAudioModeAsync also puts the phone in normal mode with the speaker on. Done while a room or a call
// is open, that takes LiveKit out of call mode: its echo and noise cancellation stop, voices may move to the
// earpiece and you hear yourself. So on Android the mode is set once, when the app starts (before any room), and
// later asks do nothing. iOS sets it before each first player, as before, but not while a room or a call holds the
// voice engine's audio (lib/ios-audio-policy): setting the category behind WebRTC's back then left the room's first
// mic silent until it was turned off and on, and the session is already one our sounds play in (mixed, speaker).
import { setAudioModeAsync } from 'expo-audio';
import { Platform } from 'react-native';

import { voiceAudio } from '@/lib/ios-audio-policy';

let set = false;

export function mixWithVoices() {
  if (set && Platform.OS === 'android') return;
  if (Platform.OS === 'ios' && voiceAudio.held() > 0) return;
  set = true;
  void setAudioModeAsync({ interruptionMode: 'mixWithOthers', allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {});
}

/** At start-up, before any room or call (Android only, see above). */
export function prepareAudioMode() {
  if (Platform.OS === 'android') mixWithVoices();
}
