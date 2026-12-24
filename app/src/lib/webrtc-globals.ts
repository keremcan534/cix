// Phone build: @livekit/react-native's WebRTC globals and audio session, shared by the voice rooms
// (voice-setup.ts) and 1v1 calls (call-media.ts). registerGlobals patches globals, so it runs once.
import { AudioSession, registerGlobals, setupIOSAudioManagement } from '@livekit/react-native';
import { AudioDeviceModule } from '@livekit/react-native-webrtc';
import { setIsAudioActiveAsync } from 'expo-audio';
import { AppRegistry, AppState, Platform } from 'react-native';

import { GUARD_MS, guardCallMode, startDelay } from '@/lib/android-call-mode';
import { keepSessionForVoices } from '@/lib/audio-mode';
import { IOS_AUDIO_POLICY, backgroundAudioNow, voiceAudio } from '@/lib/ios-audio-policy';
import { LOOK_MS, createVoiceWatch, timeToLook, type VoiceLook } from '@/lib/ios-voice-watch';
import { restoreCallMode, startRoomService, stopRoomService } from '../../modules/similar-room-service';

let registered = false;
export function ensureWebRtc() {
  if (registered) return;
  registered = true;
  // iPhone: the session follows the voice engine natively, with our policy (lib/ios-audio-policy): 'playAndRecord'
  // from the start, so the first mic of a room isn't silent.
  if (Platform.OS === 'ios') {
    registerGlobals({ autoConfigureAudioSession: false });
    setupIOSAudioManagement(true, IOS_AUDIO_POLICY);
  } else registerGlobals();
}

// The audio session is on while a room or a call holds it, and stops when the last one lets go. On Android a
// foreground service (modules/similar-room-service, a "room is open" notification) runs alongside it, so the voices and
// the mic keep going while the app is in the background. It starts here, while the app is on screen (rooms and calls
// are opened from the screen), as Android allows a mic service only then.
let service = false;
const NOTE_TITLE = 'Similar Club';
const NOTE_ROOM = 'Odadasın · ses ve mikrofon açık';
const NOTE_CALL = 'Görüşme sürüyor';
// On iPhone the voice engine activates and ends the session itself (ensureWebRtc): a second activation from here, made
// before the engine runs and with whatever category was there (our own sounds'), only got in its way.
// Android: the room stays in the phone's call mode, where its echo cancellation works (lib/android-call-mode).
let lastStopAt = 0;
let guard: ReturnType<typeof setInterval> | undefined;
const checkCallMode = () => {
  if (guardCallMode(Platform.OS, voiceAudio.held())) restoreCallMode();
};
// iPhone: the voices come back after a phone call (lib/ios-voice-watch). Looks only while a room or a call is open and
// the app is on screen.
let roomVoices: { due: () => boolean; rejoin: () => void } | undefined;
/** The voice room's side of it (lib/voice-setup). */
export const watchRoomVoices = (room: { due: () => boolean; rejoin: () => void }) => void (roomVoices = room);
const voiceWatch = createVoiceWatch({
  device: {
    running: () => AudioDeviceModule.isEngineRunning(),
    believed: () => AudioDeviceModule.isPlaying() || AudioDeviceModule.isRecording(),
    available: () => AudioDeviceModule.getEngineAvailability().isOutputAvailable,
    setAvailable: (on) => AudioDeviceModule.setEngineAvailability({ isInputAvailable: on, isOutputAvailable: on }),
    activate: () => setIsAudioActiveAsync(true),
  },
  due: () => voiceAudio.held() > 0 && AppState.currentState === 'active',
  voices: () => !voiceAudio.has('call') && (roomVoices?.due() ?? false),
  rejoin: () => roomVoices?.rejoin(),
});
let looking: ReturnType<typeof setInterval> | undefined;
let frontAt = 0;
let lastLook: { at: number; found: VoiceLook } = { at: 0, found: 'off' };
async function lookAtVoices() {
  const at = Date.now();
  if (AppState.currentState !== 'active' || !timeToLook(at, frontAt, lastLook)) return;
  lastLook = { at, found: lastLook.found };
  lastLook = { at, found: await voiceWatch.look().catch((): VoiceLook => 'failed') };
}
let front: { remove: () => void } | undefined;
function lookAfterVoices(on: boolean) {
  if (looking !== undefined) clearInterval(looking);
  front?.remove();
  looking = front = undefined;
  if (!on || Platform.OS !== 'ios') return;
  frontAt = Date.now();
  front = AppState.addEventListener('change', (state) => {
    if (state === 'active') frontAt = Date.now();
  });
  looking = setInterval(() => void lookAtVoices(), LOOK_MS);
}
export async function holdAudio(who: 'room' | 'call') {
  if (voiceAudio.has(who) || voiceAudio.hold(who) > 1) return;
  service = startRoomService(NOTE_TITLE, who === 'call' ? NOTE_CALL : NOTE_ROOM);
  if (Platform.OS !== 'ios') await startSession();
  else keepSessionForVoices();
  lookAfterVoices(voiceAudio.held() > 0);
}
async function startSession() {
  // LiveKit skips a start made before its last stop has run: a moment after it, then.
  const wait = startDelay(Date.now(), lastStopAt);
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  if (voiceAudio.held() === 0) return;
  await AudioSession.startAudioSession();
  if (guard === undefined && Platform.OS === 'android') guard = setInterval(checkCallMode, GUARD_MS);
}
export async function releaseAudio(who: 'room' | 'call') {
  if (voiceAudio.release(who) !== 0) return;
  lookAfterVoices(false);
  if (service) stopRoomService();
  service = false;
  if (guard !== undefined) clearInterval(guard);
  guard = undefined;
  if (Platform.OS === 'ios') return;
  lastStopAt = Date.now();
  await AudioSession.stopAudioSession();
}

// Android stops the app's timers in the background unless a headless task runs. The room service holds this one for as
// long as it runs (SimilarRoomServiceModule), so a call keeps beating and a room can reconnect while the app is away.
if (Platform.OS === 'android') AppRegistry.registerHeadlessTask('SimilarKeepAlive', () => () => new Promise<void>(() => {}));

// Android refuses the service while the app is off screen (left during the join): it starts on the way back.
AppState.addEventListener('change', (next) => {
  if (next === 'active') checkCallMode();
  if (next !== 'active' || service || voiceAudio.held() === 0) return;
  service = startRoomService(NOTE_TITLE, voiceAudio.has('call') ? NOTE_CALL : NOTE_ROOM);
});

/**
 * The room keeps playing and the mic keeps sending while the app is in the background: Android while the service runs,
 * iPhone while a room or call holds the audio (UIBackgroundModes audio, app.json).
 */
export const audioInBackground = () => backgroundAudioNow(Platform.OS, voiceAudio.held(), service);

/**
 * The mic just started. Without the mic permission the service started for sound only (Android refuses a mic service
 * without it), so it is started again now that the mic runs: from then on the mic keeps sending in the background too.
 */
export function micStarted() {
  if (!service || AppState.currentState !== 'active') return;
  startRoomService(NOTE_TITLE, voiceAudio.has('call') ? NOTE_CALL : NOTE_ROOM);
}

/** Remote voices play by themselves on a phone. */
export const playRemote = (_track: { attach: () => unknown; detach: () => unknown }) => () => {};
