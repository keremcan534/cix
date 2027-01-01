// Stands in for the phone's modules so tests/mic-yield.test.ts and tests/phone-sound.test.ts can drive the real voice
// engine (lib/livekit-engine). `globalThis.__native`: the app's own Android modules a test plays, by name.
const STUBS = {
  'react-native': `
    export const NativeEventEmitter = class {}, NativeModules = {}, Animated = { Value: class {} }, Easing = {};
    const ls = new Set();
    export const Platform = { get OS() { return globalThis.__os ?? 'android'; } };
    export const AppState = { currentState: 'active', addEventListener: (_e, l) => (ls.add(l), { remove: () => ls.delete(l) }) };
    globalThis.__appState = (s) => { AppState.currentState = s; ls.forEach((l) => l(s)); };`,
  expo: `export const requireOptionalNativeModule = (name) => globalThis.__native?.[name] ?? null;`,
  'expo-crypto': `export const getRandomBytes = (n) => new Uint8Array(n), digestStringAsync = async () => '', CryptoDigestAlgorithm = {};`,
  'livekit-client': `
    const names = () => new Proxy({}, { get: (_t, k) => String(k) });
    export const ConnectionState = names(), DisconnectReason = names(), RoomEvent = names();
    export const Track = { Source: names(), Kind: names() };
    export const VideoPresets = { h360: { resolution: { h: 360 } }, h540: { resolution: { h: 540 } }, h720: { resolution: { h: 720 } } };
    export const VideoQuality = { LOW: 0, MEDIUM: 1, HIGH: 2 };
    export class Room { constructor(options) { return globalThis.__newRoom(options); } }`,
};
export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  // modules/<name> is a folder with an index.ts (Metro finds it; Node asks for the file).
  if (/\/modules\/similar-[a-z-]+$/.test(specifier)) return next(specifier + '/index.ts', context);
  return next(specifier, context);
}
