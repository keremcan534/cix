package expo.modules.similardenoise;

import android.os.Build;
import android.util.Log;

/**
 * "Ham mikrofon": the phone's own noise suppressor (Android's NoiseSuppressor effect, which WebRTC's audio device
 * module starts with the mic on Android 10+) on or off. Reached by reflection, as AiDenoise reaches LiveKit: a WebRTC
 * build without the switch leaves it as it is (logged) rather than breaking the build. The effect exists only while the
 * mic records: it is switched at once then. With the mic closed there is nothing to switch, and the next mic opens with
 * what it is captured with (noiseSuppression, lib/livekit-engine).
 */
final class PhoneNoiseSuppressor {
  private static final String TAG = "SimilarDenoise";

  private PhoneNoiseSuppressor() {}

  static boolean set(boolean on) {
    // LiveKit leaves the phone's effects alone before Android 10 and cleans the voice itself: switched on here, they
    // would stay on next to that in every room after "Ham mikrofon" or DJ modu.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
    try {
      Class<?> options = Class.forName("com.oney.WebRTCModule.WebRTCModuleOptions");
      Object instance = options.getMethod("getInstance").invoke(null);
      Object adm = options.getField("audioDeviceModule").get(instance);
      if (adm == null) return false;
      Object took = adm.getClass().getMethod("setNoiseSuppressorEnabled", boolean.class).invoke(adm, on);
      boolean ok = Boolean.TRUE.equals(took);
      Log.i(TAG, "phone noise suppressor " + (on ? "on" : "off") + (ok ? "" : " (not now: the mic is closed, or the phone has none)"));
      return ok;
    } catch (Throwable t) {
      Log.w(TAG, "phone noise suppressor not switched: " + t);
      return false;
    }
  }
}
