// A voice clip on the screen (a voice message, a voice intro) and its player. The player is made at the first tap, not
// with the bubble: each one of expo-audio's is a whole media player of the phone that loads its file at once and, from
// then until it is let go, wakes the app's main thread twice a second, playing or not. A chat full of voice messages held
// one for every line, for as long as it was open.
export type ClipStatus = { playing: boolean; duration: number; currentTime: number; isLoaded: boolean; isBuffering: boolean; didJustFinish: boolean };
export type ClipDevice = {
  currentStatus: ClipStatus;
  addListener(event: 'playbackStatusUpdate', l: (s: ClipStatus) => void): { remove(): void };
};
export type Clip<D> = {
  status(): ClipStatus;
  subscribe(l: () => void): () => void;
  /** Its player, made now if there is none. */
  open(): D;
  /** Its player if it has one. */
  now(): D | null;
  close(): void;
};
const REST: ClipStatus = { playing: false, duration: 0, currentTime: 0, isLoaded: false, isBuffering: false, didJustFinish: false };

/** The clip heard to its end last: its player stays for another listen until the next one ends. */
let heard: { status(): ClipStatus; close(): void } | null = null;

export function newClip<D extends ClipDevice>(make: () => D, drop: (d: D) => void): Clip<D> {
  const ls = new Set<() => void>();
  let device: D | null = null;
  let sub: { remove(): void } | null = null;
  let st = REST;
  const show = (next: ClipStatus) => {
    st = next;
    ls.forEach((l) => l());
  };
  const clip: Clip<D> = {
    status: () => st,
    subscribe(l) {
      ls.add(l);
      return () => void ls.delete(l);
    },
    now: () => device,
    open() {
      if (device) return device;
      const d = (device = make());
      sub = d.addListener('playbackStatusUpdate', (s) => {
        if (device !== d) return;
        if (s.didJustFinish && heard !== clip) {
          const last = heard;
          heard = clip;
          if (last && !last.status().playing) last.close();
        }
        show(s);
      });
      show(d.currentStatus);
      return d;
    },
    close() {
      if (heard === clip) heard = null;
      const d = device;
      if (!d) return;
      device = null;
      sub?.remove();
      sub = null;
      drop(d);
      // Its real length was read from the file: the clock keeps it.
      show({ ...REST, duration: st.duration });
    },
  };
  return clip;
}
