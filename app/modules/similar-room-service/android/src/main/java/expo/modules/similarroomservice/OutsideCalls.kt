package expo.modules.similarroomservice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.util.concurrent.Executor

/**
 * Whether the user is on a call outside the app while a room is open (lib/outside-call). No permission is asked:
 *  - the phone's own call by the audio mode: MODE_IN_CALL once it is answered (or dialled); ringing is MODE_RINGTONE;
 *  - another app's call (WhatsApp, Telegram…) by its microphone, as the room holds the call mode those apps use: a
 *    recording that isn't ours, in call quality, or in any quality while a call's sound other than ours plays. A
 *    voice note has neither, and a call that only rings doesn't record.
 * Android 10 and newer list another app's recording beside ours; an older phone doesn't, so only the phone's own calls
 * are seen there. When our own recording can't be told apart, other apps' calls are not reported. Main thread only.
 */
internal class OutsideCalls(context: Context, private val changed: (Boolean) -> Unit) {
  private val audio = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private val sound = RoomSound(audio, handler)
  // The last recordings of ours: one that just stopped may still be in the list for a moment.
  private val ours = ArrayDeque<Int>()
  private var last = false
  private var running = false
  private var warned = false

  private val ask = Runnable { look() }
  // What was seen is told only if it still holds a moment later.
  private val check = Runnable { settle() }
  private var checking = false

  private val recordings = object : AudioManager.AudioRecordingCallback() {
    override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) = look()
  }

  // Android 8 and newer; made only there.
  private var playbacks: AudioManager.AudioPlaybackCallback? = null

  // An AudioManager.OnModeChangedListener, on Android 12 and newer: made only there, so kept without its type.
  private var modes: Any? = null

  fun start() {
    if (running) return
    running = true
    audio.registerAudioRecordingCallback(recordings, handler)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      playbacks = object : AudioManager.AudioPlaybackCallback() {
        override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>) = look()
      }.also { audio.registerAudioPlaybackCallback(it, handler) }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val listener = AudioManager.OnModeChangedListener { look() }
      audio.addOnModeChangedListener(Executor { handler.post(it) }, listener)
      modes = listener
    }
    sound.start()
    look()
  }

  fun stop() {
    if (!running) return
    running = false
    last = false
    handler.removeCallbacks(ask)
    forget()
    sound.stop()
    audio.unregisterAudioRecordingCallback(recordings)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) playbacks?.let { audio.unregisterAudioPlaybackCallback(it) }
    playbacks = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (modes as? AudioManager.OnModeChangedListener)?.let { audio.removeOnModeChangedListener(it) }
    }
    modes = null
  }

  private fun look() {
    if (!running) return
    handler.removeCallbacks(ask)
    // An older phone doesn't tell about its mode, so it is asked.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) handler.postDelayed(ask, ASK_MS)
    val phone = audio.mode == AudioManager.MODE_IN_CALL
    if ((phone || appCall()) == last) {
      forget()
      return
    }
    if (phone) return settle()
    // Never restarted by the next change, or a phone full of changes would never be told.
    if (checking) return
    checking = true
    handler.postDelayed(check, if (last) END_MS else START_MS)
  }

  private fun forget() {
    checking = false
    handler.removeCallbacks(check)
  }

  private fun settle() {
    forget()
    if (!running) return
    val call = audio.mode == AudioManager.MODE_IN_CALL || appCall()
    if (call == last) return
    last = call
    if (call) sound.keep() else sound.giveBack()
    changed(call)
  }

  private fun appCall(): Boolean = try {
    engineSession()?.let { id ->
      if (id !in ours) ours.addLast(id)
      while (ours.size > KEEP) ours.removeFirst()
    }
    val others = audio.activeRecordingConfigurations.filter {
      it.clientAudioSource != MediaRecorder.AudioSource.REMOTE_SUBMIX && it.clientAudioSessionId !in ours
    }
    others.any { it.clientAudioSource == MediaRecorder.AudioSource.VOICE_COMMUNICATION } || (others.isNotEmpty() && otherCallSound())
  } catch (e: Throwable) {
    if (!warned) Log.w(TAG, "the engine's sound not read: $e")
    warned = true
    false
  }

  /** A call's sound plays that is not the room's. */
  private fun otherCallSound(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val playing = audio.activePlaybackConfigurations.count { it.audioAttributes.usage == AudioAttributes.USAGE_VOICE_COMMUNICATION }
    return playing > (if (enginePlays()) 1 else 0)
  }

  private companion object {
    const val TAG = "SimilarRoomService"
    const val KEEP = 8
    const val ASK_MS = 1_000L
    const val START_MS = 400L
    const val END_MS = 1_000L
  }
}
