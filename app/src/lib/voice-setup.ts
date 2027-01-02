// Phone build: plug the LiveKit engine (lib/livekit-engine.ts) into the room session when the server is configured
// (EXPO_PUBLIC_LIVEKIT_URL and EXPO_PUBLIC_API_URL, set in eas.json for the APK). @livekit/react-native brings
// WebRTC to React Native; it needs a built app (EAS), not Expo Go. Without the addresses the simulated engine stays.
// The web build has its own setup (voice-setup.web.ts).
import { apiEnabled, ensureSignedIn, voiceToken } from '@/lib/api';
import { effectsOnNewCameras } from '@/lib/camera-effects';
import { createLiveKitEngine } from '@/lib/livekit-engine';
import { watchSounds } from '@/lib/other-sound';
import { watchOutsideCalls } from '@/lib/outside-call';
import { watchRoomBattery } from '@/lib/room-battery';
import { engineEvent, getSession, phoneCall, setEngine, watchSession } from '@/lib/room-session';
import { audioInBackground, checkCallMode, ensureWebRtc, holdAudio, micStarted, releaseAudio, roomAudioBack, watchRoomVoices } from '@/lib/webrtc-globals';
import { watchCameraFree, watchMicFailures, watchOtherMics } from '../../modules/similar-room-service';

export function setupVoice(name: () => string) {
  const url = process.env.EXPO_PUBLIC_LIVEKIT_URL;
  if (!url || !apiEnabled()) return;
  ensureWebRtc();
  // As long as the room is open, also while its connection is down: a call may be why it dropped, and must not look over.
  // Over: the phone leaves the room in its normal mode, and the guard looks only every GUARD_MS. The mode comes back first,
  // the mic opens after it; opened in the normal mode, the mic and the voices may come back quiet or with an echo.
  const calls = watchOutsideCalls((on) => {
    if (!on) checkCallMode();
    phoneCall(on);
  });
  watchSession(() => {
    const s = getSession().session;
    if (s && s.status !== 'ended') calls.start();
    else calls.stop();
  });
  // A voice message played in WhatsApp: the room is quiet until it is over.
  const sounds = watchSounds();
  // Android: a room lost to the phone's battery saving while the app was away.
  watchRoomBattery();
  let open = false;
  watchSession(() => {
    const s = getSession().session;
    const now = !!s && s.status !== 'ended';
    if (now === open) return;
    open = now;
    if (now) sounds.start();
    else sounds.stop();
  });
  const engine = createLiveKitEngine({
    url,
    // Rooms are joined as the signed-in server user; the first room signs this device in if needed.
    getToken: async (room) => {
      await ensureSignedIn(name());
      return voiceToken(room);
    },
    onError: (m) => console.warn(`[ses] ${m}`),
    onEvent: engineEvent,
    attachAudio: false,
    onRoomOpen: () => holdAudio('room'),
    onRoomClosed: () => releaseAudio('room'),
    onCamera: effectsOnNewCameras,
    onCameraFree: watchCameraFree,
    backgroundAudio: audioInBackground,
    onMicStarted: micStarted,
    shareMic: watchOtherMics,
    onMicFailed: watchMicFailures,
    onRecorded: roomAudioBack,
  });
  watchRoomVoices({
    due: () => engine.voicesDue?.() ?? false,
    rejoin: () => engine.rejoin?.(),
    // The phone is the call's, or the voice message's I record, until it is over: nothing is brought back before.
    calling: () => getSession().session?.interruption === 'phone_call' || !!getSession().session?.recording,
  });
  setEngine(engine);
}
