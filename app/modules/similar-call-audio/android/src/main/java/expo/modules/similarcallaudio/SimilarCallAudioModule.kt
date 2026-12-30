package expo.modules.similarcallaudio

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.WindowManager
import com.facebook.react.bridge.ReactContext
import com.livekit.reactnative.LivekitReactNativeModule
import com.livekit.reactnative.audio.AudioSwitchManager
import com.twilio.audioswitch.AudioDevice
import com.twilio.audioswitch.AudioSwitch
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS: output(mode) sets the order the running audio session picks its output in ('ear', 'open' = the room's, 'speaker' =
 * the speaker whatever is connected); route() where it is now; darkAtEar(on) the screen dark at the ear (lib/call-output).
 */
class SimilarCallAudioModule : Module() {
  // The audio switch isn't safe across threads: LiveKit touches it on the main thread only, and so does this.
  private val main = Handler(Looper.getMainLooper())
  private var dark: PowerManager.WakeLock? = null
  /** The speaker was chosen by the button (main thread). */
  private var pinned = false

  override fun definition() = ModuleDefinition {
    Name("SimilarCallAudio")

    Function("output") { mode: String ->
      val manager = manager() ?: return@Function false
      val order = if (mode == "ear") EAR else ROOM
      // The next session starts with it (a call outside a room): no moment on the speaker.
      manager.preferredDeviceList = order
      main.post {
        try {
          val switch = running(manager) ?: return@post
          if (mode == "speaker") {
            switch.availableAudioDevices.firstOrNull { it is AudioDevice.Speakerphone }?.let {
              switch.selectDevice(it)
              pinned = true
            }
            return@post
          }
          // The button's choice is dropped, so a headset put in later (in the call or the room) is taken by itself again.
          // selectDevice(null) leaves no device chosen, and only a list that differs chooses one: the same order with the
          // two headsets swapped does it, without a moment on the speaker.
          if (pinned) {
            pinned = false
            switch.selectDevice(null)
            switch.setPreferredDeviceList(listOf(order[1], order[0], order[2], order[3]))
          }
          switch.setPreferredDeviceList(order)
        } catch (e: Exception) {
          Log.w(TAG, "output $mode", e)
        }
      }
      true
    }

    Function("route") {
      when (manager()?.selectedAudioDevice()) {
        is AudioDevice.Earpiece -> "earpiece"
        is AudioDevice.Speakerphone -> "speaker"
        is AudioDevice.WiredHeadset -> "headset"
        is AudioDevice.BluetoothHeadset -> "bluetooth"
        else -> ""
      }
    }

    Function("darkAtEar") { on: Boolean ->
      main.post { setDark(on) }
      Unit
    }

    // The flag belongs to one window, and Android may rebuild the window: lib/screen-hold says it again and again, and each
    // time it goes on the window there is now. No window for the moment (the app is away): the next time does it.
    Function("keepScreen") { on: Boolean ->
      main.post {
        try {
          val window = appContext.currentActivity?.window ?: return@post
          if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
          else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (e: Exception) {
          Log.w(TAG, "keepScreen", e)
        }
      }
      true
    }

    OnDestroy {
      main.post { setDark(false) }
    }
  }

  private fun setDark(on: Boolean) {
    try {
      val held = dark
      if (on && held == null) {
        val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        if (!power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
        dark = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "similarclub:call").apply {
          setReferenceCounted(false)
          acquire(MAX_MS)
        }
      } else if (!on && held != null) {
        dark = null
        // Still at the ear: the screen comes back when the phone is taken away from it, not against the cheek.
        if (held.isHeld) held.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
      }
    } catch (e: Exception) {
      Log.w(TAG, "darkAtEar", e)
    }
  }

  private fun manager(): AudioSwitchManager? {
    val react = appContext.reactContext as? ReactContext ?: return null
    return (react.getNativeModule("LivekitReactNativeModule") as? LivekitReactNativeModule)?.audioManager
  }

  /** LiveKit keeps its switch to itself, and its own API can't change the order while it runs. */
  private fun running(manager: AudioSwitchManager): AudioSwitch? {
    val field = AudioSwitchManager::class.java.getDeclaredField("audioSwitch").apply { isAccessible = true }
    return field.get(manager) as AudioSwitch?
  }

  private companion object {
    const val TAG = "SimilarCallAudio"
    /** Let go by itself if a call was never ended here. */
    const val MAX_MS = 4 * 60 * 60 * 1000L
    /** LiveKit's own order, as rooms have it. */
    val ROOM = listOf(AudioDevice.BluetoothHeadset::class.java, AudioDevice.WiredHeadset::class.java, AudioDevice.Speakerphone::class.java, AudioDevice.Earpiece::class.java)
    val EAR = listOf(AudioDevice.BluetoothHeadset::class.java, AudioDevice.WiredHeadset::class.java, AudioDevice.Earpiece::class.java, AudioDevice.Speakerphone::class.java)
  }
}
