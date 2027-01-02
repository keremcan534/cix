// Stands in for the phone so tests/call-closing.test.ts can run a call's media (lib/call-media) and the phone's audio session
// (lib/webrtc-globals). What the test plays is on globalThis: __newRoom, __startSession.
const STUBS = {
  'react-native': `
    export const Platform = { OS: 'android' };
    export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
    export const AppRegistry = { registerHeadlessTask() {} };`,
  expo: `export const requireOptionalNativeModule = () => null;`,
  '@react-native-async-storage/async-storage': `export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };`,
  'expo-audio': `export const createAudioPlayer = () => ({}), setAudioModeAsync = async () => {}, setIsAudioActiveAsync = async () => {};`,
  '@livekit/react-native': `
    export const registerGlobals = () => {}, setupIOSAudioManagement = () => {};
    export const AudioSession = { startAudioSession: () => globalThis.__startSession(), stopAudioSession: async () => {}, setAppleAudioConfiguration: async () => {}, selectAudioOutput: async () => {} };`,
  '@livekit/react-native-webrtc': `export const AudioDeviceModule = {};`,
  'livekit-client': `
    const names = () => new Proxy({}, { get: (_t, k) => String(k) });
    export const ConnectionState = names(), RoomEvent = names();
    export const Track = { Source: names(), Kind: names() };
    export class VideoPreset {}
    export class Room { constructor() { return globalThis.__newRoom(); } }`,
};
export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  if (/\/modules\/similar-[a-z-]+$/.test(specifier)) return next(specifier + '/index.ts', context);
  return next(specifier, context);
}
