package expo.modules.similardenoise;

/**
 * Whether the phone keeps up with the strong cleaning. A 10 ms frame has to be cleaned well inside 10 ms, next to
 * everything else the audio thread does: too slow over a second (average), or too many late frames in it, and the
 * light cleaning takes over for the rest of the run. No Android in here, so it can be tested on its own.
 */
final class LoadWatch {
  static final int WINDOW = 100;
  static final long SLOW_AVERAGE_NS = 5_000_000;
  static final long LATE_NS = 9_000_000;
  static final int MAX_LATE = 8;

  private int count = 0;
  private int late = 0;
  private long total = 0;
  private int slowWindows = 0;
  private volatile float averageMs = 0;

  /** One frame's time; true when the phone can't keep up: two slow seconds in a row (one can be a hiccup). */
  boolean tooSlow(long ns) {
    total += ns;
    if (ns > LATE_NS) late++;
    if (++count < WINDOW) return false;
    long average = total / count;
    averageMs = average / 1_000_000f;
    boolean slow = average > SLOW_AVERAGE_NS || late > MAX_LATE;
    slowWindows = slow ? slowWindows + 1 : 0;
    count = 0;
    late = 0;
    total = 0;
    return slowWindows >= 2;
  }

  /** The last full second's average per frame, in ms; 0 before the first. */
  float averageMs() {
    return averageMs;
  }
}
