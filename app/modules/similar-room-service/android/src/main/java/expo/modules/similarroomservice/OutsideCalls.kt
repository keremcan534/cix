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
import android.os.SystemClock
import android.util.Log
import java.util.concurrent.Executor

/**
 * Whether the user is on a call outside the app while a room is open (lib/outside-call). No permission is asked:
 *  - the phone's own call by the audio mode: MODE_IN_CALL once it is answered (or dialled); ringing is MODE_RINGTONE;
 *  - another app's call (WhatsApp, Telegram…) by its microphone, as the room holds the call mode those apps use: a
 *    recording that isn't ours, in call quality, or in any quality while a call's sound other than ours plays. A
 *    voice note has neither, and a call that only rings doesn't record. A game with voice chat records just like a call;
 *    unlike one it goes on playing its own sound, while a call hushes music and games. So while our app is away, a
 *    recording beside such a sound is no call (28 Dec 2026: people in a game heard nothing of the room, and their mic
 *    stayed off until they came back).
 * Any other app that holds the microphone in call quality still looks like a call, also while the user is in the room; so
 * the room's banner has "Aramada değilim" (notCall, 30 Dec 2026: someone was shut out of the room on two devices).
 * Android 10 and newer list another app's recording beside ours; an older phone doesn't, so only the phone's own calls
 * are seen there. When our own recording can't be told apart, other apps' calls are not reported. Main thread only.
 */
internal class OutsideCalls(context: Context, private val changed: (Boolean, String) -> Unit) {
  private val audio = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private val sound = RoomSound(audio, handler)
  // The last recordings of ours: one that just stopped may still be in the list for a moment.
  private val ours = ArrayDeque<Int>()
  private var last = false
  // The recordings of the call that was told: they stay a call's to its end, whatever is played during it.
  private val told = HashSet<Int>()
  private var running = false
  private var warned = false
  // The recordings the last look took for a call's.
  private var asCall = emptyList<Int>()
  // Recordings that ran beside a game's or a video's sound → since when.
  private val beside = HashMap<Int, Long>()

  // The user said they are on no call: other apps' recordings are none until all of them have been gone for CLEAR_MS (one
  // that only restarts is the same one), and the phone's own mode is none until it changes.
  private var denied = false
  private var phoneDenied = false
  private var clearing = false
  private val clear = Runnable {
    clearing = false
    denied = false
    look()
  }

  /** Our app is off the screen. On it, music and games that sound are our own. */
  private var away = false
  /** The room's own music plays on in the background (components/room/room-music): one sound that is no game's. */
  private var ownMusic = false

  fun away(on: Boolean) {
    away = on
    look()
  }

  fun ownMusic(on: Boolean) {
    ownMusic = on
    look()
  }

  /** "Aramada değilim": what is taken for a call now is none. The phone's own call is still told after it. */
  fun notCall() {
    if (!running || !last) return
    if (audio.mode == AudioManager.MODE_IN_CALL) phoneDenied = true
    denied = true
    settle()
  }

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
    told.clear()
    beside.clear()
    handler.removeCallbacks(ask)
    handler.removeCallbacks(clear)
    clearing = false
    denied = false
    phoneDenied = false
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
    val phone = phoneCall()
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
    val call = phoneCall() || appCall()
    if (call == last) return
    last = call
    if (call) told.addAll(asCall) else told.clear()
    if (call) sound.keep() else sound.giveBack()
    changed(call, if (call) why() else "")
  }

  /** What made it a call, for the report of "Aramada değilim": the phone's mode, other recordings' sources, call sounds. */
  private fun why(): String = try {
    val recordings = audio.activeRecordingConfigurations.filter { it.clientAudioSessionId !in ours }.joinToString("+") {
      val hushed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && it.isClientSilenced
      "${it.clientAudioSource}${if (hushed) "s" else ""}"
    }
    val sounds = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) -1
    else audio.activePlaybackConfigurations.count { it.audioAttributes.usage == AudioAttributes.USAGE_VOICE_COMMUNICATION }
    "mode ${audio.mode} mics $recordings sounds $sounds ours ${enginePlays()} away $away"
  } catch (e: Throwable) {
    "mode ${audio.mode} $e"
  }

  private fun phoneCall(): Boolean {
    val on = audio.mode == AudioManager.MODE_IN_CALL
    if (!on) phoneDenied = false
    return on && !phoneDenied
  }

  /** Whether other apps' recordings are still no call by the user's word. */
  private fun stillDenied(recording: Boolean): Boolean {
    if (!denied) return false
    if (recording) {
      clearing = false
      handler.removeCallbacks(clear)
    } else if (!clearing) {
      clearing = true
      handler.postDelayed(clear, CLEAR_MS)
    }
    return true
  }

  private fun appCall(): Boolean = try {
    engineSession()?.let { id ->
      if (id !in ours) ours.addLast(id)
      while (ours.size > KEEP) ours.removeFirst()
    }
    val others = audio.activeRecordingConfigurations.filter {
      it.clientAudioSource != MediaRecorder.AudioSource.REMOTE_SUBMIX && it.clientAudioSessionId !in ours
    }
    beside.keys.retainAll(others.map { it.clientAudioSessionId }.toSet())
    val calls = if (stillDenied(others.isNotEmpty())) emptyList() else others.filterNot { game(it.clientAudioSessionId) }
    val on = calls.any { it.clientAudioSource == MediaRecorder.AudioSource.VOICE_COMMUNICATION } || (calls.isNotEmpty() && otherCallSound())
    asCall = if (on) calls.map { it.clientAudioSessionId } else emptyList()
    on
  } catch (e: Throwable) {
    if (!warned) Log.w(TAG, "the engine's sound not read: $e")
    warned = true
    false
  }

  /** Whether the recording `id` is a game's voice chat, or a video's: it runs beside a sound that a call would have hushed. */
  private fun game(id: Int): Boolean {
    if (id in told) return false
    val now = SystemClock.elapsedRealtime()
    if (away && otherSound()) {
      beside.getOrPut(id) { now }
      return true
    }
    // The sound is over. Music is hushed within moments of a call's start; a mic that ran longer beside one is a game's
    // also while it is silent, or while the user comes back to us from it.
    val since = beside[id] ?: return false
    if (now - since >= GAME_MS) return true
    beside.remove(id)
    return false
  }

  /** Another app's game, music or video sounds. */
  private fun otherSound(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val playing = audio.activePlaybackConfigurations.count { it.audioAttributes.usage in SOUNDS }
    return playing > (if (ownMusic) 1 else 0)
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
    const val GAME_MS = 3_000L
    const val CLEAR_MS = 5_000L
    // Unknown: what a sound without a stated use is told as.
    val SOUNDS = intArrayOf(AudioAttributes.USAGE_GAME, AudioAttributes.USAGE_MEDIA, AudioAttributes.USAGE_UNKNOWN)
  }
}
