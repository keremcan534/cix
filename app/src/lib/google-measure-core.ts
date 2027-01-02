// Google ölçümü (docs/GOOGLE_OLCUMU.md): what Google Analytics is told and when, without the phone's parts
// (lib/google-measure), so it is tested with a pretend sender. Event names alone (a gift also says paid or free): no value, no
// person, no room. Nothing is
// sent, and nothing is kept to be sent later, without the person's permission; what happened before it never goes.

export type MeasureEvent = 'sign_up' | 'room_join' | 'room_10min' | 'gift_sent' | 'coin_store_view' | 'begin_checkout' | 'sc_first_paid_topup';

/** A gift's one word; nothing else ever goes with an event. */
export type GiftKind = 'paid' | 'free';
type Plain = Exclude<MeasureEvent, 'sign_up' | 'sc_first_paid_topup'>;

let sink: ((name: Plain, kind?: GiftKind) => void) | null = null;
/** Called where something happens (rooms, gifts, Jeton Yükle); goes nowhere in a build that doesn't measure, never throws. */
export function noteMeasure(name: Plain, kind?: GiftKind) {
  try {
    sink?.(name, kind);
  } catch {
    // Measuring only.
  }
}
export const bindMeasure = (to: typeof sink) => void (sink = to);

export const KEYS = {
  /** { on, at }: the person's answer on this phone and when. Missing = never asked = off. */
  consent: 'googleMeasure.consent',
  /** The accounts whose sign-up was handed over; stays on the phone. */
  signups: 'googleMeasure.signups',
  /** Per account: the reference its first payment is asked with, then 'done'. */
  topup: 'googleMeasure.topup',
} as const;

const KEEP = 50;
export const TEN_MIN_MS = 600_000;

/** The server's word on an account's first real payment (server/api/first-topup.mjs). `over`: nothing will ever come. */
export type TopupAnswer = { first: boolean; over: boolean };
export type MeasureSender = {
  ready: () => boolean;
  allow: (on: boolean) => Promise<boolean>;
  log: (name: MeasureEvent, kind: GiftKind | null) => Promise<boolean>;
};
export type MeasureDeps = {
  sender: MeasureSender;
  store: { get: (key: string) => Promise<string | null>; set: (key: string, value: string) => Promise<void> };
  /** Asks our server whether this account has just made its first real payment; `age`: seconds since the permission. */
  askTopup: (ref: string, age: number) => Promise<TopupAnswer>;
  me: () => string | null;
  newRef: () => string;
  now?: () => number;
};

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export function createGoogleMeasure({ sender, store, askTopup, me, newRef, now = Date.now }: MeasureDeps) {
  let allowed = false;
  let since = 0;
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

  async function start() {
    if (running || !allowed) return;
    const started = await sender.allow(true);
    // Taken back while it was starting.
    if (!allowed) return void (await sender.allow(false));
    running = started;
  }
  const send = async (name: MeasureEvent, kind: GiftKind | null = null) => void (allowed && running && (await sender.log(name, kind)));

  async function topup() {
    const id = me();
    if (!id || !allowed || !running) return;
    const saved = parse(await store.get(KEYS.topup));
    const all = new Map<string, string>(Array.isArray(saved) ? saved.filter((x): x is [string, string] => Array.isArray(x) && x.length === 2 && x.every((y) => typeof y === 'string')) : []);
    const put = (v: string) => {
      all.delete(id);
      all.set(id, v);
      return store.set(KEYS.topup, JSON.stringify([...all].slice(-KEEP)));
    };
    let ref = all.get(id);
    if (ref === 'done') return;
    if (!ref) {
      ref = newRef();
      // Kept before it is asked: an answer lost on the way is asked for again with the same reference, and only it gets a yes.
      await put(ref);
    }
    const age = Math.floor((now() - since) / 1000);
    if (age < 0) return;
    const a = await askTopup(ref, age);
    // Another account signed in meanwhile: the answer was the first one's.
    if (me() !== id || (!a.first && !a.over)) return;
    // Written first: if the app closes in between, one is lost rather than counted twice.
    await put('done');
    if (a.first) await send('sc_first_paid_topup');
  }

  return {
    /** At launch: reads the answer and goes on measuring if it was yes. */
    boot: () =>
      queue(async () => {
        if (!sender.ready()) return;
        offered = true;
        const saved = parse(await store.get(KEYS.consent).catch(() => null)) as { on?: unknown; at?: unknown } | null;
        if (!answered && saved?.on === true && typeof saved.at === 'number') {
          allowed = true;
          since = saved.at;
        }
        tell();
        await start();
      }),

    /** The person's answer; "no" stops at once, also what still waits in line. */
    setAllowed(v: boolean) {
      if (!offered) return Promise.resolve();
      answered = true;
      if (v && !allowed) since = now();
      allowed = v;
      const at = since;
      tell();
      return queue(async () => {
        // A later press is in line too: only the last answer counts.
        if (allowed !== v) return;
        if (!v) {
          running = false;
          await sender.allow(false).catch(() => {});
          return store.set(KEYS.consent, JSON.stringify({ on: false, at: now() }));
        }
        try {
          await store.set(KEYS.consent, JSON.stringify({ on: true, at }));
        } catch {
          // A yes that can't be remembered isn't used.
          allowed = false;
          return tell();
        }
        await start();
      });
    },

    /** One event, now. Dropped without permission. */
    note(name: Plain, kind?: GiftKind) {
      if (allowed) void queue(() => send(name, kind));
    },

    /** After a sign-in the server answered. Only `isNew: true`, its own word that it has just opened this account, counts. */
    signedIn: (accountId: unknown, isNew: unknown) =>
      queue(async () => {
        if (isNew !== true || typeof accountId !== 'string' || !accountId || !allowed || !running) return;
        const saved = parse(await store.get(KEYS.signups));
        const done = Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : [];
        if (done.includes(accountId)) return;
        await store.set(KEYS.signups, JSON.stringify([...done, accountId].slice(-KEEP)));
        await send('sign_up');
      }),

    /** Coins may have been paid for, or an account is signed in: our server is asked about the first payment. */
    checkTopup: () => queue(topup),

    offered: () => offered,
    allowed: () => allowed,
    onChange(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

/** The room session as the meter reads it (lib/room-session). */
export type MeteredRoom = { roomId: string; startedAt: number; status: string } | null;

/**
 * room_join once a stay and room_10min once it has been connected 600 seconds in all. A stay is one room session: what
 * reconnects by itself is the same one, and the time without a connection is not counted. Small or in the background the
 * room stays connected, so it counts.
 */
export function createRoomMeter(d: { allowed: () => boolean; note: (name: 'room_join' | 'room_10min') => void; now?: () => number; wait?: (fn: () => void, ms: number) => unknown; stop?: (t: unknown) => void }) {
  const now = d.now ?? Date.now;
  const wait = d.wait ?? ((fn, ms) => setTimeout(fn, ms));
  const stop = d.stop ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let key: string | null = null;
  let joined = false;
  let ten = false;
  let spent = 0;
  let from: number | null = null;
  let timer: unknown = null;

  function count() {
    if (from === null) return;
    const t = now();
    spent += Math.max(0, t - from);
    from = t;
    if (ten || spent < TEN_MIN_MS) return;
    ten = true;
    d.note('room_10min');
  }
  function plan() {
    if (timer !== null) stop(timer);
    timer = from === null || ten ? null : wait(tick, TEN_MIN_MS - spent);
  }
  function tick() {
    timer = null;
    count();
    plan();
  }

  return {
    see(s: MeteredRoom) {
      // Without permission nothing is counted, and a stay begun before it has no join to tell afterwards.
      const live = d.allowed() ? s : null;
      const k = live ? `${live.roomId}:${live.startedAt}` : null;
      if (k !== key) {
        count();
        key = k;
        joined = false;
        ten = false;
        spent = 0;
        from = null;
        plan();
      }
      const up = live?.status === 'connected';
      if (up === (from !== null)) return;
      if (up) {
        from = now();
        if (!joined) {
          joined = true;
          d.note('room_join');
        }
      } else {
        count();
        from = null;
      }
      plan();
    },
    /** The permission was just given in the middle of a stay: its minutes count from now, its join was before. */
    resume(s: MeteredRoom) {
      if (!s) return;
      key = `${s.roomId}:${s.startedAt}`;
      joined = s.status === 'connected';
      ten = false;
      spent = 0;
      from = s.status === 'connected' ? now() : null;
      plan();
    },
  };
}
