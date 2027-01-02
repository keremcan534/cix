// Phone build: @livekit/react-native's WebRTC globals and audio session, shared by the voice rooms
// (voice-setup.ts) and 1v1 calls (call-media.ts). registerGlobals patches globals, so it runs once.
import { AudioSession, registerGlobals, setupIOSAudioManagement } from '@livekit/react-native';
import { AudioDeviceModule } from '@livekit/react-native-webrtc';
import { setIsAudioActiveAsync } from 'expo-audio';
import { AppRegistry, AppState, Platform } from 'react-native';

import { GUARD_MS, guardCallMode, startDelay } from '@/lib/android-call-mode';
import { earPolicy, needsSpeakerAgain, type CallRoute, type OutputMode } from '@/lib/call-output';
import { awakeForVoices, keepSessionForVoices } from '@/lib/audio-mode';
import { IOS_AUDIO_POLICY, backgroundAudioNow, voiceAudio } from '@/lib/ios-audio-policy';
import { LOOK_MS, createVoiceWatch, timeToLook, type VoiceLook } from '@/lib/ios-voice-watch';
import { callRoute, setCallOutput } from '../../modules/similar-call-audio';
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
/** Also called the moment an outside call ends (lib/voice-setup), before the room's mic opens again. */
export const checkCallMode = () => {
  if (guardCallMode(Platform.OS, voiceAudio.held())) restoreCallMode();
};
// iPhone: the voices come back after a phone call (lib/ios-voice-watch). Looks only while a room or a call is open and
// the app is on screen.
type RoomVoices = { due: () => boolean; rejoin: () => void; calling: () => boolean };
let roomVoices: RoomVoices | undefined;
/** The voice room's side of it (lib/voice-setup). */
export const watchRoomVoices = (room: RoomVoices) => void (roomVoices = room);
const voiceWatch = createVoiceWatch({
  device: {
    running: () => AudioDeviceModule.isEngineRunning(),
    believed: () => AudioDeviceModule.isPlaying() || AudioDeviceModule.isRecording(),
    available: () => AudioDeviceModule.getEngineAvailability().isOutputAvailable,
    setAvailable: (on) => AudioDeviceModule.setEngineAvailability({ isInputAvailable: on, isOutputAvailable: on }),
    activate: () => setIsAudioActiveAsync(true),
  },
  due: () => voiceAudio.held() > 0 && AppState.currentState === 'active' && !roomVoices?.calling(),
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
/** iPhone: while a room or a call is open and the app is away, it is kept from falling asleep (lib/stay-awake). */
const stayAwake = () => Platform.OS === 'ios' && awakeForVoices(AppState.currentState === 'background' && voiceAudio.held() > 0);
export async function holdAudio(who: 'room' | 'call') {
  if (voiceAudio.has(who) || voiceAudio.hold(who) > 1) return;
  service = startRoomService(NOTE_TITLE, who === 'call' ? NOTE_CALL : NOTE_ROOM);
  if (Platform.OS !== 'ios') await startSession();
  else {
    keepSessionForVoices();
    stayAwake();
  }
  lookAfterVoices(voiceAudio.held() > 0);
}
async function startSession() {
  // LiveKit skips a start made before its last stop has run: a moment after it, then.
  const wait = startDelay(Date.now(), lastStopAt);
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  if (voiceAudio.held() === 0) return;
  await AudioSession.startAudioSession();
  // Let go while it was starting: releaseAudio has stopped the guard already, and one begun now would never end.
  if (voiceAudio.held() === 0) return;
  if (guard === undefined && Platform.OS === 'android') guard = setInterval(checkCallMode, GUARD_MS);
}
export async function releaseAudio(who: 'room' | 'call') {
  if (voiceAudio.release(who) !== 0) return;
  lookAfterVoices(false);
  stayAwake();
  if (service) stopRoomService();
  service = false;
  if (guard !== undefined) clearInterval(guard);
  guard = undefined;
  if (Platform.OS === 'ios') return;
  lastStopAt = Date.now();
  await AudioSession.stopAudioSession();
}

// A call's own output (lib/call-output) over the room's order, and the room's back when the call ends. Android changes the
// order inside the running session (modules/similar-call-audio), so a room held under the call never restarts. iPhone
// takes the policy at the voice engine's next step (the call's mic opening); one already playing a room gets it now too.
let iosEar = false;
const iosNow = (recording: boolean) => {
  const p = iosEar ? earPolicy() : IOS_AUDIO_POLICY;
  return AudioSession.setAppleAudioConfiguration(recording ? p.recording : p.playout);
};
const iosPolicy = (ear: boolean) => {
  if (iosEar === ear) return false;
  iosEar = ear;
  setupIOSAudioManagement(!ear, ear ? earPolicy() : IOS_AUDIO_POLICY);
  return true;
};
/** `mic`: my mic runs in the call now. */
export async function setOutput(mode: OutputMode, mic = false) {
  if (Platform.OS !== 'ios') return void setCallOutput(mode);
  try {
    // On the speaker by the button the policy stays: only the port is overridden, so nothing restarts.
    if (mode !== 'speaker' && iosPolicy(mode === 'ear') && voiceAudio.held() > 0) await iosNow(mic);
    if (voiceAudio.held() > 0) await AudioSession.selectAudioOutput(mode === 'speaker' ? 'force_speaker' : 'default');
  } catch {
    // The phone refused the change: the sound stays where it is, and the button shows where that is.
  }
}
/** Where the call sounds now; puts a chosen speaker back when iPhone dropped it. */
export function outputRoute(mode: OutputMode): CallRoute | null {
  const route = callRoute();
  if (Platform.OS === 'ios' && needsSpeakerAgain(mode, route)) void AudioSession.selectAudioOutput('force_speaker').catch(() => {});
  return route;
}
/** The call is being left: the voice engine's next step already takes the room's policy (iPhone). */
export function leaveOutput() {
  if (Platform.OS === 'ios') iosPolicy(false);
}
/** The call is gone: the room's order again, at once for a room that plays on. */
export async function endOutput() {
  if (Platform.OS !== 'ios') return void setCallOutput('open');
  if (voiceAudio.held() === 0) return;
  await iosNow(false).catch(() => {});
  await AudioSession.selectAudioOutput('default').catch(() => {});
}

/**
 * A voice message was recorded while a room was open (lib/room-take). iPhone: the recorder left its own audio settings; the
 * room's are set again, so its voices stay on the speaker or the headset as before. My mic, when it opens next, brings the
 * talking ones itself. In a call the audio is the call's.
 */
export async function roomAudioBack() {
  if (Platform.OS !== 'ios' || !voiceAudio.has('room') || voiceAudio.has('call')) return;
  await iosNow(false);
}

// Android stops the app's timers in the background unless a headless task runs. The room service holds this one for as
// long as it runs (SimilarRoomServiceModule), so a call keeps beating and a room can reconnect while the app is away.
if (Platform.OS === 'android') AppRegistry.registerHeadlessTask('SimilarKeepAlive', () => () => new Promise<void>(() => {}));

// Android refuses the service while the app is off screen (left during the join): it starts on the way back.
AppState.addEventListener('change', (next) => {
  stayAwake();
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
