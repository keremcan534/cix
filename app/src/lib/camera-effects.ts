// The effects on this phone's camera (modules/similar-beauty, docs/GUZELLIK.md) in whichever place opens it: a video
// call, a room's camera seat, the studio's own preview. They go on a camera track the moment getUserMedia hands it over
// (camera on, turned back on, flipped), before LiveKit sends a frame of it: put on after the track is out, its first
// frames could leave without them. Loaded on phones only through getUserMedia itself: the web has no effects.
import { allowCameraAway, BEAUTY_EFFECT, registerBeauty } from '../../modules/similar-beauty';

export type CameraTrack = { kind?: string; _setVideoEffects?: (names: string[]) => void };
const withEffects = new WeakSet<object>();
export function setEffects(media: CameraTrack | undefined, names: string[] | null) {
  if (!media || media.kind !== 'video' || !names || withEffects.has(media)) return;
  try {
    media._setVideoEffects?.(names);
    withEffects.add(media);
  } catch {
    // An older WebRTC build without video effects: the camera goes as it is.
  }
}

/** Güzellik ve filtre alone: every camera but a call's, where the mask comes after it. */
const justBeauty = () => (registerBeauty() ? [BEAUTY_EFFECT] : null);
// A call's camera has effects of its own (lib/call-media): asked first, null when the camera isn't the call's.
let callEffects: () => string[] | null = () => null;
export const callCamera = (effects: () => string[] | null) => void (callEffects = effects);

/** The studio's preview is opening its camera. */
let ownCamera = false;

type GetUserMedia = (constraints: unknown) => Promise<{ getVideoTracks?: () => CameraTrack[] }>;
const watched = new WeakSet<object>();
/** Once, after the WebRTC globals are in and before a camera opens. */
export function effectsOnNewCameras() {
  if (!registerBeauty()) return;
  const devices = (globalThis.navigator as unknown as { mediaDevices?: { getUserMedia?: GetUserMedia } } | undefined)?.mediaDevices;
  const getUserMedia = devices?.getUserMedia;
  if (!devices || !getUserMedia || watched.has(devices)) return;
  watched.add(devices);
  devices.getUserMedia = async (constraints) => {
    const callNames = callEffects();
    // iPhone: only the room's camera may go on behind the app (lib/cam-away-ios).
    allowCameraAway(!callNames && !ownCamera);
    const stream = await getUserMedia.call(devices, constraints);
    try {
      const names = callEffects() ?? justBeauty();
      stream.getVideoTracks?.().forEach((t) => setEffects(t, names));
    } catch {
      // The camera goes as it is; a call puts them on after (call-media beautify).
    }
    return stream;
  };
}

/**
 * A camera opened by ourselves (the studio's preview), with the effects LiveKit's cameras get. Never through the WebRTC
 * library's own `mediaDevices`: that is another object than the global one, and its cameras come without effects, so the
 * panel showed a bare face whatever was chosen and kept.
 */
export async function openCamera(constraints: unknown): Promise<unknown> {
  effectsOnNewCameras();
  ownCamera = true;
  try {
    // The wrapper above reads `ownCamera` before its first wait.
    return (globalThis.navigator as unknown as { mediaDevices: { getUserMedia: GetUserMedia } }).mediaDevices.getUserMedia(constraints);
  } finally {
    ownCamera = false;
  }
}
