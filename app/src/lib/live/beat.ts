// The room's beat for the Sahne dancers (components/stage-dancer): how loud the room is comes from the voices and music
// on the mics (lib/live/beat-voice) and from the room's playlist (components/room/room-music), only while someone
// dances in sight. No React Native here, so Node tests can load it.

/** A dance without music, and the beat the animation files were made for (120 a minute). */
export const REST_BEAT_MS = 500;
const MIN_GAP_MS = 260;
const MAX_GAP_MS = 1_100;

/** Finds beats in a loudness that arrives every 40–100 ms: a jump well over the last second's average. */
export function newBeatFinder() {
  let slow = 0;
  let last = 0;
  let prev = 0;
  let at = 0;
  let gap = REST_BEAT_MS;
  return {
    /** True when this reading is a beat. */
    feed(level: number, now: number): boolean {
      if (!Number.isFinite(level) || level < 0) return false;
      const dt = at ? Math.min(400, Math.max(1, now - at)) : 40;
      at = now;
      const rising = level > prev;
      prev = level;
      const beat = rising && level > 0.02 && level > slow * 1.25 && now - last >= MIN_GAP_MS;
      slow += (level - slow) * Math.min(1, dt / 700);
      if (!beat) return false;
      if (now - last <= MAX_GAP_MS) gap += (now - last - gap) * 0.3;
      last = now;
      return true;
    },
    /** The usual time between beats now, ms. */
    gap: () => gap,
    /** No beat for a while: the dancers keep their own time. */
    quiet: (now: number) => now - last > MAX_GAP_MS * 1.3,
  };
}

type Source = () => () => void;
const sources = new Set<Source>();
const stops = new Map<Source, () => void>();
const dancers = new Set<(gapMs: number) => void>();
let finders = new Map<string, ReturnType<typeof newBeatFinder>>();
let lead = { id: '', at: 0 };

const start = (s: Source) => {
  try {
    stops.set(s, s());
  } catch {
    // This phone can't be listened to: the dancers keep their own time.
  }
};
const stop = (s: Source) => {
  try {
    stops.get(s)?.();
  } catch {
    // Already gone with its track.
  }
  stops.delete(s);
};

/** Something to listen to; it is started while anyone dances. Returns its removal. */
export function addBeatSource(s: Source): () => void {
  sources.add(s);
  if (dancers.size) start(s);
  return () => {
    sources.delete(s);
    stop(s);
  };
}

/** A loudness reading (0–1) of one voice or the music. The one that beats leads; the others wait until it goes quiet. */
export function reportLoudness(id: string, level: number, now = Date.now()) {
  let f = finders.get(id);
  if (!f) finders.set(id, (f = newBeatFinder()));
  if (!f.feed(level, now)) return;
  if (lead.id !== id && now - lead.at < 2_000) return;
  lead = { id, at: now };
  const gap = f.gap();
  dancers.forEach((d) => d(gap));
}

/** Called on every beat while a dancer is on screen, with the usual time between beats. */
export function onBeat(dancer: (gapMs: number) => void): () => void {
  dancers.add(dancer);
  if (dancers.size === 1) sources.forEach(start);
  return () => {
    dancers.delete(dancer);
    if (dancers.size) return;
    [...stops.keys()].forEach(stop);
    finders = new Map();
    lead = { id: '', at: 0 };
  };
}

/**
 * A dancer's time (components/stage-dancer): `step` on each of the room's beats and once between two, on its own time
 * when the room has none; a story's poses (`storyMs`) on their own time only, never listening to the room. Returns its
 * stop, which leaves no timer behind and, with no other dancer, stops the listening.
 */
export function danceTime(step: () => void, storyMs?: number): () => void {
  if (storyMs) {
    const t = setInterval(step, storyMs);
    return () => clearInterval(t);
  }
  let half: ReturnType<typeof setTimeout> | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  const beat = (gap: number) => {
    clearTimeout(half);
    clearTimeout(rest);
    step();
    half = setTimeout(step, gap / 2);
    // The next beat didn't come: its own time from here.
    rest = setTimeout(() => beat(REST_BEAT_MS), gap > REST_BEAT_MS ? gap * 1.6 : REST_BEAT_MS * heard());
  };
  let last = 0;
  const heard = () => (Date.now() - last < 1_500 ? 1.8 : 1);
  beat(REST_BEAT_MS);
  const off = onBeat((gap) => {
    last = Date.now();
    beat(gap);
  });
  return () => {
    off();
    clearTimeout(half);
    clearTimeout(rest);
  };
}
