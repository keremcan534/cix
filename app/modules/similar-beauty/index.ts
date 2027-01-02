// Güzellik ve filtre and Maske, both on my camera (docs/GUZELLIK.md): the beauty engine (cpp/, shared by android/ and
// ios/) makes what the panel asks for (skin, face, eyes, picture, a colour look), then on Android the mask I choose so I
// can't be recognized (MaskEffect: a masquerade over the eyes, the face in big blocks, or an emoji over it; while the
// phone finds no face, the whole picture goes in blocks).
// They are WebRTC video effects: a camera track gets them with `mediaStreamTrack._setVideoEffects(videoEffects())`.
// Everything happens on the phone; nothing of a face is kept or sent. Not on the web: there they do nothing.
import { requireOptionalNativeModule } from 'expo';

/** What covers my face: nothing, a masquerade over the eyes, the face in big blocks, an emoji over it. */
export type MaskKind = 'off' | 'eyes' | 'mosaic' | 'emoji';

/** The engine's own report: its step (0 all of it .. 4 resting), a frame's mean ms, the faces it follows. */
export type BeautyStats = { step: number; ms: number; faces: number; meshMs: number; frames: number };

// registerMask and setMask are missing on iPhone; configure is missing in an APK from before the engine.
const native = requireOptionalNativeModule<{
  register(): boolean;
  setStrength?(value: number): void;
  configure?(values: number[], look: number[], lookStrength: number): void;
  setZoom?(times: number): void;
  original?(): Promise<string | null>;
  stats?(): number[] | null;
  registerMask?(): boolean;
  setMask?(kind: MaskKind): void;
}>('SimilarBeauty');

/** The effects' names for `_setVideoEffects`. */
export const BEAUTY_EFFECT = 'similar-beauty';
export const MASK_EFFECT = 'similar-mask';

/** Makes the effect known to WebRTC; false where there is none (the web, an older app build). */
export function registerBeauty(): boolean {
  try {
    return native?.register() ?? false;
  } catch {
    return false;
  }
}

/** Whether this build has the whole panel, not just the old smoothing. */
export const hasEngine = () => registerBeauty() && typeof native?.configure === 'function';

/** The settings on my camera from its next frame: lib/beauty-core toEngine. All 0 and no look: the frames pass untouched. */
export function setBeauty(values: number[], look: number[], lookStrength: number) {
  try {
    if (native?.configure) native.configure(values, look, lookStrength);
    else native?.setStrength?.(Math.max(0, Math.min(100, Math.round((values[0] ?? 0) * 100))));
  } catch {
    // No filter on this phone.
  }
}

/** Whether this build can bring my camera's picture nearer. */
export const hasZoom = () => typeof native?.setZoom === 'function';
/** My camera's picture this many times nearer (1: whole) from its next frame, with or without the other effects. */
export function setZoom(times: number) {
  try {
    native?.setZoom?.(times);
  } catch {
    // No zoom on this phone.
  }
}

/**
 * My camera's picture as it was before the effects, small, as a data address: what "Karşılaştır" shows me while I hold
 * it. The others go on seeing the picture with its effects. Null when no camera is running.
 */
export async function originalPicture(): Promise<string | null> {
  try {
    return (await native?.original?.()) ?? null;
  } catch {
    return null;
  }
}

export function beautyStats(): BeautyStats | null {
  try {
    const s = native?.stats?.();
    return s && s.length >= 5 ? { step: s[0], ms: s[1], faces: s[2], meshMs: s[3], frames: s[4] } : null;
  } catch {
    return null;
  }
}

/**
 * Makes the mask known to WebRTC; false where there is none (iOS, web, an APK from before it). The mask runs right
 * after the beauty filter on my camera (it takes over the frame the filter hands on), so it is there only with it.
 */
export function registerMask(): boolean {
  try {
    return registerBeauty() && (native?.registerMask?.() ?? false);
  } catch {
    return false;
  }
}

/** The mask on my camera from its next frame ('off': the frames pass untouched). */
export function setMask(kind: MaskKind) {
  try {
    native?.setMask?.(kind);
  } catch {
    // No mask on this phone.
  }
}

/** My camera's effects in a call, in their order (the mask right after the beauty filter); null without any. */
export function videoEffects(): string[] | null {
  if (!registerBeauty()) return null;
  return registerMask() ? [BEAUTY_EFFECT, MASK_EFFECT] : [BEAUTY_EFFECT];
}

/**
 * The room camera behind the app on iPhone (ios/CameraAway.swift, docs/KAMERA_ARKA_PLAN_IPHONE.md). `window`: the floating picture
 * iOS wants for it (closed: by the person; refused: iOS opened none when the app went away); `locked`: the phone is locked;
 * `taken`: iOS holds the camera back (another app has it, the window is pushed aside) and gives it back by itself.
 */
export type CameraAway = { window: 'none' | 'open' | 'closed' | 'refused'; locked: boolean; taken: boolean };
const awayNative = requireOptionalNativeModule<{
  supported(): boolean;
  allow(on: boolean): void;
  arm(on: boolean): void;
  addListener(event: 'onChange', listener: (e: Partial<CameraAway>) => void): { remove(): void };
}>('SimilarCameraAway');

/** Whether this iPhone lets a camera go on behind the app (iOS 18 or later); false on Android, the web and older builds. */
export const cameraAwaySupported = () => {
  try {
    return awayNative?.supported() === true;
  } catch {
    return false;
  }
};
/** Whether the camera opened next may go on behind the app: only the room's may, never a call's or the studio's. */
export function allowCameraAway(on: boolean) {
  try {
    awayNative?.allow(on);
  } catch {
    // It stops behind the app, as before.
  }
}
/** The room camera is on from now until the returned stop: the window opens by itself when the app goes away. */
export function watchCameraAway(tell: (s: CameraAway) => void): () => void {
  try {
    const sub = awayNative?.addListener('onChange', (e) =>
      tell({ window: e?.window ?? 'none', locked: e?.locked === true, taken: e?.taken === true }),
    );
    awayNative?.arm(true);
    return () => {
      sub?.remove();
      awayNative?.arm(false);
    };
  } catch {
    return () => {};
  }
}
