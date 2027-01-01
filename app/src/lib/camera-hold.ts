// iOS keeps my room camera from me for a while: another app has it, or the floating window is pushed aside
// (lib/cam-away-ios). The camera stays wanted, as iOS gives it back only to one that is still running, but its picture
// stops going out: the others see my photo, not a frozen face, until iOS gives it back.
type Held = { pauseUpstream(): Promise<void>; resumeUpstream(): Promise<void> };

export function createCameraHold(track: () => Held | undefined, fail: (e: unknown) => void) {
  let on = false;
  const tell = () => {
    const t = track();
    if (t) (on ? t.pauseUpstream() : t.resumeUpstream()).catch(fail);
  };
  return {
    set(next: boolean) {
      if (next === on) return;
      on = next;
      tell();
    },
    /** The camera was published anew: held too, if it is to be. */
    again() {
      if (on) tell();
    },
  };
}
