package expo.modules.similarroomservice

import android.content.Context
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.util.Log

/**
 * Whether another app records the microphone while a room is open in the background (lib/mic-yield). Android lists
 * every running recording without saying whose it is, only its audio session: ours are the voice engine's, read from
 * its AudioRecord by reflection (as modules/similar-dj-input reaches the engine). When ours can't be read, nothing is
 * ever reported: the room's mic then goes on as it did before. Android 10 and newer list a recording that ours
 * silences; an older phone lets only one app record at a time. Main thread only.
 */
internal class OtherMics(context: Context, private val changed: (Boolean) -> Unit) {
  private val audio = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  // The last recordings of ours: one that just stopped may still be in the list for a moment.
  private val ours = ArrayDeque<Int>()
  private var last = false
  private var running = false

  private val callback = object : AudioManager.AudioRecordingCallback() {
    override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) = report(configs)
  }

  fun start() {
    if (running) return
    running = true
    audio.registerAudioRecordingCallback(callback, Handler(Looper.getMainLooper()))
    report(audio.activeRecordingConfigurations)
  }

  fun stop() {
    if (!running) return
    running = false
    last = false
    audio.unregisterAudioRecordingCallback(callback)
  }

  private fun report(configs: List<AudioRecordingConfiguration>) {
    if (!running) return
    val others = try {
      engineSession()?.let { id ->
        if (id !in ours) ours.addLast(id)
        while (ours.size > KEEP) ours.removeFirst()
      }
      // What other apps play, recorded for the room (Telefon sesi, modules/similar-phone-sound), is no microphone.
      configs.any { it.clientAudioSource != MediaRecorder.AudioSource.REMOTE_SUBMIX && it.clientAudioSessionId !in ours }
    } catch (e: Throwable) {
      Log.w(TAG, "the engine's recording not read: $e")
      false
    }
    if (others == last) return
    last = others
    changed(others)
  }

  /** The audio session the voice engine records in now; null while it doesn't record. Throws when it can't be read. */
  private fun engineSession(): Int? {
    val options = Class.forName("com.oney.WebRTCModule.WebRTCModuleOptions")
    val module = options.getField("audioDeviceModule").get(options.getMethod("getInstance").invoke(null))
      ?: throw IllegalStateException("no audio device module")
    val input = module.javaClass.getField("audioInput").get(module) ?: throw IllegalStateException("no audio input")
    val field = input.javaClass.getDeclaredField("audioRecord").apply { isAccessible = true }
    val id = (field.get(input) as AudioRecord?)?.audioSessionId ?: return null
    return if (id > 0) id else null
  }

  private companion object {
    const val TAG = "SimilarRoomService"
    const val KEEP = 8
  }
}
