package expo.modules.similarroomservice

import android.Manifest
import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner

/**
 * Keeps a voice room (or a call) alive while the app is in the background: Android stops the mic and may stop the
 * sound of an app without a foreground service. Started while the app is on screen (Android 14 allows a mic service
 * only then), stopped when the room closes. Its notification opens the app. While it runs and the app is in the
 * background, the room may also float over every app as a bubble (RoomBubble).
 * While my camera is on in the room it also holds the camera type, so the camera runs on in the background (RoomCamera);
 * its notification then says so and turns the camera off.
 */
class RoomAudioService : Service() {
  private var wake: PowerManager.WakeLock? = null
  // Wi-Fi at full power with the screen off too: the phone's saving mode drops the room's packets.
  private var wifi: WifiManager.WifiLock? = null
  // Already in the foreground: a refresh (the mic allowed later) that Android refuses keeps the service as it was.
  private var foreground = false
  private var bubble: RoomBubble? = null
  // The app's screens are off (ProcessLifecycleOwner: every activity stopped, a moment after the last one).
  private var away = false
  // The camera type is held: taken only with the app on screen, as Android allows it only then.
  private var camera = false
  private var title = "Similar Club"
  private var text: String? = null
  private val appLife = object : DefaultLifecycleObserver {
    override fun onStart(owner: LifecycleOwner) {
      away = false
      refreshBubble()
      refreshCamera()
    }

    override fun onStop(owner: LifecycleOwner) {
      away = true
      refreshBubble()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    try {
      ProcessLifecycleOwner.get().lifecycle.addObserver(appLife)
    } catch (e: Exception) {
      // No bubble without it; the room plays on.
    }
  }

  /** Shown while the room runs in the background with the setting on and the permission granted; hidden otherwise. */
  fun refreshBubble() {
    val want = foreground && away && bubbleOn
    if (!want) {
      bubble?.hide()
      return
    }
    val b = bubble ?: RoomBubble(this, ::openFromBubble, ::leaveFromBubble).also { bubble = it }
    b.update(bubbleTitle, bubbleCover, bubbleMic)
    if (!b.shown && b.allowed()) b.show()
  }

  /** The camera is wanted, or no longer: its type is taken or let go. One Android refused is tried again back in the app. */
  fun refreshCamera() {
    if (foreground && cameraWanted != camera && (!cameraWanted || !away)) raise()
    cameraChanged?.invoke()
  }

  /** The notification's words only. */
  fun refreshNote() {
    if (!foreground) return
    try {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, build())
    } catch (e: Exception) {
      // It keeps the words it had.
    }
  }

  /** To the foreground with what may run now; false when Android refused every way. */
  private fun raise(): Boolean {
    val notification = build()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      try {
        startForeground(NOTIFICATION_ID, notification)
      } catch (e: Exception) {
        return false
      }
      camera = cameraWanted
      foreground = true
      return true
    }
    // Each type only with its permission (otherwise Android refuses the whole service): then sound only.
    val sound = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    val voice = sound or (if (allowed(Manifest.permission.RECORD_AUDIO)) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0)
    // Android 10 has no camera type and needs none.
    val typed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
    val cam = cameraWanted && (camera || !away) && allowed(Manifest.permission.CAMERA)
    val ways = ArrayList<Pair<Int, Boolean>>()
    if (cam) ways.add(Pair(if (typed) voice or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA else voice, true))
    ways.add(Pair(voice, false))
    // A service that runs is never left without the mic because a refresh was refused.
    if (!foreground && voice != sound) ways.add(Pair(sound, false))
    for ((types, withCamera) in ways) {
      try {
        startForeground(NOTIFICATION_ID, notification, types)
        camera = withCamera
        foreground = true
        return true
      } catch (e: Exception) {
        Log.w(TAG, "service types $types refused: $e")
      }
    }
    return false
  }

  private fun allowed(permission: String) =
    ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

  // Tap: the app comes back (the same way as the notification) and the room opens full screen (the app hears it).
  private fun openFromBubble() {
    bubble?.hide()
    try {
      packageManager.getLaunchIntentForPackage(packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        startActivity(this)
      }
    } catch (e: Exception) {
      // The notification still opens it.
    }
    events?.invoke(EVENT_OPEN)
  }

  // ×: the app leaves the room the same way as its own ×. With no app to hear it (its JS is gone), the room's
  // service just ends, so no voice or mic runs on without a screen.
  private fun leaveFromBubble() {
    val listener = events
    if (listener != null) listener(EVENT_LEAVE) else stopSelf()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_CAMERA_OFF) {
      events?.invoke(EVENT_CAMERA_OFF)
      if (!foreground) stopSelf()
      return START_NOT_STICKY
    }
    title = intent?.getStringExtra(EXTRA_TITLE) ?: "Similar Club"
    text = intent?.getStringExtra(EXTRA_TEXT)
    if (!raise()) {
      // Not allowed right now (e.g. started from the background): nothing to keep alive.
      if (!foreground) stopSelf()
      return START_NOT_STICKY
    }
    cameraChanged?.invoke()
    refreshBubble()
    if (wake == null) {
      wake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "similarclub:room")
        .apply { setReferenceCounted(false); acquire(WAKE_MS) }
      main.postDelayed(wakeAgain, WAKE_AGAIN_MS)
    }
    if (wifi == null) {
      wifi = try {
        // The only kind that also works with the screen off (newer Android gives less of it, and that does no harm).
        @Suppress("DEPRECATION")
        (applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)
          ?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "similarclub:room")
          ?.apply { setReferenceCounted(false); acquire() }
      } catch (e: Exception) {
        // Without it the room plays on as before.
        null
      }
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    main.removeCallbacks(endIfTaskGone)
    main.removeCallbacks(wakeAgain)
    try {
      ProcessLifecycleOwner.get().lifecycle.removeObserver(appLife)
    } catch (e: Exception) {
      // Never added.
    }
    bubble?.hide()
    bubble = null
    foreground = false
    camera = false
    cameraChanged?.invoke()
    wake?.let { if (it.isHeld) it.release() }
    wake = null
    wifi?.let { if (it.isHeld) it.release() }
    wifi = null
    super.onDestroy()
  }

  // The app swiped away from recents: the room ends with it. The process goes too, or the voices and the mic would
  // run on with no screen to stop them; the next start offers the way back into the room.
  // Only when the app's task is really gone, a moment later: Samsung phones (One UI, seen on a Galaxy M33 with
  // Android 16, Dec 2026) also call this when the user just goes Home, and the app then closed at once on every Home
  // press in a room (no crash report: the process ended itself).
  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    Log.i(TAG, "task removed")
    main.removeCallbacks(endIfTaskGone)
    main.postDelayed(endIfTaskGone, TASK_CHECK_MS)
  }

  private val main = Handler(Looper.getMainLooper())
  // A room may stay open longer than one hold of the wake lock: taken again before it ends.
  private val wakeAgain = object : Runnable {
    override fun run() {
      wake?.acquire(WAKE_MS)
      main.postDelayed(this, WAKE_AGAIN_MS)
    }
  }
  private val endIfTaskGone = Runnable {
    if (appTaskAlive()) {
      Log.i(TAG, "task removed, but the app's task is still there: the room plays on")
      return@Runnable
    }
    stopSelf()
    android.os.Process.killProcess(android.os.Process.myPid())
  }

  /** The app still has a task (in recents or on screen). Unsure: true, so the room is never ended by mistake. */
  private fun appTaskAlive(): Boolean =
    try {
      val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      am.appTasks.any { task ->
        try {
          task.taskInfo
          true
        } catch (e: IllegalArgumentException) {
          // This task is gone.
          false
        }
      }
    } catch (e: Exception) {
      true
    }

  // The status bar draws only the icon's shape: the transparent one expo-notifications generates, not the app icon.
  private fun smallIcon(): Int {
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (icon != 0) icon else applicationInfo.icon
  }

  private fun build(): Notification {
    if (cameraNote) return buildCamera()
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // Made again each time: an existing channel only takes the name and description of the language now.
      val words = RoomWords(this)
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, words.channel, NotificationManager.IMPORTANCE_LOW).apply {
          description = words.channelAbout
          setShowBadge(false)
        },
      )
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(smallIcon())
      .setContentTitle(title)
      .setContentText(text ?: RoomWords(this).inRoom)
      .setContentIntent(tap())
      .setOngoing(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  private fun tap(): PendingIntent? =
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      it.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

  // Without a sound, but not a "silent" one as the room's own: Android folds those into one line, and the button would be
  // out of sight (as in PhoneSoundService).
  private fun buildCamera(): Notification {
    val words = RoomWords(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(
        NotificationChannel(CAMERA_CHANNEL, words.cameraChannel, NotificationManager.IMPORTANCE_DEFAULT).apply {
          description = words.cameraChannelAbout
          setShowBadge(false)
          setSound(null, null)
          enableVibration(false)
        },
      )
    }
    val off = PendingIntent.getService(
      this,
      NOTIFICATION_ID,
      Intent(this, RoomAudioService::class.java).setAction(ACTION_CAMERA_OFF),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(this, CAMERA_CHANNEL)
      .setSmallIcon(smallIcon())
      .setContentTitle(title)
      .setContentText(words.cameraOn)
      .setContentIntent(tap())
      .addAction(0, words.cameraOff, off)
      .setOngoing(true)
      .setGroup(CAMERA_CHANNEL)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  companion object {
    private const val TAG = "SimilarRoomService"
    private const val WAKE_MS = 6 * 60 * 60 * 1000L
    private const val WAKE_AGAIN_MS = 5 * 60 * 60 * 1000L
    /** How long after onTaskRemoved the app's task is looked for (a real swipe has removed it by then). */
    private const val TASK_CHECK_MS = 700L
    const val CHANNEL = "room_audio"
    private const val CAMERA_CHANNEL = "room_camera"
    private const val ACTION_CAMERA_OFF = "expo.modules.similarroomservice.CAMERA_OFF"
    const val NOTIFICATION_ID = 4207
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EVENT_OPEN = "open"
    const val EVENT_LEAVE = "leave"
    const val EVENT_CAMERA_OFF = "cameraOff"

    /** The running service (main thread only), to show the bubble's changes at once. */
    var instance: RoomAudioService? = null

    /** The app's JS hears the bubble's tap and ×, and the notification's "Kamerayı kapat" (SimilarRoomServiceModule); null while no app listens. */
    var events: ((String) -> Unit)? = null

    // My room camera, set by the app whether or not the service runs yet (main thread only). `cameraNote`: the others see
    // me now.
    var cameraWanted = false
    var cameraNote = false
    /** RoomCamera hears that the camera type was taken or let go. */
    var cameraChanged: (() -> Unit)? = null
    /** The camera may run on in the background. */
    val cameraHeld get() = instance?.camera == true

    // What the bubble shows, set by the app (SimilarRoomServiceModule.bubble) whether or not the service runs yet.
    var bubbleOn = false
    var bubbleTitle = ""
    var bubbleCover: String? = null
    var bubbleMic = RoomBubble.MIC_NONE
  }
}
