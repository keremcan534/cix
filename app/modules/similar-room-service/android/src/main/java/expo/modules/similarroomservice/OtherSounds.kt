package expo.modules.similarroomservice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.RequiresApi

/**
 * Whether another app plays something short while a room is open in the background: a WhatsApp voice message above all
 * (lib/other-sound; owners, 30 Dec 2026: the room goes quiet while I listen and comes back by itself after it).
 *
 * Android's audio focus tells short from long: an app that plays a message takes the sound for a while (a "transient"
 * loss for us) and gives it back; music and videos take it for good, and beside those the room plays on as before. A
 * loss alone is not enough: a ringing call takes the sound too, and must change nothing in the room until it is answered
 * (OutsideCalls). So a media sound that isn't ours must be heard as well, and the room comes back when that sound is
 * over, even if the other app forgets to give the focus back.
 *
 * The voice library takes the focus when the room opens but tells no one when it is lost, so ours is taken here, when
 * the app leaves the screen, and again once music that took it has been silent for a while; never while another app
 * plays (that would stop its music). Android 8 and newer. Main thread only.
 */
@RequiresApi(Build.VERSION_CODES.O)
internal class OtherSounds(context: Context, private val changed: (Boolean) -> Unit) {
  private val audio = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private var running = false
  private var away = false
  /** The room's own music plays (components/room/room-music): a media sound that is ours. */
  private var ownMusic = false
  private var held = false
  /** The focus is lent: another app took it for a while. */
  private var lent = false
  private var last = false

  private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
    .setAudioAttributes(
      AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build(),
    )
    .setOnAudioFocusChangeListener({ onFocus(it) }, handler)
    .build()

  private val playbacks = object : AudioManager.AudioPlaybackCallback() {
    override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>) = look()
  }

  private val take = Runnable { takeFocus() }
  // One message often follows another at once: the room comes back a moment after the last.
  private var ending = false
  private val over = Runnable {
    ending = false
    tell(false)
  }

  fun start() {
    if (running) return
    running = true
    audio.registerAudioPlaybackCallback(playbacks, handler)
    if (away) away(true)
  }

  fun stop() {
    if (!running) return
    running = false
    handler.removeCallbacks(take)
    forgetEnd()
    audio.unregisterAudioPlaybackCallback(playbacks)
    if (held) audio.abandonAudioFocusRequest(request)
    held = false
    lent = false
    last = false
  }

  fun away(on: Boolean) {
    away = on
    handler.removeCallbacks(take)
    if (!on || !running) return
    takeFocus()
    // A video of ours may still sound while the screen goes away.
    handler.postDelayed(take, AGAIN_MS)
  }

  fun ownMusic(on: Boolean) {
    ownMusic = on
    look()
  }

  private fun takeFocus() {
    if (!running || !away || held || sounding()) return
    held = audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    lent = false
  }

  private fun onFocus(change: Int) {
    when (change) {
      AudioManager.AUDIOFOCUS_GAIN -> lent = false
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> lent = true
      AudioManager.AUDIOFOCUS_LOSS -> {
        held = false
        lent = false
      }
    }
    look()
  }

  private fun look() {
    if (!running) return
    again()
    if (lent && sounding()) {
      forgetEnd()
      tell(true)
    } else if (last && !ending) {
      ending = true
      handler.postDelayed(over, OVER_MS)
    }
  }

  /**
   * Music took the sound for good and has stopped since: ours is taken again, or the next voice message would go
   * unnoticed. Only after a long silence, so a pause between two songs or a loading video isn't cut off.
   */
  private fun again() {
    if (!away || held) return
    handler.removeCallbacks(take)
    if (!sounding()) handler.postDelayed(take, QUIET_MS)
  }

  private fun forgetEnd() {
    ending = false
    handler.removeCallbacks(over)
  }

  private fun tell(on: Boolean) {
    if (on == last) return
    last = on
    changed(on)
  }

  /** A media sound that is not the room's own music. */
  private fun sounding(): Boolean = try {
    audio.activePlaybackConfigurations.count { it.audioAttributes.usage in SOUNDS } > (if (ownMusic) 1 else 0)
  } catch (e: Exception) {
    Log.w(TAG, "the phone's sounds not read: $e")
    false
  }

  private companion object {
    const val TAG = "SimilarRoomService"
    const val AGAIN_MS = 700L
    const val OVER_MS = 800L
    const val QUIET_MS = 10_000L
    // Not a game's: one that takes the sound for a while would keep the room quiet as long as it is played.
    val SOUNDS = intArrayOf(AudioAttributes.USAGE_MEDIA, AudioAttributes.USAGE_UNKNOWN)
  }
}
