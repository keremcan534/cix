// Stands in for the phone and the voice server so tests/call-quality.test.ts can drive the real lib/call-media: the
// room is the test's own (globalThis.__callRoom), everything around the camera does nothing.
const nothing = (names) => names.map((n) => `export const ${n} = () => {};`).join('');
const STUBS = {
  '@react-native-async-storage/async-storage': `
    export default { getItem: async (k) => globalThis.__saved?.[k] ?? null, setItem: async (k, v) => void ((globalThis.__saved ??= {})[k] = v) };`,
  'livekit-client': `
    const names = () => new Proxy({}, { get: (_t, k) => String(k) });
    export const ConnectionState = names(), RoomEvent = names();
    export const Track = { Source: names(), Kind: names() };
    export class VideoPreset { constructor(width, height, maxBitrate, maxFramerate) { Object.assign(this, { width, height, encoding: { maxBitrate, maxFramerate } }); } }
    export class Room { constructor(options) { return globalThis.__callRoom(options); } }`,
  '@/lib/camera-effects': nothing(['callCamera', 'effectsOnNewCameras', 'setEffects']),
  '@/lib/media': nothing(['beginCall', 'endCall']),
  '@/lib/room-session': nothing(['holdForCall']),
  '@/lib/webrtc-globals':
    nothing(['endOutput', 'ensureWebRtc', 'leaveOutput', 'micStarted', 'outputRoute']) +
    'export const holdAudio = async () => {}, releaseAudio = async () => {}, setOutput = async () => {}, playRemote = () => () => {};',
};
export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  if (/\/modules\/similar-[a-z-]+$/.test(specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(nothing(['videoEffects', 'darkAtEar'])), shortCircuit: true };
  return next(specifier, context);
}
