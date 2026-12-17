// Hermes's full collection at most once a minute while the app is in front and busy (and Hermes made none of its own
// in that minute), never while a gift or an effect plays, and once on going to the background, so the native copies of
// what React drew are given back; after a room or a call and on going to the background, the allocator's free pages
// back to the phone too (lib/native-gc-core says why). Started once by the root layout.
import { AppState } from 'react-native';

import { fxPlaying } from '@/lib/fx-busy';
import { startCollector, type Collector } from '@/lib/native-gc-core';
import { freePagesAvailable, giveBackFreePages } from '../../modules/similar-memory';

declare const HermesInternal: { getInstrumentedStats?: () => Record<string, unknown> } | undefined;

type IdleHandle = unknown;
const g = globalThis as unknown as {
  gc?: unknown;
  requestIdleCallback?: (fn: () => void, options?: { timeout?: number }) => IdleHandle;
  cancelIdleCallback?: (handle: IdleHandle) => void;
};

let collector: Collector | null = null;

// A count from Hermes's stats: at the top (js_numGCs), or among its collector's own (js_gcSpecific: Hades's
// old-generation collections). null when this engine doesn't give it.
const stat = (key: string) => {
  const s = typeof HermesInternal !== 'undefined' ? HermesInternal?.getInstrumentedStats?.() : undefined;
  const own = s?.js_gcSpecific;
  const n = s?.[key] ?? (own && typeof own === 'object' ? (own as Record<string, unknown>)[key] : undefined);
  return typeof n === 'number' ? n : null;
};

export function startNativeGc(): void {
  if (collector) return;
  collector = startCollector({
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
    // Hermes counts its collections: they follow the JS work that also replaces drawn views.
    work: () => stat('js_numGCs'),
    // Hades (the phones' Hermes collector) counts its old-generation collections apart: the ones that free the copies.
    full: () => stat('js_numOGCollections'),
    // Never in the middle of a gift or an effect (lib/fx-busy): tried again a little later.
    busy: fxPlaying,
    after: (fn, ms) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    },
    state: () => AppState.currentState ?? 'active',
    onState: (fn) => {
      const sub = AppState.addEventListener('change', fn);
      return () => sub.remove();
    },
    // Android APKs with modules/similar-memory; nothing on iOS, the web and older APKs.
    purge: freePagesAvailable ? () => void giveBackFreePages() : null,
  });
}

/**
 * A room or a call let the voice go (lib/webrtc-globals): once the app has settled, a full collection and the allocator's
 * free pages back to the phone, unless `held()` says a voice session runs again by then.
 */
export function afterVoiceEnded(held: () => boolean): void {
  collector?.voiceEnded(held);
}
