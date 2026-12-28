package expo.modules.similardenoise;

import android.util.Log;

import com.facebook.react.bridge.ReactContext;

import java.lang.reflect.Constructor;
import java.lang.reflect.Field;

/**
 * "Ham mikrofon" and "Hoparlörden çalanı duyur": what Android records the room's mic as, and the room's own voices taken
 * out of it in software. WebRTC records it as a phone call (VOICE_COMMUNICATION); many phones then take out everything
 * their own speaker plays, so music from it never reached the room. Plain, the next mic opens as an ordinary recording
 * (MIC); given back, as WebRTC opens it. Reached by reflection, as PhoneNoiseSuppressor reaches it: a WebRTC build
 * without the field leaves the mic as it is (logged) rather than breaking the build.
 */
final class PlainMic {
  private static final String TAG = "SimilarDenoise";
  private static final int MIC = 1; // MediaRecorder.AudioSource.MIC
  /** What WebRTC opens the mic as by itself; read before it is changed for the first time. */
  private static int own = -1;

  private PlainMic() {}

  /** For the mics opened from now on; the one open now goes on as it is. */
  static synchronized boolean set(boolean on) {
    if (!on && own < 0) return true;
    try {
      Class<?> options = Class.forName("com.oney.WebRTCModule.WebRTCModuleOptions");
      Object instance = options.getMethod("getInstance").invoke(null);
      Object adm = options.getField("audioDeviceModule").get(instance);
      if (adm == null) return false;
      Object input = adm.getClass().getField("audioInput").get(adm);
      if (input == null) return false;
      Field source = input.getClass().getDeclaredField("audioSource");
      source.setAccessible(true);
      int now = source.getInt(input);
      if (own < 0) own = now;
      int next = on ? MIC : own;
      if (now != next) {
        source.setInt(input, next);
        Log.i(TAG, "mic records as " + next + (on ? " (plain)" : ""));
      }
      return true;
    } catch (Throwable t) {
      Log.w(TAG, "mic's kind not changed: " + t);
      return false;
    }
  }

  /**
   * The voices this phone plays for the room are taken out of the mic track `id` by WebRTC's own software, not by the
   * phone: it knows only what WebRTC plays, so music another app plays stays in. No noise suppression or gain control.
   */
  static boolean roomVoicesOut(ReactContext context, String id) {
    try {
      Class<?> type = Class.forName("com.oney.WebRTCModule.WebRTCModule");
      Object module = context == null ? null : context.getNativeModule("WebRTCModule");
      if (!type.isInstance(module)) return false;
      // -1: a track of this phone, not of a connection.
      Object track = type.getMethod("getTrack", int.class, String.class).invoke(module, -1, id);
      if (track == null) return false;
      Class<?> mode = Class.forName("livekit.org.webrtc.audio.AudioProcessingMode");
      Class<?> part = Class.forName("livekit.org.webrtc.audio.AudioProcessingComponentOptions");
      Class<?> all = Class.forName("livekit.org.webrtc.audio.AudioProcessingOptions");
      Constructor<?> one = part.getConstructor(boolean.class, mode);
      Object software = mode.getMethod("valueOf", String.class).invoke(null, "SOFTWARE");
      Object off = one.newInstance(false, software);
      Object wanted = all.getConstructor(part, part, part, part).newInstance(one.newInstance(true, software), off, off, off);
      Object result = track.getClass().getMethod("setAudioProcessingOptions", all).invoke(track, wanted);
      boolean ok = Boolean.TRUE.equals(result.getClass().getMethod("isSuccess").invoke(result));
      Log.i(TAG, "room's voices out of the plain mic: " + result.getClass().getField("code").get(result));
      return ok;
    } catch (Throwable t) {
      Log.w(TAG, "room's voices not taken out: " + t);
      return false;
    }
  }
}
