// Reklam ölçümü (docs/REKLAM_OLCUMU.md): the rules of what TikTok is told, without the phone's parts (lib/ad-measure), so
// they are tested with a pretend sender. Two things only: the SDK's own first-open event and one registration for each
// account the server has just opened. Nothing starts, is read or is kept for later without the person's permission.

export const KEYS = {
  /** 'on' / 'off': the person's answer on this phone. Missing = never asked = off. */
  consent: 'adMeasure.consent',
  /** When this phone first opened a build that measures, and whether it was a new install then (not an update). */
  first: 'adMeasure.first',
  /** The accounts whose registration was handed over; stays on the phone. */
  done: 'adMeasure.registered',
} as const;

/** A permission given later than this after the first open no longer reports a first open. */
export const INSTALL_WINDOW_MS = 24 * 3600_000;
const DONE_MAX = 50;

export type AdSender = {
  /** This build may measure (store build, key in it). */
  ready: () => boolean;
  freshInstall: () => boolean;
  start: (install: boolean) => Promise<boolean>;
  registration: () => Promise<boolean>;
  stop: () => Promise<void>;
};
export type AdStore = { get: (key: string) => Promise<string | null>; set: (key: string, value: string) => Promise<void> };
type First = { at: number; fresh: boolean };

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export function createAdMeasure({ sender, store, now = Date.now }: { sender: AdSender; store: AdStore; now?: () => number }) {
  let allowed = false;
  let running = false;
  let offered = false;
  /** Set by a press, so a slower read of the saved answer never takes it back. */
  let answered = false;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((fn) => fn());

  // One step at a time, and a failure in one never reaches the app or the next.
  let line: Promise<unknown> = Promise.resolve();
  const queue = (step: () => Promise<void>) => {
    const p = line.then(step).catch(() => {});
    line = p;
    return p;
  };

  async function firstOpen(): Promise<First> {
    const raw = await store.get(KEYS.first);
    if (raw !== null) {
      const v = parse(raw) as Partial<First> | null;
      return { at: Number(v?.at) || 0, fresh: v?.fresh === true };
    }
    const first = { at: now(), fresh: sender.freshInstall() };
    await store.set(KEYS.first, JSON.stringify(first));
    return first;
  }

  async function start() {
    if (running || !allowed) return;
    const first = await firstOpen().catch(() => ({ at: 0, fresh: false }));
    const age = now() - first.at;
    const started = await sender.start(first.fresh && age >= 0 && age < INSTALL_WINDOW_MS);
    // Taken back while it was starting.
    if (!allowed) return sender.stop();
    running = started;
  }

  return {
    /** At launch: reads the answer and goes on measuring if it was yes. */
    boot: () =>
      queue(async () => {
        if (!sender.ready()) return;
        offered = true;
        // Noted even without permission (it stays on the phone): an update must never look like a new install later.
        await firstOpen().catch(() => {});
        const saved = await store.get(KEYS.consent).catch(() => null);
        if (!answered) allowed = saved === 'on';
        tell();
        await start();
      }),

    /** The person's answer; "no" stops at once, also what still waits in line. */
    setAllowed(v: boolean) {
      if (!offered) return Promise.resolve();
      answered = true;
      allowed = v;
      tell();
      return queue(async () => {
        // A later press is in line too: only the last answer counts.
        if (allowed !== v) return;
        if (!v) {
          running = false;
          await sender.stop().catch(() => {});
          return store.set(KEYS.consent, 'off');
        }
        try {
          await store.set(KEYS.consent, 'on');
        } catch {
          // A yes that can't be remembered isn't used.
          allowed = false;
          return tell();
        }
        await start();
      });
    },

    /**
     * After a sign-in the server answered. `isNew` is its own word that it has just opened this account; anything but
     * true (an old account, one taken back, a password sign-in, an older server) is no registration.
     */
    signedIn: (accountId: unknown, isNew: unknown) =>
      queue(async () => {
        if (isNew !== true || typeof accountId !== 'string' || !accountId || !allowed || !running) return;
        const saved = parse(await store.get(KEYS.done));
        const done = Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : [];
        if (done.includes(accountId)) return;
        // Written first: if the app closes in between, one is lost rather than counted twice.
        await store.set(KEYS.done, JSON.stringify([...done, accountId].slice(-DONE_MAX)));
        if (allowed) await sender.registration();
      }),

    offered: () => offered,
    allowed: () => allowed,
    onChange(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
