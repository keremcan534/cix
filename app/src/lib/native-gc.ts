// Hermes's full collection at most once a minute while the app is in front and busy, and once on going to the
// background, so the native copies of what React drew are given back (lib/native-gc-core says why). Started once by
// the root layout.
import { AppState } from 'react-native';

import { startCollector } from '@/lib/native-gc-core';

declare const HermesInternal: { getInstrumentedStats?: () => Record<string, number | undefined> } | undefined;

type IdleHandle = unknown;
const g = globalThis as unknown as {
  gc?: unknown;
  requestIdleCallback?: (fn: () => void, options?: { timeout?: number }) => IdleHandle;
  cancelIdleCallback?: (handle: IdleHandle) => void;
};

let stop: (() => void) | null = null;

export function startNativeGc(): void {
  if (stop) return;
  stop = startCollector({
    // Hermes has it on phones (release builds too); the web and other engines don't, and nothing is started there.
    gc: typeof g.gc === 'function' ? () => (g.gc as () => void)() : null,
    every: (fn, ms) => {
      const t = setInterval(fn, ms);
      return () => clearInterval(t);
    },
    // Idle: after the frame's work and any running gesture; at most ten seconds late.
    idle: (fn) => {
      if (typeof g.requestIdleCallback === 'function') {
        const handle = g.requestIdleCallback(fn, { timeout: 10_000 });
        return () => g.cancelIdleCallback?.(handle);
      }
      const t = setTimeout(fn, 0);
      return () => clearTimeout(t);
    },
    // Hermes counts its young collections: they follow the JS work that also replaces drawn views.
    work: () => {
      const n = typeof HermesInternal !== 'undefined' ? HermesInternal?.getInstrumentedStats?.().js_numGCs : undefined;
      return typeof n === 'number' ? n : null;
    },
    state: () => AppState.currentState ?? 'active',
    onState: (fn) => {
      const sub = AppState.addEventListener('change', fn);
      return () => sub.remove();
    },
  });
}
