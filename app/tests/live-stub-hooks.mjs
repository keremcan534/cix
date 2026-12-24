// Test-only stand-ins for the native and screen-side modules lib/live's modules import (tests/live-account.test.ts,
// tests/live-shop-buy.test.ts, tests/live-room-contrib.test.ts), so their real logic runs under Node. A test registers this file with the list of
// specifiers to stand in (`data`); everything else loads as it is. State the tests drive lives on globalThis.
const mod = (code) => ({ shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(code)}` });

const STUBS = {
  // Different bytes on every call, so two request ids differ unless the code reuses one (api-stub-hooks' are fixed).
  'expo-crypto': `
    let n = 0;
    export const getRandomBytes = (len) => (n++, Uint8Array.from({ length: len }, (_, i) => (i * 37 + n * 101) & 255));`,
  'expo-router': `
    // A screen in front unless the test put it behind another (globalThis.__focused = false).
    export const useIsFocused = () => globalThis.__focused ?? true;
    export const useLocalSearchParams = () => ({});
    export const router = { push: (to) => (globalThis.__routerPushes ??= []).push(to), replace: () => {}, back: () => {} };`,
  // The app's 'change' listeners are kept: globalThis.__appState.change('active') brings it back to the front.
  'react-native': `
    export const Platform = { OS: 'android', select: (o) => o.android ?? o.default };
    export const Alert = { alert: (...a) => void (globalThis.__alerts ??= []).push(a) };
    const A = (globalThis.__appState ??= { listeners: new Set() });
    A.change = (state) => [...A.listeners].forEach((l) => l(state));
    export const Linking = { openURL: async (url) => void (globalThis.__opened ??= []).push(url) };
    export const AppState = {
      currentState: 'active',
      addEventListener: (type, l) => (type === 'change' && A.listeners.add(l), { remove: () => void A.listeners.delete(l) }),
    };
    // The ornaments' clocks (lib/beat): how many steps they took is counted in globalThis.__animated.sets.
    const M = (globalThis.__animated ??= { sets: 0 });
    class Value {
      constructor(v) { this.v = v; }
      setValue(v) { this.v = v; M.sets++; }
      interpolate() { return this; }
    }
    const run = { start: () => {}, stop: () => {} };
    export const Animated = { Value, timing: () => run, multiply: (a) => a, add: (a) => a, modulo: (a) => a };`,
  'expo-notifications': `
    const n = (globalThis.__notifications ??= { token: 'fcm-token-1', listeners: 0 });
    const sub = () => (n.listeners++, { remove: () => void n.listeners-- });
    export const AndroidImportance = { MAX: 5, HIGH: 4 };
    export const AndroidNotificationVisibility = { PUBLIC: 1 };
    export const setNotificationChannelAsync = async () => null;
    export const setNotificationHandler = () => {};
    export const getPermissionsAsync = async () => ({ granted: true, canAskAgain: true });
    export const requestPermissionsAsync = async () => ({ granted: true });
    export const getDevicePushTokenAsync = async () => ({ type: 'android', data: n.token });
    export const addPushTokenListener = () => sub();
    export const addNotificationResponseReceivedListener = () => sub();
    // The tap that opened the app, when the test put one there (globalThis.__notifications.tapped).
    export const getLastNotificationResponse = () => n.tapped ?? null;
    export const clearLastNotificationResponse = () => void (n.tapped = null);`,
  // lib/live itself: the signed-in account, which the test switches (globalThis.__live.switchTo).
  '@/lib/live': `
    const L = (globalThis.__live ??= { id: 'A', listeners: new Set() });
    L.switchTo = (id) => { L.id = id; L.listeners.forEach((l) => l()); };
    export const myServerId = () => L.id;
    export const onAccountChange = (l) => (L.listeners.add(l), () => void L.listeners.delete(l));
    export const liveMode = () => true;
    export const message = (e) => (e instanceof Error ? e.message : String(e));
    export const rememberUser = () => {};
    export const toLocal = (id) => (id === L.id ? 'me' : id);
    export const toServer = (id) => (id === 'me' ? L.id : id);
    export const loadProfile = async () => null;
    export const applyServerUser = () => {};
    export const expectReturn = () => {};
    export const once = (key, run) => run('ref-' + key);
    export const liveCalls = () => true;
    export const refreshWallet = async () => {};
    export const roomOf = (r) => r;
    export const refreshServerRoom = async (id) => ({ id });
    // lib/live's own reads of my Gelir numbers (refreshEarnings): the test hands them over (globalThis.__live.earnings).
    L.earnings ??= new Set();
    export const onEarningsRead = (l) => (L.earnings.add(l), () => void L.earnings.delete(l));`,
  '@/data/catalog': `
    export const ROOM_THEMES = [];
    export const roomCoverUrl = () => null;`,
  '@/data/mock': `
    export const isServerId = (id) => /^[0-9a-f-]{36}$/.test(id);
    export const putServerRoom = (r) => r;
    export const putServerUser = (u) => u;
    export const serverUserKnown = () => true;
    export const setServerFace = () => {};`,
  '@/lib/live/catalog-live': `
    export const giftById = () => undefined;
    export const liveRules = () => null;
    export const noteLiveRate = () => {};
    export const rateChangedMessage = () => '';
    export const refreshLiveCatalog = async () => {};
    export const restoreLiveCatalog = async () => {};
    export const liveCatalogStale = () => false;
    export const liveCatalogV = () => 0;`,
  '@/lib/live/looks': `
    export const noteMarksRefused = () => {};
    export const setLooksSelf = () => {};`,
  '@/lib/mark-store': `export const applyMarkNews = () => {};`,
  // The live line (lib/live/live-line): the test opens and drops it (globalThis.__line.open) and sends its events
  // (globalThis.__line.emit).
  '@/lib/live/live-line': `
    const L = (globalThis.__line ??= { open: true, listeners: new Set() });
    L.emit = (e) => [...L.listeners].forEach((l) => l(e));
    export const lineOpen = () => L.open;
    export const onLine = (fn) => (L.listeners.add(fn), () => void L.listeners.delete(fn));`,
  // Çantam and the Rütbe read again (lib/live/bag, lib/live/rank): the test counts the reads.
  '@/lib/live/bag': `export const refreshBag = async () => void (globalThis.__rereads ??= []).push('bag');`,
  '@/lib/live/rank': `export const refreshRank = async () => void (globalThis.__rereads ??= []).push('rank');`,
  // A lib/live hook run without a screen (tests/live-room-contrib.test.ts): useState, useRef and useEffect as React runs
  // them, one component per mount, drawn again at once when its state changes. globalThis.__hooks.mount(hook) draws it
  // and runs its effects; the result counts the draws, draws it again on demand (its parent drew) and unmounts it.
  // Called as a plain function, outside a mount (tests/cilve-live.test.ts): each effect runs at once and its cleanup is
  // kept in globalThis.__effects for the test to run; a store hook gives its snapshot.
  react: `
    const H = (globalThis.__hooks ??= {});
    let drawing = null;
    const slot = (make) => {
      if (!drawing) throw new Error('a hook outside a draw');
      const i = drawing.at++;
      return (drawing.slots[i] ??= make());
    };
    const plainEffects = (globalThis.__effects ??= []);
    export const useSyncExternalStore = (_subscribe, snapshot) => snapshot();
    export function useState(first) {
      if (!drawing) return [typeof first === 'function' ? first() : first, () => {}];
      const c = drawing;
      const s = slot(() => ({ v: typeof first === 'function' ? first() : first }));
      s.set ??= (next) => {
        const v = typeof next === 'function' ? next(s.v) : next;
        if (Object.is(v, s.v)) return;
        s.v = v;
        c.draw();
      };
      return [s.v, s.set];
    }
    export const useCallback = (f) => f;
    export const useMemo = (f) => f();
    export const useRef = (first) => (drawing ? slot(() => ({ current: first })) : { current: first });
    export function useEffect(run, deps) {
      if (!drawing) {
        const off = run();
        if (typeof off === 'function') plainEffects.push(off);
        return;
      }
      const c = drawing;
      const s = slot(() => ({}));
      if (s.deps && deps && deps.length === s.deps.length && deps.every((d, i) => Object.is(d, s.deps[i]))) return;
      s.deps = deps;
      c.effects.push(() => {
        s.undo?.();
        s.undo = run();
      });
    }
    H.mount = (hook) => {
      const c = { slots: [], at: 0, effects: [], draws: 0, value: undefined, on: true };
      c.draw = () => {
        if (!c.on) return;
        c.at = 0;
        drawing = c;
        try {
          c.value = hook();
        } finally {
          drawing = null;
        }
        c.draws++;
        c.effects.splice(0).forEach((run) => run());
      };
      c.draw();
      return {
        get value() { return c.value; },
        get draws() { return c.draws; },
        draw: () => c.draw(),
        unmount: () => {
          c.on = false;
          c.slots.forEach((s) => s.undo?.());
        },
      };
    };`,
  // In sight unless the test covers it (globalThis.__inSight = false).
  '@/lib/motion-scope': `export const useInSight = () => globalThis.__inSight ?? true;`,
  // The timed reads (lib/live/while-active), run by the test: globalThis.__timedReads.run(ms) runs the reads made
  // every `ms`, as if that time had passed with the app on screen.
  '@/lib/live/while-active': `
    const reads = new Set();
    globalThis.__timedReads = { run: (ms) => [...reads].filter((r) => r.ms === ms).forEach((r) => r.read()) };
    export const BACK_GAP_MS = 10_000;
    export function everyWhileActive(read, ms) {
      const r = { read, ms };
      reads.add(r);
      return () => void reads.delete(r);
    }`,
};

let use = new Set();
export async function initialize(data) {
  use = new Set(data ?? []);
}

export async function resolve(specifier, context, next) {
  if (use.has(specifier) && specifier in STUBS) return mod(STUBS[specifier]);
  return next(specifier, context);
}
