package expo.modules.similarphonesound

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import expo.modules.similardenoise.AiDenoise

/**
 * Runs while the phone's sound goes to the room: Android gives it only to a foreground service of this type, started
 * after the user's consent. Its notification says so and stops it with one tap, from any app. It ends by itself when
 * Android takes the consent back (the status bar's own stop, on some phones the lock screen). Main thread only.
 */
@RequiresApi(Build.VERSION_CODES.Q)
class PhoneSoundService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private var projection: MediaProjection? = null
  private var capture: PhoneCapture? = null
  private var ended = false
  private var words: Intent? = null

  private val taken = object : MediaProjection.Callback() {
    override fun onStop() = finish(WHY_SYSTEM)
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      finish(WHY_USER)
      return START_NOT_STICKY
    }
    val consent = intent?.let { consentOf(it) }
    if (consent == null || projection != null) {
      if (projection == null) stopSelf()
      return START_NOT_STICKY
    }
    try {
      startForeground(NOTIFICATION_ID, build(intent), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
      val p = (getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager).getMediaProjection(Activity.RESULT_OK, consent)
        ?: throw IllegalStateException("no projection")
      projection = p
      p.registerCallback(taken, main)
      mix.begin()
      // Kept before it starts: one that fails half way has its recorder open, and release() closes it.
      val taking = PhoneCapture(p, mix) { main.post { finish(WHY_ERROR) } }
      capture = taking
      taking.start()
      if (!AiDenoise.setAfter(mix)) throw IllegalStateException("the voice engine isn't ready")
      running = true
      words = intent
      shown = this
      answer(null)
    } catch (e: Exception) {
      Log.w(TAG, "the phone's sound not taken", e)
      ended = true
      release()
      stopSelf()
      answer(e)
    }
    return START_NOT_STICKY
  }

  /** The notification's words only: the service and the consent stay as they are. */
  private fun say(title: String, text: String) {
    val w = words ?: return
    if (!running) return
    w.putExtra(EXTRA_TITLE, title).putExtra(EXTRA_TEXT, text)
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, build(w))
  }

  /** Over by itself: the app hears why (onStop). */
  private fun finish(why: String) {
    if (ended) return
    ended = true
    val was = running
    release()
    stopSelf()
    if (was) stopped?.invoke(why)
  }

  private fun release() {
    running = false
    if (shown === this) shown = null
    letGo()
    capture?.stop()
    capture = null
    projection?.let {
      try {
        it.unregisterCallback(taken)
        it.stop()
      } catch (e: Exception) {
        // Already taken back.
      }
    }
    projection = null
  }

  override fun onDestroy() {
    ended = true
    release()
    super.onDestroy()
  }

  @Suppress("DEPRECATION")
  private fun consentOf(intent: Intent): Intent? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) intent.getParcelableExtra(EXTRA_CONSENT, Intent::class.java)
    else intent.getParcelableExtra(EXTRA_CONSENT)

  private fun build(intent: Intent): Notification {
    val title = intent.getStringExtra(EXTRA_TITLE) ?: "Similar Club"
    // Without a sound, but not a "silent" one: Android folds those of an app into one line (the room has its own there),
    // and the stop button would be out of sight.
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(
      NotificationChannel(CHANNEL, intent.getStringExtra(EXTRA_CHANNEL) ?: title, NotificationManager.IMPORTANCE_DEFAULT).apply {
        setShowBadge(false)
        setSound(null, null)
        enableVibration(false)
      },
    )
    val open = packageManager.getLaunchIntentForPackage(packageName)?.apply { flags = Intent.FLAG_ACTIVITY_SINGLE_TOP }
    val tap = open?.let { PendingIntent.getActivity(this, NOTIFICATION_ID, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
    val stop = PendingIntent.getService(this, NOTIFICATION_ID, Intent(this, PhoneSoundService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    // The status bar draws only the icon's shape: the transparent one expo-notifications generates, not the app icon.
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(if (icon != 0) icon else applicationInfo.icon)
      .setContentTitle(title)
      .setContentText(intent.getStringExtra(EXTRA_TEXT) ?: "")
      .setContentIntent(tap)
      .addAction(0, intent.getStringExtra(EXTRA_STOP) ?: "×", stop)
      .setOngoing(true)
      .setGroup(CHANNEL)
      .setOnlyAlertOnce(true)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  companion object {
    private const val TAG = "SimilarPhoneSound"
    private const val CHANNEL = "phone_sound"
    private const val NOTIFICATION_ID = 4208
    private const val ACTION_STOP = "expo.modules.similarphonesound.STOP"
    const val EXTRA_CONSENT = "consent"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_STOP = "stop"
    const val EXTRA_CHANNEL = "channel"
    const val WHY_USER = "user"
    const val WHY_SYSTEM = "system"
    const val WHY_ERROR = "error"

    /** One for the app's life: the volume and "Sesim de gitsin" set before it starts hold. */
    internal val mix = PhoneMix()

    @Volatile var running = false
      private set

    /** The one whose notification is up. Main thread only. */
    private var shown: PhoneSoundService? = null

    internal fun say(title: String, text: String) {
      shown?.say(title, text)
    }

    /**
     * Out of the mic's way once nothing is sent. Not while "Sesim de gitsin" is off: the voice stays silent until the
     * app has turned the mic off and says so (set), or the room would suddenly hear someone who thinks they are silent.
     */
    internal fun letGo() {
      if (!running && mix.voice) AiDenoise.setAfter(null)
    }

    /** The app hears that it ended by itself; null while no app listens. */
    var stopped: ((String) -> Unit)? = null

    /** The start being waited for: null when the sound flows, else what went wrong. */
    var started: ((Exception?) -> Unit)? = null

    private fun answer(e: Exception?) {
      val s = started
      started = null
      s?.invoke(e)
    }
  }
}
