// Stands in for the phone's modules in tests/outside-call.test.ts and tests/sound-trace.test.ts. `globalThis.__native`: the app's own modules, by name;
// `globalThis.__reports`: what the phone told the server.
const STUBS = {
  'react-native': `
    const ls = new Set();
    export const Platform = { get OS() { return globalThis.__os ?? 'android'; } };
    export const AppState = { currentState: 'active', addEventListener: (_e, l) => (ls.add(l), { remove: () => ls.delete(l) }) };
    globalThis.__appState = (s) => { AppState.currentState = s; ls.forEach((l) => l(s)); };`,
  expo: `export const requireOptionalNativeModule = (name) => globalThis.__native?.[name] ?? null;`,
  '@/lib/api': `export const roomActivity = async (room, a) => (globalThis.__reports.push({ room, ...a }), { ok: true });
    export const soundTrace = async (text) => (globalThis.__reports.push({ text }), { ok: true });`,
  '@/lib/live': `export const liveMode = () => true;`,
  '@/data/mock': `export const isServerId = () => true;`,
};
export async function resolve(specifier, context, next) {
  // Only what the modules under test ask for: lib/room-session and what it needs are the real ones.
  const ours = /outside-call|room-activity|sound-trace|modules\/similar-/.test(context.parentURL ?? '');
  if (specifier in STUBS && (ours || specifier === 'react-native' || specifier === 'expo')) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  if (/\/modules\/similar-[a-z-]+$/.test(specifier)) return next(specifier + '/index.ts', context);
  return next(specifier, context);
}
