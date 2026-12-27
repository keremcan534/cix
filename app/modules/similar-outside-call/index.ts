// iPhone: whether a call outside the app goes on (lib/outside-call). Android's is in modules/similar-room-service; an older
// build and the web have none.
import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{
  watch(on: boolean): void;
  look(): void;
  addListener(event: 'onCall', listener: (e: { on?: unknown }) => void): { remove(): void };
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
