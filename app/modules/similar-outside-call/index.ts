// iPhone: whether a call outside the app goes on (lib/outside-call). Android's is in modules/similar-room-service; an older
// build and the web have none.
import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{
  watch(on: boolean): void;
  look(): void;
  /** Missing in builds before 31 Dec 2026. */
  trace?(on: boolean): void;
  addListener(event: 'onCall', listener: (e: { on?: unknown }) => void): { remove(): void };
  addListener(event: 'onSound', listener: (e: { at?: unknown; what?: unknown }) => void): { remove(): void };
}>('SimilarOutsideCall');

/** Tells on every change until `stop`, and once at the start and on each `look`. */
export function watchIosCalls(listener: (on: boolean) => void): { look(): void; stop(): void } {
  try {
    const sub = native?.addListener('onCall', (e) => listener(e?.on === true));
    native?.watch(true);
    return {
      look: () => native?.look(),
      stop: () => {
        sub?.remove();
        native?.watch(false);
      },
    };
  } catch {
    return { look: () => {}, stop: () => {} };
  }
}

/** How the phone's sound changes, from now until the function given back is called; undefined where it can't be read. */
export function traceIosSound(listener: (at: number, what: string) => void): (() => void) | undefined {
  if (!native?.trace) return undefined;
  try {
    const sub = native.addListener('onSound', (e) => {
      if (typeof e?.at === 'number' && typeof e.what === 'string') listener(e.at, e.what);
    });
    native.trace(true);
    return () => {
      sub.remove();
      native.trace?.(false);
    };
  } catch {
    return undefined;
  }
}
