package expo.modules.similarroomservice

import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.SystemClock
import android.util.Log

/**
 * How the room sounded before a call outside the app, given back after it (owners, 27 Dec 2026: "arama öncesinde nasılsa
 * aynı ayarda tekrar gelsin"). The room plays as a call, so it shares the phone's call volume: turned down during a phone
 * call, the room stayed quiet after it. Older phones also share one speaker switch: the call takes it, and the room went on at the ear.
 * Only what the call changed is touched, once, and only on the output the volume was kept for. Main thread only.
 */
internal class RoomSound(private val audio: AudioManager, private val handler: Handler) {
  private class State(val speaker: Boolean, val output: Int, val volume: Int, val at: Long)

  private var latest: State? = null
  private var earlier: State? = null
  // From the call's start until the room has its sound back.
  private var kept: State? = null
  private var tries = 0

  private val note = object : Runnable {
    override fun run() {
      handler.postDelayed(this, NOTE_MS)
      // In a call (or its ringing) and until the sound is back, what is set is not the room's.
      if (kept != null || audio.mode != AudioManager.MODE_IN_COMMUNICATION) return
      try {
        earlier = latest
        latest = State(speaker(), output(), audio.getStreamVolume(STREAM), SystemClock.elapsedRealtime())
      } catch (e: Exception) {
        Log.w(TAG, "the room's sound not read: $e")
      }
    }
  }
  private val back = Runnable { giveBackNow() }

  fun start() = note.run()

  fun stop() {
    handler.removeCallbacks(note)
    handler.removeCallbacks(back)
    latest = null
    earlier = null
    kept = null
  }

  /** A call was answered. An app's call is seen a moment late: what was read in that moment may already be the call's. */
  fun keep() {
    handler.removeCallbacks(back)
    if (kept != null) return
    kept = latest?.takeIf { SystemClock.elapsedRealtime() - it.at >= FRESH_MS } ?: earlier ?: latest
  }

  /** The call is over: tried until the phone is back in the room's mode (lib/webrtc-globals), then left alone. */
  fun giveBack() {
    tries = 0
    handler.removeCallbacks(back)
    handler.postDelayed(back, FIRST_MS)
  }

  private fun giveBackNow() {
    val was = kept ?: return
    try {
      if (audio.mode == AudioManager.MODE_IN_COMMUNICATION) {
        if (was.speaker && !speaker() && !headset()) {
          @Suppress("DEPRECATION")
          audio.isSpeakerphoneOn = true
        } else if (output() == was.output) {
          if (audio.getStreamVolume(STREAM) != was.volume) audio.setStreamVolume(STREAM, was.volume, 0)
          kept = null
          return
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "the room's sound not given back: $e")
    }
    // Another output for good (a headset put in or taken off during the call): it has a volume of its own.
    if (++tries < TRIES) {
      handler.postDelayed(back, TRY_MS)
      return
    }
    kept = null
    Log.w(TAG, "the room's sound not given back: output ${was.output} -> ${output()}, mode ${audio.mode}")
  }

  @Suppress("DEPRECATION")
  private fun speaker() = audio.isSpeakerphoneOn

  /** Where the room's voices come out now: every output has its own volume. */
  private fun output(): Int {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.communicationDevice?.let { return it.type }
    return if (speaker()) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else headsets().firstOrNull() ?: AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
  }

  private fun headset() = headsets().isNotEmpty()

  private fun headsets() = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type }.filter { it in HEADSETS }

  private companion object {
    const val TAG = "SimilarRoomService"
    const val STREAM = AudioManager.STREAM_VOICE_CALL
    const val NOTE_MS = 2_000L
    const val FRESH_MS = 1_500L
    const val FIRST_MS = 200L
    const val TRY_MS = 700L
    const val TRIES = 10
    // Bluetooth, wired and USB headsets, hearing aids, Bluetooth LE.
    val HEADSETS = setOf(
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID, AudioDeviceInfo.TYPE_BLE_HEADSET,
    )
  }
}
