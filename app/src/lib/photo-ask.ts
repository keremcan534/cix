// Asking where a photo comes from (owners, 30 Dec 2026: the camera first, so a photo can be taken on the spot). The
// phone's own gallery can't be given a camera tile, so the app asks first: Kamera, then Galeri. Plain logic, no phone
// here (tests/photo-ask.test.ts); the sheet and the phone's side are components/photo-picker.

/**
 * One question at a time. `closed` is the sheet's onClose, which comes before the button's own work (at once on Android,
 * after the sheet has gone on iPhone: lib/sheet-gap), so it counts as "backed out" only `wait` ms later.
 */
export function photoAsk<T>(wait: number) {
  let answer: ((v: T | null) => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = (v: T | null) => {
    clearTimeout(timer);
    const tell = answer;
    answer = null;
    tell?.(v);
  };
  return {
    open(): Promise<T | null> {
      settle(null);
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
    choose: (v: T) => settle(v),
    closed() {
      clearTimeout(timer);
      timer = setTimeout(() => settle(null), wait);
    },
  };
}

type Taken<A> = { canceled: boolean; assets?: A[] | null };
export type CameraPhone<A> = {
  /** My camera is on in a video call or on a room's camera seat: a second one would take it away. */
  inUse: () => boolean;
  allowed: () => Promise<boolean>;
  launch: () => Promise<Taken<A>>;
  say: (what: 'inUse' | 'denied' | 'failed') => void;
};

/** Opens the camera; the photo taken, or null when there is none (the reason was said, unless they just backed out). */
export async function takePhoto<A>(phone: CameraPhone<A>): Promise<A | null> {
  if (phone.inUse()) return (phone.say('inUse'), null);
  try {
    if (!(await phone.allowed())) return (phone.say('denied'), null);
    const res = await phone.launch();
    return res.canceled ? null : (res.assets?.[0] ?? null);
  } catch {
    phone.say('failed');
    return null;
  }
}

/** The photo in expo-image-picker's getPendingResultAsync answer (null, a result or an error), if it holds one. */
export function leftPhoto<A extends { uri: string; type?: string | null }>(res: Taken<A> | { code: string; message: string } | null): A | null {
  if (!res || !('canceled' in res) || res.canceled) return null;
  const a = res.assets?.[0];
  return a && a.type === 'image' ? a : null;
}
