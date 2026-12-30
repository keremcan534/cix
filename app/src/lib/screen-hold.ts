// The screen stays on while somebody holds it (a room, messages, a video call): owners, 11 and 30 Dec 2026, on both phones.
// Saying it once wasn't enough: Android rebuilds the app's window while the app is away (Samsung) and the new window
// doesn't have it, and on iPhone it is one switch for the whole app that anything in it may turn off. So it is said again
// every few seconds while the app is on screen, and at once on the way back. Pure, so tests can read it; the phone's part
// is in lib/keep-awake-focus.

/** Well inside the shortest sleep time a phone offers (15 seconds). */
export const AGAIN_MS = 4_000;

export function createScreenHold(phone: { set: (on: boolean, again: boolean) => void; active: () => boolean }) {
  const holders = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;
  const look = () => {
    if (holders.size && phone.active()) phone.set(true, true);
  };
  return {
    hold(tag: string) {
      const first = !holders.size;
      holders.add(tag);
      if (!first) return;
      phone.set(true, false);
      timer = setInterval(look, AGAIN_MS);
    },
    release(tag: string) {
      if (!holders.delete(tag) || holders.size) return;
      clearInterval(timer);
      timer = undefined;
      phone.set(false, false);
    },
    look,
  };
}
