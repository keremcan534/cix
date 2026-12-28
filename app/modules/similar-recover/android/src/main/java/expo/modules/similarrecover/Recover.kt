package expo.modules.similarrecover

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import android.util.Log
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.system.exitProcess

/**
 * An error in Android's own drawing code (or any other React Native can't go on from) makes it drop every screen. The
 * process stayed alive with nothing but the splash colour, and nobody was told (28 Dec 2026, docs/CIZIM_HATASI.md).
 *
 * The process now ends with that error, as any Android crash does: Play Console lists it, Sentry too when it is on, and
 * no room, microphone or notification is left behind without a screen. Before that a small screen in a process of its
 * own is asked for (RecoverActivity), which opens the app again: by itself once, and on a second error within QUIET_MS
 * only when the user presses its button.
 */
object Recover {
  private const val TAG = "SimilarRecover"
  private const val PROCESS = ":toparla"
  private const val STORE = "similar-recover"
  private const val LAST = "last"
  private const val QUIET_MS = 10 * 60_000L

  private val handled = AtomicBoolean(false)

  /** Called on whichever thread failed. Doesn't return the first time: the process ends here. */
  internal fun onError(context: Context, error: Exception) {
    // More errors follow while React Native falls apart; the first one is the cause.
    if (!handled.compareAndSet(false, true)) return
    Log.e(TAG, "React Native can't go on", error)
    try {
      // In the background nothing opens by itself: Android refuses it, and the user is elsewhere.
      if (onScreen()) {
        context.startActivity(
          Intent(context, RecoverActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
            .putExtra(RecoverActivity.PID, Process.myPid())
            .putExtra(RecoverActivity.BY_ITSELF, mayOpenByItself(context)),
        )
      }
    } catch (e: Exception) {
      Log.w(TAG, "the app won't open again by itself: $e")
    }
    try {
      Thread.getDefaultUncaughtExceptionHandler()?.uncaughtException(Thread.currentThread(), error)
    } finally {
      Process.killProcess(Process.myPid())
      exitProcess(10)
    }
  }

  private fun onScreen(): Boolean {
    val me = RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(me)
    return me.importance == RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  /** Written to the phone at once, as the process is about to end. Not written: no restart by itself, or it could loop. */
  @SuppressLint("ApplySharedPref")
  private fun mayOpenByItself(context: Context): Boolean {
    val store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    val now = System.currentTimeMillis()
    val last = store.getLong(LAST, 0L)
    // A clock set back gives a negative difference: counted as long ago, and stamped anew.
    return now - last !in 0 until QUIET_MS && store.edit().putLong(LAST, now).commit()
  }

  /** Whether this is RecoverActivity's process: the app itself isn't set up there (plugins/with-recover). */
  @JvmStatic
  fun isOwnProcess(): Boolean =
    try {
      val name = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        Application.getProcessName()
      } else {
        File("/proc/self/cmdline").readText().trim('\u0000', ' ')
      }
      name.endsWith(PROCESS)
    } catch (e: Exception) {
      false
    }
}
