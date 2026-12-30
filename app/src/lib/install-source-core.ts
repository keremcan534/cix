// Yükleme kaynağı (server/api/install-source.mjs, docs/YUKLEME_KAYNAGI.md): once, right after the server opened a new
// account on this phone, what Google Play passed with the install is handed to our own server; to nobody else. The rules
// without the phone's parts (lib/install-source), so they are tested with a pretend phone.

/** The account whose answer hasn't reached the server yet: { user, at }. */
export const KEY = 'installSource.waiting';
/** The server takes it this long after the sign-up (install-source.mjs WINDOW). */
export const WINDOW_MS = 48 * 3600_000;

type Waiting = { user: string; at: number };
type Phone = {
  /** Google Play's referrer; throws when Google Play can't say now. */
  referrer: () => Promise<string>;
  send: (referrer: string) => Promise<unknown>;
  /** The account signed in on this phone, null when none. */
  me: () => Promise<string | null>;
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

function waitingOf(raw: string | null): Waiting | null {
  try {
    const w = raw ? (JSON.parse(raw) as Partial<Waiting>) : null;
    return typeof w?.user === 'string' && typeof w.at === 'number' ? { user: w.user, at: w.at } : null;
  } catch {
    return null;
  }
}

export function createInstallSource(phone: Phone, now: () => number = Date.now) {
  let running: Promise<void> | null = null;

  async function hand() {
    const raw = await phone.get(KEY);
    if (raw === null) return;
    const w = waitingOf(raw);
    const age = w ? now() - w.at : -1;
    if (!w || age < 0 || age >= WINDOW_MS) return phone.remove(KEY);
    // Somebody else is signed in now: their account didn't come with this install.
    if ((await phone.me()) !== w.user) return;
    await phone.send(await phone.referrer());
    await phone.remove(KEY);
  }
  /** Sends what waits. A failure keeps it for the next start; nothing here ever reaches the app. */
  const flush = () => (running ??= hand().catch(() => {}).finally(() => (running = null)));

  return {
    flush,
    /** After a sign-in the server answered: only `isNew: true` (it has just opened this account) is a new member. */
    async signedIn(user: unknown, isNew: unknown) {
      if (isNew !== true || typeof user !== 'string' || !user) return;
      try {
        await phone.set(KEY, JSON.stringify({ user, at: now() }));
      } catch {
        return;
      }
      await running;
      await flush();
    },
  };
}
