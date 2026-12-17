// The app's imperative router: Expo Router's `router`, but a call made while navigation isn't up waits instead of
// throwing. Every file takes `router` from here, never from 'expo-router' (eslint.config.js keeps it so).
//
// Why: Expo Router's `router` works only while the navigation container is mounted (its bridge binds it in a layout
// effect, after the screens' own layout effects, and unbinds it on unmount). Before that, every call throws "The
// imperative router is unavailable before the first render has finished." Android ends the app's Activity while it
// is in the background (low memory; Geliştirici seçenekleri › "Etkinlikleri saklama" does it every time) but keeps
// the JS running: the React tree is unmounted, the router unbound, and a listener that is still there (AppState
// 'active', a notification tap, the room bubble's tap, a timer) or an effect of the tree mounting again navigated
// into that gap. An error thrown there inside the tree took the whole app to the root error screen ("Bir şeyler ters
// gitti", 17 Dec 2026).
//
// Here: a call while navigation is known to be down is kept and runs as soon as the root navigation has its state
// (NavigationReady in app/_layout calls setNavigationReady). A call that still meets the unbound router (any gap this
// flag doesn't see) is kept the same way instead of throwing. Waiting calls run in order; one older than WAIT_MS is
// dropped (a navigation the user no longer expects), and at most MAX_WAITING are kept.
// eslint-disable-next-line no-restricted-imports -- the one place that wraps it
import { router as expoRouter } from 'expo-router';

type ExpoRouter = typeof expoRouter;
type Queued = 'push' | 'replace' | 'navigate' | 'dismiss' | 'dismissAll' | 'dismissTo' | 'back' | 'setParams';

const WAIT_MS = 30_000;
const MAX_WAITING = 8;
// A call that met the unbound router while the root layout still counts navigation as up is tried again this often.
const RETRY_MS = 100;

// 'down' only between the root layout's unmount and its navigation having state again (NavigationReady).
let state: 'unknown' | 'ready' | 'down' = 'unknown';
const waiting: { run: () => void; at: number }[] = [];
let retry: ReturnType<typeof setTimeout> | null = null;

/** Expo Router's "not mounted yet / any more" error (global-state/router.js throwBeforeFirstRender). */
export const isRouterNotReady = (error: unknown) =>
  error instanceof Error && error.message.includes('imperative router is unavailable before the first render');

/** Runs one navigation; false if the router wasn't there for it. Any other error is the caller's, as before. */
function attempt(run: () => void): boolean {
  try {
    run();
    return true;
  } catch (e) {
    if (isRouterNotReady(e)) return false;
    throw e;
  }
}

function retrySoon() {
  if (retry || state === 'down') return;
  retry = setTimeout(() => {
    retry = null;
    flush();
  }, RETRY_MS);
}

/** Runs what waited, in order, until the router turns out to be missing again. */
function flush() {
  if (state === 'down') return;
  while (waiting.length) {
    const w = waiting[0];
    if (Date.now() - w.at > WAIT_MS) {
      waiting.shift();
      continue;
    }
    let done: boolean;
    try {
      done = attempt(w.run);
    } catch (e) {
      // A waited navigation that fails for its own reason (a route gone meanwhile) is dropped, not retried forever.
      waiting.shift();
      console.warn('[yönlendirme]', e instanceof Error ? e.message : String(e));
      continue;
    }
    if (!done) return retrySoon();
    waiting.shift();
  }
}

function call(run: () => void) {
  // Something already waits: this one goes after it, so the order the app asked for is kept.
  if (state !== 'down' && !waiting.length && attempt(run)) return;
  if (waiting.length >= MAX_WAITING) waiting.shift();
  waiting.push({ run, at: Date.now() });
  flush();
}

/** The root navigation has its state (true) or is gone (false: the tree unmounted). True runs what waited. */
export function setNavigationReady(ready: boolean) {
  state = ready ? 'ready' : 'down';
  if (ready) flush();
}

/** How many navigations are waiting (tests, diagnostics). */
export const waitingNavigations = () => waiting.length;

const queued =
  <K extends Queued>(name: K) =>
  (...args: Parameters<ExpoRouter[K]>): void =>
    call(() => (expoRouter[name] as (...a: Parameters<ExpoRouter[K]>) => unknown)(...args));

// Questions about the stack have no answer while it is down: "no" (the callers' fallbacks then wait like the rest).
const asked =
  <K extends 'canGoBack' | 'canDismiss'>(name: K) =>
  (): boolean => {
    if (state === 'down') return false;
    try {
      return (expoRouter[name] as () => boolean)();
    } catch (e) {
      if (isRouterNotReady(e)) return false;
      throw e;
    }
  };

export const router = {
  push: queued('push'),
  replace: queued('replace'),
  navigate: queued('navigate'),
  dismiss: queued('dismiss'),
  dismissAll: queued('dismissAll'),
  dismissTo: queued('dismissTo'),
  back: queued('back'),
  setParams: queued('setParams'),
  canGoBack: asked('canGoBack'),
  canDismiss: asked('canDismiss'),
};
