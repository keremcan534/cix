package expo.modules.similarroomservice

import android.os.Handler
import android.os.Looper
import android.util.Log
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType

/**
 * Applies the screen's waiting changes while the app is in the background, a few at a time.
 *
 * React Native stops applying them when the app leaves the screen. With a room open our JS goes on there (holdTimers),
 * so every chat line, gift and seat change then waited in queues without a limit, and coming back ran them all at once:
 * the screen froze until Android offered to close the app (ANR, "No focused window": drainPreallocateViewsQueue,
 * dispatchMountItems, NativeAnimatedModule), or the memory ran out first, on strong phones too (Play vitals, versions
 * 1.2.1 to 1.2.5, Dec 2026).
 *
 * About once a second the screen's manager is resumed for a few frames, its own way of catching up, and paused again.
 * Nothing is drawn meanwhile: the window is not on screen. It is paused only while the app is really away
 * (lifecycleState): pausing it on screen would stop the screen. Main thread only.
 */
internal class BackgroundFrames(private val react: () -> ReactContext?) {
  private val main = Handler(Looper.getMainLooper())
  private var away = false
  private var opened = false
  private val open = Runnable { turn(true) }
  private val close = Runnable { turn(false) }

  /** The app left the screen. */
  fun start() {
    if (away) return
    away = true
    main.postDelayed(open, EVERY_MS)
  }

  /** The app is back, or its screen is gone. */
  fun stop() {
    if (!away) return
    away = false
    main.removeCallbacks(open)
    main.removeCallbacks(close)
    if (opened && !onScreen()) set(false)
    opened = false
  }

  private fun turn(on: Boolean) {
    // Back on screen without stop(): React Native has resumed its manager itself, and it stays so.
    if (onScreen()) return stop()
    set(on)
    main.postDelayed(if (on) close else open, if (on) OPEN_MS else EVERY_MS)
  }

  private fun set(on: Boolean) {
    opened = on
    try {
      val manager = react()?.let { UIManagerHelper.getUIManager(it, UIManagerType.FABRIC) } as? LifecycleEventListener
      if (on) manager?.onHostResume() else manager?.onHostPause()
    } catch (e: Exception) {
      // The changes wait for the way back, as they did before.
      Log.w(TAG, "background frames: $e")
    }
  }

  private fun onScreen() = react()?.lifecycleState == LifecycleState.RESUMED

  private companion object {
    const val TAG = "SimilarRoomService"
    const val EVERY_MS = 1_000L
    // Three frames or so: one applies what waits, the next what that one asked for.
    const val OPEN_MS = 50L
  }
}
