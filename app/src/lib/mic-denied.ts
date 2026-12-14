// Whether starting the microphone failed because the phone refused it (lib/livekit-engine → "Mikrofon izni yok").
// Browsers reject with an Error named NotAllowedError; react-native-webrtc rejects with a plain object
// { name: 'SecurityError', message: 'Permission denied.' }, which String() turns into "[object Object]": on a phone a
// refusal was never seen as one (and iPhone never asks a second time).
export function micDenied(e: unknown): boolean {
  const o = (e && typeof e === 'object' ? e : {}) as { name?: unknown; message?: unknown };
  const name = typeof o.name === 'string' ? o.name : '';
  const message = typeof o.message === 'string' ? o.message : typeof e === 'string' ? e : '';
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError' || /permission/i.test(message);
}
