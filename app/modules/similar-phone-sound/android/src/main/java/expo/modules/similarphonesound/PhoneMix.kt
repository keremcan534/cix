package expo.modules.similarphonesound

import expo.modules.similardenoise.AiDenoise
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs

/**
 * The phone's sound on its way into the mic's frames. The recording thread (PhoneCapture) writes 48 kHz mono samples,
 * WebRTC's audio thread takes them 10 ms at a time and adds them to the voice, after everything that cleans it: the
 * music is never treated as noise, and the voice's own settings stay as they are. One writer and one reader, no locks:
 * the audio thread never waits.
 */
internal class PhoneMix : AiDenoise.After {
  private val ring = FloatArray(SIZE)
  @Volatile private var written = 0L
  /** Everything below but the two wishes is the audio thread's own. */
  private var taken = 0L
  private var flowing = false
  private var gain = 0f
  private var voiceGain = 1f

  /** How loud the phone's sound goes to the room, 0 to 1. */
  @Volatile var volume = 1f
  /** Whether my voice goes along with it. */
  @Volatile var voice = true
  @Volatile private var peak = 0f
  @Volatile private var fresh = true

  /** Before a new recording: nothing left from the one before is heard. */
  fun begin() {
    peak = 0f
    fresh = true
  }

  /** The loudest sample since the last call, 0 to 1: tells whether an app really gives its sound. */
  fun takePeak(): Float {
    val p = peak
    peak = 0f
    return (p / FULL).coerceIn(0f, 1f)
  }

  /** Recording thread: `count` stereo pairs, sent as the mean of both sides (the mic's track is mono). */
  fun write(stereo: ShortArray, count: Int) {
    val from = written
    var top = peak
    for (i in 0 until count) {
      val v = (stereo[2 * i] + stereo[2 * i + 1]) * 0.5f
      ring[((from + i) and MASK).toInt()] = v
      if (abs(v) > top) top = abs(v)
    }
    peak = top
    written = from + count
  }

  /** Audio thread: a 10 ms mic frame, 16-bit sized floats (480 at 48 kHz; fewer when the engine runs slower). */
  override fun frame(numFrames: Int, buffer: ByteBuffer) {
    if (numFrames <= 0 || numFrames > FRAME || !buffer.isDirect || buffer.capacity() < numFrames * 4) return
    buffer.order(ByteOrder.nativeOrder())
    val music = ready()
    val gainTo = if (music) volume else 0f
    // A gap in the sound starts again from silence, so it doesn't click in.
    if (!music) gain = 0f
    val voiceTo = if (voice) 1f else 0f
    val step = FRAME.toFloat() / numFrames
    for (i in 0 until numFrames) {
      val part = (i + 1f) / numFrames
      var v = buffer.getFloat(i * 4) * (voiceGain + (voiceTo - voiceGain) * part)
      if (music) v += ring[((taken + (i * step).toInt()) and MASK).toInt()] * (gain + (gainTo - gain) * part)
      buffer.putFloat(i * 4, v.coerceIn(-FULL, FULL))
    }
    gain = gainTo
    voiceGain = voiceTo
    if (music) taken += FRAME
  }

  /** Whether 10 ms of the phone's sound waits. Kept a little behind the recording, so its bursts leave no gaps. */
  private fun ready(): Boolean {
    val end = written
    if (fresh) {
      fresh = false
      flowing = false
      taken = end
    }
    val waiting = end - taken
    if (!flowing) {
      if (waiting < BEHIND) return false
      flowing = true
      taken = end - BEHIND
      return true
    }
    // The mic was off for a while, or the two clocks ran apart: on from the newest sound.
    if (waiting > MOST) taken = end - BEHIND
    else if (waiting < FRAME) {
      flowing = false
      return false
    }
    return true
  }

  private companion object {
    const val FRAME = 480
    /** About 1.4 s at 48 kHz; a power of two. */
    const val SIZE = 1 shl 16
    const val MASK = (SIZE - 1).toLong()
    /** 60 ms behind the recording; never more than 250 ms. */
    const val BEHIND = 48L * 60
    const val MOST = 48L * 250
    const val FULL = 32767f
  }
}
