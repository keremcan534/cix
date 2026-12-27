package expo.modules.similarphonesound

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Process
import android.util.Log
import androidx.annotation.RequiresApi

/**
 * Records what other apps play (Android 10 and newer) and hands it to PhoneMix. Only media and games: calls and voices
 * are never given by Android, an app that forbids it (its manifest, DRM) comes as silence, and this app's own sounds
 * (the room's music, gifts, games) are left out, or the room would hear them twice.
 */
@RequiresApi(Build.VERSION_CODES.Q)
internal class PhoneCapture(private val projection: MediaProjection, private val mix: PhoneMix, private val failed: () -> Unit) {
  private var record: AudioRecord? = null
  private var thread: Thread? = null
  @Volatile private var running = false

  // The mic permission is asked before the consent (SimilarPhoneSoundModule).
  @SuppressLint("MissingPermission")
  fun start() {
    val format = AudioFormat.Builder()
      .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .setSampleRate(RATE)
      .setChannelMask(AudioFormat.CHANNEL_IN_STEREO)
      .build()
    val what = AudioPlaybackCaptureConfiguration.Builder(projection)
      .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
      .addMatchingUsage(AudioAttributes.USAGE_GAME)
      .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
      .excludeUid(Process.myUid())
      .build()
    val least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT)
    val r = AudioRecord.Builder()
      .setAudioFormat(format)
      .setBufferSizeInBytes(maxOf(least * 2, RATE * 4 / 5))
      .setAudioPlaybackCaptureConfig(what)
      .build()
    record = r
    if (r.state != AudioRecord.STATE_INITIALIZED) throw IllegalStateException("not initialized")
    r.startRecording()
    if (r.recordingState != AudioRecord.RECORDSTATE_RECORDING) throw IllegalStateException("not recording")
    running = true
    thread = Thread({ read(r) }, "similar-phone-sound").apply { start() }
  }

  private fun read(r: AudioRecord) {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    val part = ShortArray(PART * 2)
    while (running) {
      val n = r.read(part, 0, part.size)
      if (n > 0) mix.write(part, n / 2)
      else if (n < 0) {
        if (running) {
          Log.w(TAG, "the phone's sound stopped coming: $n")
          failed()
        }
        return
      }
    }
  }

  fun stop() {
    running = false
    val r = record ?: return
    record = null
    try {
      r.stop()
    } catch (e: Exception) {
      // It never started.
    }
    // The reading thread leaves its last read before the recorder goes.
    try {
      thread?.join(500)
    } catch (e: InterruptedException) {
      Thread.currentThread().interrupt()
    }
    thread = null
    r.release()
  }

  private companion object {
    const val TAG = "SimilarPhoneSound"
    const val RATE = 48_000
    /** 10 ms of stereo pairs a read. */
    const val PART = 480
  }
}
