package expo.modules.similarroomservice

import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Choreographer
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
 * The frames are counted, not timed: on a slow phone they come late, and a turn without one would apply nothing.
 * Nothing is drawn meanwhile: the window is not on screen. The manager is paused only while the app is really away
 * (lifecycleState): pausing it on screen would stop the screen. Main thread only.
 */
internal class BackgroundFrames(private val react: () -> ReactContext?) {
  private val main = Handler(Looper.getMainLooper())
  private var away = false
  // Frames left in this turn; 0: the manager is paused.
  private var left = 0
  private var clock: Choreographer? = null
  private val open = Runnable { turn() }
  private val frame = Choreographer.FrameCallback { counted() }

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
    clock?.removeFrameCallback(frame)
    if (left > 0 && !onScreen()) manager(false)
    left = 0
  }

  private fun turn() {
    // Back on screen without stop(): React Native has resumed its manager itself, and it stays so.
    if (onScreen()) return stop()
    manager(true)
    left = FRAMES
    clock = Choreographer.getInstance().also { it.postFrameCallback(frame) }
  }

  private fun counted() {
    if (!away) return
    if (onScreen()) return stop()
    left--
    if (left > 0) {
      clock?.postFrameCallback(frame)
      return
    }
    manager(false)
    main.postDelayed(open, EVERY_MS)
  }

  private fun manager(on: Boolean) {
    try {
      val screen = react()?.let { UIManagerHelper.getUIManager(it, UIManagerType.FABRIC) } as? LifecycleEventListener
      if (on) screen?.onHostResume() else screen?.onHostPause()
    } catch (e: Exception) {
      // The changes wait for the way back, as they did before.
      Log.w(TAG, "background frames: $e")
    }
  }

  private fun onScreen() = react()?.lifecycleState == LifecycleState.RESUMED

  private companion object {
    const val TAG = "SimilarRoomService"
    const val EVERY_MS = 1_000L
    // One frame applies what waits, the next ones what that one asked for.
    const val FRAMES = 3
  }
}
