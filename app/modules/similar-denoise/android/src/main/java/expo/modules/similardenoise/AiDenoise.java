package expo.modules.similardenoise;

import android.util.Log;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.ByteBuffer;

/**
 * "Mikrofon denoise" (AI): DeepFilterNet3 on the phone's mic, or RNNoise while it loads and on a phone it is too heavy
 * for (LoadWatch), as LiveKit's capture post-processor
 * (com.livekit.reactnative.LiveKitReactNative.audioProcessingController), so it cleans every voice this phone sends
 * (rooms and 1v1 calls) after WebRTC's own processing. Reached by reflection: a LiveKit update that moves it leaves
 * the switch doing nothing (logged) rather than breaking the build. Only full 10 ms frames at 48 kHz (480 samples)
 * are touched; anything else passes as it is.
 * After it comes whatever else goes into the mic's track (setAfter: Telefon sesi, modules/similar-phone-sound); with
 * nothing set there, every frame passes exactly as it did before that existed.
 */
public final class AiDenoise implements InvocationHandler {
  private static final String TAG = "SimilarDenoise";
  private static final int FRAME = 480;
  private static volatile boolean enabled = false;
  private static boolean attached = false;
  /** 10 ms frames cleaned since the app started: shows on the phone whether the cleaning really runs. */
  private static volatile long frames = 0;
  private static AiDenoise instance;

  /** Gets each 10 ms mic frame after all of the voice's cleaning (float samples in 16-bit size), and may change it. */
  public interface After {
    void frame(int numFrames, ByteBuffer buffer);
  }

  private static volatile After after = null;

  /** What cleaned the last frame ("strong": DeepFilterNet, "light": RNNoise, "none" so far). */
  private static volatile String engine = "none";
  /** The phone couldn't keep up with the strong cleaning: the light one for the rest of this run. */
  private static volatile boolean tooHeavy = false;
  private static final LoadWatch load = new LoadWatch();

  /** Used on WebRTC's audio thread only. */
  private long state = 0;
  private boolean broken = false;

  private AiDenoise() {}

  /** Turns it on or off; attaches it to LiveKit the first time that can be done. True once attached. */
  public static synchronized boolean setEnabled(boolean on) {
    enabled = on;
    if (!attached) attached = attach();
    return attached;
  }

  /** Puts `next` after the cleaning (null: nothing); the cleaning itself stays on or off as it is. True when it is in the mic's path. */
  public static synchronized boolean setAfter(After next) {
    after = next;
    if (next != null && !attached) attached = attach();
    return attached;
  }

  public static boolean isAttached() {
    return attached;
  }

  public static long frames() {
    return frames;
  }

  public static String engine() {
    return engine;
  }

  public static boolean isTooHeavy() {
    return tooHeavy;
  }

  /** Average time to clean a 10 ms frame with the strong cleaning, in ms. */
  public static float strongMs() {
    return load.averageMs();
  }

  private static boolean attach() {
    try {
      Class<?> iface = Class.forName("com.livekit.reactnative.audio.processing.AudioProcessorInterface");
      Class<?> lk = Class.forName("com.livekit.reactnative.LiveKitReactNative");
      Object lkInstance = lk.getField("INSTANCE").get(null);
      // Throws until WebRTC has started (LiveKitReactNative sets the controller up then): tried again next time.
      Object controller = lk.getMethod("getAudioProcessingController").invoke(lkInstance);
      if (instance == null) instance = new AiDenoise();
      Object proxy = Proxy.newProxyInstance(iface.getClassLoader(), new Class<?>[] {iface}, instance);
      controller.getClass().getMethod("setCapturePostProcessor", iface).invoke(controller, proxy);
      Log.i(TAG, "AI denoise attached");
      return true;
    } catch (Throwable t) {
      Log.w(TAG, "AI denoise not attached yet: " + t);
      return false;
    }
  }

  @Override
  public Object invoke(Object proxy, Method method, Object[] args) {
    switch (method.getName()) {
      case "isEnabled":
        return (enabled && !broken) || after != null;
      case "getName":
        return "similar-denoise";
      case "processAudio":
        process((Integer) args[0], (Integer) args[1], (ByteBuffer) args[2]);
        then((Integer) args[1], (ByteBuffer) args[2]);
        return null;
      case "hashCode":
        return System.identityHashCode(proxy);
      case "equals":
        return proxy == args[0];
      case "toString":
        return "AiDenoise";
      default:
        // initializeAudioProcessing, resetAudioProcessing: nothing to set up (the frame size tells the rate).
        return null;
    }
  }

  private void process(int numBands, int numFrames, ByteBuffer buffer) {
    if (!enabled || broken || numFrames != FRAME || buffer == null || !buffer.isDirect() || buffer.capacity() < FRAME * 4) return;
    try {
      if (strong(buffer)) {
        engine = "strong";
        frames++;
        return;
      }
      if (state == 0) state = Rnnoise.create();
      if (state != 0 && Rnnoise.process(state, buffer) >= 0) {
        engine = "light";
        frames++;
      }
    } catch (Throwable t) {
      // Never take the mic down: off for the rest of this run.
      broken = true;
      Log.e(TAG, "AI denoise failed, turned off", t);
    }
  }

  private static void then(int numFrames, ByteBuffer buffer) {
    After a = after;
    if (a == null || buffer == null) return;
    try {
      a.frame(numFrames, buffer);
    } catch (Throwable t) {
      // Never take the mic down: the voice goes on without it.
      after = null;
      Log.e(TAG, "what comes after the denoise failed, taken out", t);
    }
  }

  /** Cleans the frame with DeepFilterNet; false when it isn't loaded, is too heavy for this phone or failed. */
  private static boolean strong(ByteBuffer buffer) {
    if (tooHeavy) return false;
    long df = DeepFilter.current();
    if (df == 0) {
      // The first sound from the mic loads it: someone who only listens never pays for its memory.
      DeepFilter.prepare();
      return false;
    }
    long at = System.nanoTime();
    boolean done = DeepFilter.process(df, buffer);
    if (!done || load.tooSlow(System.nanoTime() - at)) {
      tooHeavy = true;
      Log.w(TAG, (done ? "DeepFilterNet too slow on this phone (" + load.averageMs() + " ms a frame)" : "DeepFilterNet failed") + ": RNNoise from here");
    }
    return done;
  }
}
