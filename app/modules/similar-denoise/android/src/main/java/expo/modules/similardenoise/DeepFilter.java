package expo.modules.similardenoise;

import android.util.Log;

import java.nio.ByteBuffer;

/**
 * DeepFilterNet3 through JNI (rust/): the strong cleaning. Its model takes a moment to load, so it is loaded once on
 * its own thread (`prepare`) while RNNoise cleans; `current` hands it to the audio thread when it is ready.
 */
final class DeepFilter {
  private static final String TAG = "SimilarDenoise";
  private static volatile boolean asked = false;
  /** Set once by the loading thread; used by the audio thread only. 0: not loaded (yet, or this phone can't). */
  private static volatile long state = 0;

  private DeepFilter() {}

  /** Called by the audio thread only, with every frame until it is loaded. */
  static void prepare() {
    if (asked) return;
    asked = true;
    Thread t = new Thread(() -> {
      try {
        System.loadLibrary("similardeepfilter");
        long at = System.nanoTime();
        state = create();
        Log.i(TAG, state != 0 ? "DeepFilterNet loaded in " + (System.nanoTime() - at) / 1_000_000 + " ms" : "DeepFilterNet could not load");
      } catch (Throwable e) {
        // A phone whose processor has no build of it: RNNoise stays.
        Log.w(TAG, "No DeepFilterNet on this phone: " + e);
      }
    }, "similar-deepfilter");
    t.setDaemon(true);
    t.start();
  }

  static long current() {
    return state;
  }

  /** Denoises the first 480 floats of a direct buffer in place; false left them as they were. */
  static boolean process(long state, ByteBuffer buffer) {
    long at = Rnnoise.address(buffer);
    return at != 0 && processAt(state, at);
  }

  private static native long create();

  static native void destroy(long state);

  private static native boolean processAt(long state, long frame);
}
