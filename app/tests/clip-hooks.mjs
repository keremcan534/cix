// Stands in for the phone so tests/clip-players.test.ts can run the game sounds (lib/table-sound) and count expo-audio's players.
const STUBS = {
  'react-native': `export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) }; export const Platform = { OS: 'android' };`,
  '@react-native-async-storage/async-storage': `export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };`,
  'expo-audio': `
    export const setAudioModeAsync = async () => {};
    export const createAudioPlayer = (source, options) => globalThis.__newPlayer(source, options);`,
};
export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  return next(specifier, context);
}
