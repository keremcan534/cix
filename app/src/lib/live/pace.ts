// How often the live parts read the server again (lib/live/sync, one-on-one, pk, room): the timing rules alone,
// with no phone APIs, so the tests can run them over minutes of fake time. Every read costs the one server all
// phones share: a phone in the background or a burst of gifts in a busy room must not turn into a read storm.

/** `ms` moved by up to ±30% (`r` in [0, 1)): phones that lost the line together don't all come back together. */
export const jitter = (ms: number, r: number) => Math.round(ms * (0.7 + 0.6 * Math.min(1, Math.max(0, r))));

// --- LiveSync (lib/live/sync) ---------------------------------------------------------------------------
/** The live line is open: it nudges a run the moment something happens for me, so this is only the fallback. */
export const SYNC_LINE_MS = 60_000;
/**
 * The app is in the background (the line is closed on purpose there): a room's or a call's keep-alive keeps the
 * timers running, but nobody looks at the screen; coming back to the app reads everything at once.
 */
export const SYNC_BACKGROUND_MS = 60_000;
/** The line is down in the foreground: fast at first (it usually comes back within seconds), then slower. */
export const SYNC_DOWN_MS = [3_000, 6_000, 12_000, 30_000] as const;
/** The timer looks this often whether a run is due (a look costs nothing; only a run reads). */
export const SYNC_CHECK_MS = 3_000;
/**
 * LiveSync's slower reads (Gelir's locks, the Rütbe, new followers, room invites) by the clock: about every fourth wait
 * of the timer with the line open or in the background. The live line starts a run for each event, so counting runs
 * read them every few messages in a busy chat; each of them has its own event (a follow, an invite, a diamond).
 */
export const SYNC_SLOW_MS = 4 * 60_000;
/** My level drops (the line tells of a new one at once). */
export const SYNC_DROPS_MS = 16 * 60_000;
/** A follow on the line reads my followers at most this often (a popular account can gain one every second). */
export const FOLLOW_READ_GAP_MS = 10_000;
/**
 * A message on the line starts LiveSync's run (my balance and my chat list, GET /api/me and /api/conversations) at
 * once, then at most once more per this gap however many follow. A newer server tells a newer app of every message,
 * also those that push nothing (GET /api/live?dm=1), so a host getting strangers' messages would read the list once per
 * message. An open chat reads its own thread at once all the same (lib/live/messages useLiveThread).
 */
export const MESSAGE_RUN_GAP_MS = 5_000;

/**
 * LiveSync's run for a live-line event of this `type`: a message goes through `coalesce` (MESSAGE_RUN_GAP_MS), any other
 * event runs at once (each is rare, and some ask the run for a read of their own: a follow, an invite, the line back).
 */
export function syncLineRuns(run: () => void, clock: Clock = realClock) {
  const message = coalesce(run, MESSAGE_RUN_GAP_MS, clock);
  return (type: string) => (type === 'message' ? message() : run());
}

export type SyncState = { active: boolean; lineOpen: boolean };

/**
 * The wait after a run, before jitter. `downRuns`: runs made in a row while the line was down in the foreground
 * (0: none yet, so the first look after a drop reads; then 3, 6, 12 and 30 s).
 */
export function syncBase(s: SyncState, downRuns: number) {
  if (!s.active) return SYNC_BACKGROUND_MS;
  if (s.lineOpen) return SYNC_LINE_MS;
  return SYNC_DOWN_MS[Math.min(Math.max(0, downRuns - 1), SYNC_DOWN_MS.length - 1)];
}

/**
 * LiveSync's clock. `ran` when a run starts (the timer's, the line's nudge, the app coming back), `due` on each
 * check of the timer. The wait follows the state at the check, so a line that drops is read for at once and a
 * phone going to the background slows down without waiting out the old wait.
 */
export function syncPacer(rand: () => number = Math.random) {
  let last = -Infinity;
  let downRuns = 0;
  let r = rand();
  const slowAt = new Map<string, number>();
  return {
    /**
     * Whether the slower read `key` runs in this run: once `ms` went by since it last did (half as long while the line
     * is down in the app: nothing tells of a follow or an invite then), or when `now` asks (an event, the app back).
     * Counts it as run when it does.
     */
    slow(at: number, s: SyncState, key: string, ms: number, now = false) {
      const wait = s.active && !s.lineOpen ? ms / 2 : ms;
      if (!now && at - (slowAt.get(key) ?? -Infinity) < wait - 500) return false;
      slowAt.set(key, at);
      return true;
    },
    ran(now: number, s: SyncState) {
      last = now;
      r = rand();
      if (s.lineOpen || !s.active) downRuns = 0;
      else downRuns++;
    },
    due(now: number, s: SyncState) {
      if (s.lineOpen) downRuns = 0;
      // Half a second early is on time: the check runs every SYNC_CHECK_MS, not at the exact moment.
      return now - last >= jitter(syncBase(s, downRuns), r) - 500;
    },
  };
}

// --- Calls (lib/live/one-on-one) ------------------------------------------------------------------------
/** An open call is beaten this often (the server ends a call nobody hears from). */
export const CALL_BEAT_MS = 3_000;
/** Nothing open: the timer looks this often, and reads this often while the line is down (a ringing call is then only found by the read). */
export const CALL_DOWN_MS = 6_000;
/** Nothing open, the line open: it says at once when a call rings, so the read is only a fallback. */
export const CALL_LINE_MS = 60_000;

/** How long until the call timer looks again. */
export const callCheckMs = (open: boolean) => (open ? CALL_BEAT_MS : CALL_DOWN_MS);

/**
 * Whether the call timer's look reads the server. `sinceRead`: ms since the last read. In the background nothing
 * rings on screen (coming back to the app reads at once); an open call is always beaten.
 */
export function callReadDue(s: { open: boolean; active: boolean; lineOpen: boolean }, sinceRead: number, r: number) {
  if (s.open) return true;
  if (!s.active) return false;
  return sinceRead >= (s.lineOpen ? jitter(CALL_LINE_MS, r) : CALL_DOWN_MS) - 500;
}

// --- Reads after a gift (lib/live/pk, room, room-rocket, room-contrib, the profile) -----------------------
/** A PK's score is read again at most this often because of gifts (every phone in the room hears every gift). */
export const PK_GIFT_GAP_MS = 4_000;
/** The first read after a quiet spell still waits a moment (the server announces right after it scores). */
export const PK_GIFT_MIN_MS = 400;
/** Added at random so a room's phones don't all read in the same instant. */
export const PK_GIFT_SPREAD_MS = 1_000;

/**
 * How long until the read after a gift, given when the room's PK was last read (-Infinity: never). `r` is drawn
 * once per read, so the gifts until the next read all point at the same moment and join one read.
 */
export function pkGiftDelay(now: number, lastRead: number, r: number) {
  return Math.max(PK_GIFT_MIN_MS, lastRead + PK_GIFT_GAP_MS - now) + Math.round(PK_GIFT_SPREAD_MS * Math.min(1, Math.max(0, r)));
}
/** A PK's own moment (its countdown's end, its end, an invite's answer time) is read this long after it: the server's clock has passed it too. */
export const PK_MOMENT_MS = 700;
/**
 * How long after a PK's moment this phone reads it. Every phone in the room (both rooms of an Odalar arası PK) has the
 * same moment, so the reads are spread like a gift's (`r` drawn at random).
 */
export const pkMomentDelay = (r: number) => PK_MOMENT_MS + Math.round(PK_GIFT_SPREAD_MS * Math.min(1, Math.max(0, r)));

/** Oda roketi's pill and the room's top three: added at random so a room's phones don't all read in the same instant. */
export const ROOM_GIFT_SPREAD_MS = 1_000;

/**
 * How long until Oda roketi's or the top three's read after a gift (lib/live/room-rocket, room-contrib), given when
 * it was last read: every phone in the room reads them, so at most once per `gapMs`; the first gift after a quiet
 * spell still waits `minMs` (the server has written it by then); up to ROOM_GIFT_SPREAD_MS more at random (`r`).
 */
export function roomGiftDelay(now: number, lastRead: number, minMs: number, gapMs: number, r: number) {
  return Math.max(minMs, lastRead + gapMs - now) + Math.round(ROOM_GIFT_SPREAD_MS * Math.min(1, Math.max(0, r)));
}

/** A gift to me moves my balance: read at once, then at most once more per this gap however many follow. */
export const WALLET_GIFT_GAP_MS = 2_500;

/**
 * My gifts from someone's profile (app/kullanici/[id]): their profile, Vitrin, Koruma and our heart are read at once,
 * then at most once more per this gap however many follow. Two of those reads add up every gift they ever received.
 */
export const PROFILE_GIFT_GAP_MS = 5_000;

export type Clock = {
  now: () => number;
  set: (fn: () => void, ms: number) => unknown;
  clear: (t: unknown) => void;
};
export const realClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
};

/**
 * One read for a burst: the first ask runs at once, asks within `gapMs` of a run make one more run when the gap
 * ends (so the last change is never missed).
 */
export function coalesce(run: () => void, gapMs: number, clock: Clock = realClock) {
  let last = -Infinity;
  let waiting: unknown = null;
  const fire = () => {
    waiting = null;
    last = clock.now();
    run();
  };
  return () => {
    if (waiting !== null) return;
    const wait = last + gapMs - clock.now();
    if (wait <= 0) fire();
    else waiting = clock.set(fire, wait);
  };
}

/**
 * Per key, one read soon: an ask while one waits joins it, unless it asks for an earlier moment (a PK packet
 * after a gift's later read was set): then the read moves up.
 */
export function soonByKey(run: (key: string) => void, clock: Clock = realClock) {
  const pending = new Map<string, { t: unknown; at: number }>();
  return (key: string, ms: number) => {
    const at = clock.now() + Math.max(0, ms);
    const p = pending.get(key);
    if (p && p.at <= at) return;
    if (p) clock.clear(p.t);
    pending.set(key, {
      at,
      t: clock.set(() => {
        pending.delete(key);
        run(key);
      }, Math.max(0, ms)),
    });
  };
}

/**
 * One read soon: the first ask sets it `ms` later, asks while it waits join it. So a steady stream of gifts can't
 * push it away and a gift inside the gap is read at the gap's end, not dropped. `stop` drops the waiting one.
 */
export function oneSoon(run: () => void, clock: Clock = realClock) {
  let waiting: unknown = null;
  return {
    ask(ms: number) {
      if (waiting !== null) return;
      waiting = clock.set(() => {
        waiting = null;
        run();
      }, Math.max(0, ms));
    },
    stop() {
      if (waiting !== null) clock.clear(waiting);
      waiting = null;
    },
  };
}

// --- Voice levels (lib/livekit-engine, lib/live/voice-level) --------------------------------------------
/**
 * Which people get a new level from an active-speakers update: those talking now, and those last shown above 0
 * (they go back to 0 once). Everyone else is silent and already shown silent: nothing to move, however big the
 * room. In the background (`shown` false) nobody looks at the rings: everyone goes to 0 once, then nothing moves.
 */
export function levelChanges(last: ReadonlyMap<string, number>, loud: ReadonlyMap<string, number>, shown: boolean) {
  const out: [string, number][] = [];
  if (shown) for (const [uid, level] of loud) if (level > 0 || (last.get(uid) ?? 0) > 0) out.push([uid, Math.max(0, level)]);
  for (const [uid, level] of last) if (level > 0 && !(shown && loud.has(uid))) out.push([uid, 0]);
  return out;
}
