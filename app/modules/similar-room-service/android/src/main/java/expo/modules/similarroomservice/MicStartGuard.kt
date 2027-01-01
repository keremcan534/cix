package expo.modules.similarroomservice

import android.util.Log
import java.lang.reflect.Proxy
import java.util.concurrent.atomic.AtomicBoolean

/**
 * A microphone that couldn't start doesn't end the app when the voice engine tries again.
 *
 * WebRTC marks the recording as started before it starts it, and forgets to take the mark back when the phone refuses
 * (another app holds the mic: Android 9 and older let only one record). Its next try, a second or two later, then
 * throws, and its native side ends the whole app (livekit/libwebrtc#343; the likely cause of the Huawei P20 lite
 * crashes of 1.2.2 in Play vitals, Dec 2026). WebRTC tells its error listener about the refusal before it returns: ours
 * takes the mark back there, so the next try is a first one again.
 *
 * A microphone that didn't open, or stopped by itself, sends nothing while the room shows it on: `failed` is told, and the
 * room opens it again (lib/livekit-engine, 30 Dec 2026: two apps opening it at once can shut each other out).
 *
 * Reached by reflection, through the LiveKit class the release build keeps by name (plugins/with-android-release-build):
 * where a newer WebRTC has no such mark, or a listener of its own, nothing is changed.
 */
internal object MicStartGuard {
  @Volatile private var failed: () -> Unit = {}

  fun install(onFailed: () -> Unit) {
    failed = onFailed
    try {
      val kit = Class.forName("com.livekit.reactnative.LiveKitReactNative")
      val module = kit.getMethod("getAudioDeviceModule").invoke(kit.getField("INSTANCE").get(null)) ?: return
      val input = module.javaClass.getField("audioInput").get(module) ?: return
      val listener = input.javaClass.getDeclaredField("errorCallback").apply { isAccessible = true }
      if (listener.get(input) != null) return
      val started = input.javaClass.getDeclaredField("nativeCalledStartRecording").apply { isAccessible = true }
        .get(input) as AtomicBoolean
      listener.set(input, Proxy.newProxyInstance(listener.type.classLoader, arrayOf(listener.type)) { self, method, args ->
        when (method.name) {
          "onWebRtcAudioRecordStartError" -> {
            started.set(false)
            failed()
            null
          }
          "onWebRtcAudioRecordInitError", "onWebRtcAudioRecordError" -> failed().let { null }
          "equals" -> self === args?.firstOrNull()
          "hashCode" -> System.identityHashCode(self)
          "toString" -> "MicStartGuard"
          else -> null
        }
      })
    } catch (e: Throwable) {
      Log.w("SimilarRoomService", "mic start guard not set: $e")
    }
  }
}
