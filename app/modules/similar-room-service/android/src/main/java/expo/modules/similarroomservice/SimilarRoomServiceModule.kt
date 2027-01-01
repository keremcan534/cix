package expo.modules.similarroomservice

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS: start(title, text) while a room or a call is open (call it while the app is on screen), stop() after.
 * bubble(on, title, cover, mic): what the room bubble over other apps shows (RoomBubble); its tap and × come back as
 * the onBubble event. canOverlay() / overlaySettings(): the "Diğer uygulamaların üzerinde göster" permission.
 */
class SimilarRoomServiceModule : Module() {
  // The running keep-alive task (lib/webrtc-globals): only touched on the UI thread.
  private var keepAlive: Int? = null

  // Other apps' recordings, watched while a room is open in the background (OtherMics): only touched on the UI thread.
  private var otherMics: OtherMics? = null

  // Calls outside the app, watched while a room is open (OutsideCalls): only touched on the UI thread.
  private var outsideCalls: OutsideCalls? = null

  // Another app's short sounds, watched while a room is open (OtherSounds): only touched on the UI thread.
  private var otherSounds: OtherSounds? = null

  // My camera in the room, while it is wanted (RoomCamera): only touched on the UI thread.
  private var roomCamera: RoomCamera? = null

  // Kept for a watch that starts later: only touched on the UI thread.
  private var away = false
  private var ownMusic = false

  // The screen's changes go on being applied while the app is in the background: only touched on the UI thread.
  private val backgroundFrames = BackgroundFrames { appContext.reactContext?.let { react(it) } }

  private fun react(ctx: Context): ReactContext? =
    (ctx.applicationContext as? ReactApplication)?.reactHost?.currentReactContext ?: ctx as? ReactContext

  /** Android stops the app's timers in the background unless a headless task runs: one runs as long as the service. */
  private fun holdTimers(ctx: Context) {
    UiThreadUtil.runOnUiThread {
      if (keepAlive == null) {
        try {
          react(ctx)?.let {
            keepAlive = HeadlessJsTaskContext.getInstance(it)
              .startTask(HeadlessJsTaskConfig(KEEP_ALIVE_TASK, Arguments.createMap(), 0, true))
          }
        } catch (e: Exception) {
          // The room still plays; only its timers pause in the background, as they did before.
        }
      }
    }
  }

  private fun releaseTimers(ctx: Context) {
    UiThreadUtil.runOnUiThread {
      val task = keepAlive
      keepAlive = null
      if (task != null) react(ctx)?.let { HeadlessJsTaskContext.getInstance(it).finishTask(task) }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("SimilarRoomService")

    Events("onBubble", "onOtherMic", "onOutsideCall", "onOtherSound", "onMicFailed", "onCameraState", "onCameraOff", "onCameraFree")

    OnCreate {
      RoomAudioService.events = { action ->
        if (action == RoomAudioService.EVENT_CAMERA_OFF) sendEvent("onCameraOff", emptyMap<String, Any>())
        else sendEvent("onBubble", mapOf("action" to action))
      }
    }

    // Called on the UI thread, inside the activity's own pause and resume: never posted for later, as a pause that
    // lands after the way back would stop the screen (BackgroundFrames checks for that too).
    OnActivityEntersBackground {
      backgroundFrames.start()
      away = true
      outsideCalls?.away(true)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) otherSounds?.away(true)
    }

    OnActivityEntersForeground {
      backgroundFrames.stop()
      away = false
      roomCamera?.front()
      outsideCalls?.away(false)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) otherSounds?.away(false)
    }

    OnActivityDestroys { backgroundFrames.stop() }

    OnDestroy {
      RoomAudioService.events = null
      // The app starts over in the same process (a changed language): a room left a moment before may not have closed its
      // service yet, and the new start knows nothing of it. The phone was then kept awake with no room open.
      appContext.reactContext?.let { it.stopService(Intent(it, RoomAudioService::class.java)) }
      UiThreadUtil.runOnUiThread {
        backgroundFrames.stop()
        roomCamera?.stop()
        roomCamera = null
        RoomAudioService.cameraNote = false
        otherMics?.stop()
        otherMics = null
        outsideCalls?.stop()
        outsideCalls = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) otherSounds?.stop()
        otherSounds = null
      }
    }

    // While on, onOtherMic { on } says when another app starts and stops recording (lib/mic-yield).
    Function("watchMics") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function false
      UiThreadUtil.runOnUiThread {
        try {
          otherMics?.stop()
          otherMics = if (on) OtherMics(ctx) { busy -> sendEvent("onOtherMic", mapOf("on" to busy)) }.also { it.start() } else null
        } catch (e: Exception) {
          // Not watched: the room's mic goes on as before.
        }
      }
      true
    }

    // While on, the camera may run on in the background; onCameraState { held, locked } and onCameraFree { front, still }
    // (RoomCamera, lib/cam-away-phone).
    Function("roomCamera") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function false
      UiThreadUtil.runOnUiThread {
        try {
          roomCamera?.stop()
          roomCamera = if (on) RoomCamera(
            ctx,
            { held, locked -> sendEvent("onCameraState", mapOf("held" to held, "locked" to locked)) },
            { front, still -> sendEvent("onCameraFree", mapOf("front" to front, "still" to still)) },
          ).also { it.start() } else null
        } catch (e: Exception) {
          // Not held: the camera goes off in the background, as it did before.
        }
      }
      true
    }

    // The others see me: the room's notification says so, with "Kamerayı kapat" (onCameraOff).
    Function("cameraNote") { on: Boolean ->
      UiThreadUtil.runOnUiThread {
        if (RoomAudioService.cameraNote != on) {
          RoomAudioService.cameraNote = on
          RoomAudioService.instance?.refreshNote()
        }
      }
      true
    }

    // While on, onOutsideCall { on, why } says when a phone call or another app's call is answered and when none is left
    // (lib/outside-call).
    Function("watchCalls") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function false
      UiThreadUtil.runOnUiThread {
        try {
          outsideCalls?.stop()
          outsideCalls = if (on) OutsideCalls(ctx) { call, why -> sendEvent("onOutsideCall", mapOf("on" to call, "why" to why)) }.also {
            it.away(away)
            it.ownMusic(ownMusic)
            it.start()
          } else null
        } catch (e: Exception) {
          // Not watched: a call then leaves the room's mic as it was before.
        }
      }
      true
    }

    // "Aramada değilim" on the room's banner: the phone's call mode is no call now; onOutsideCall { on: false } follows.
    Function("notCall") {
      UiThreadUtil.runOnUiThread { outsideCalls?.notCall() }
      true
    }

    // While on, onOtherSound { on } says when another app plays something short (a WhatsApp voice message) and when it is
    // over (lib/other-sound). Nothing is told before Android 8.
    Function("watchSounds") { on: Boolean ->
      val ctx = appContext.reactContext
      if (ctx == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@Function false
      UiThreadUtil.runOnUiThread {
        try {
          otherSounds?.stop()
          otherSounds = if (on) OtherSounds(ctx) { playing -> sendEvent("onOtherSound", mapOf("on" to playing)) }.also {
            it.away(away)
            it.ownMusic(ownMusic)
            it.start()
          } else null
        } catch (e: Exception) {
          // Not watched: the room plays on beside it, as it did before.
        }
      }
      true
    }

    // The room's own music plays (components/room/room-music): OutsideCalls tells it apart from a game's sound.
    Function("ownMusic") { on: Boolean ->
      UiThreadUtil.runOnUiThread {
        ownMusic = on
        outsideCalls?.ownMusic(on)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) otherSounds?.ownMusic(on)
      }
      true
    }

    Function("bubble") { on: Boolean, title: String, cover: String?, mic: String ->
      UiThreadUtil.runOnUiThread {
        RoomAudioService.bubbleOn = on
        RoomAudioService.bubbleTitle = title
        RoomAudioService.bubbleCover = cover
        RoomAudioService.bubbleMic = mic
        RoomAudioService.instance?.refreshBubble()
      }
      true
    }

    Function("canOverlay") {
      val ctx = appContext.reactContext ?: return@Function false
      Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx)
    }

    // The system's own page for this app's overlay permission (the general list where a phone has no per-app page).
    Function("overlaySettings") {
      val ctx = appContext.reactContext ?: return@Function false
      val activity = appContext.currentActivity
      val page = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + ctx.packageName))
      try {
        if (activity != null) activity.startActivity(page)
        else ctx.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (e: Exception) {
        try {
          val all = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
          if (activity != null) activity.startActivity(all) else ctx.startActivity(all.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          true
        } catch (e2: Exception) {
          false
        }
      }
    }

    // The phone saves battery on the app: it may stop it in the background (lib/room-battery).
    Function("batterySaving") {
      val ctx = appContext.reactContext ?: return@Function false
      val power = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return@Function false
      !power.isIgnoringBatteryOptimizations(ctx.packageName)
    }

    // The phone's own page of the app, where its battery setting is.
    Function("appSettings") {
      val ctx = appContext.reactContext ?: return@Function false
      val page = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.packageName))
      try {
        val activity = appContext.currentActivity
        if (activity != null) activity.startActivity(page) else ctx.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (e: Exception) {
        false
      }
    }

    Function("start") { title: String, text: String ->
      val ctx = appContext.reactContext ?: return@Function false
      MicStartGuard.install { sendEvent("onMicFailed", emptyMap<String, Any>()) }
      val intent = Intent(ctx, RoomAudioService::class.java)
        .putExtra(RoomAudioService.EXTRA_TITLE, title)
        .putExtra(RoomAudioService.EXTRA_TEXT, text)
      try {
        // A plain start, not startForegroundService: the app is on screen here, so Android allows it, and the service
        // then goes to the foreground itself. startForegroundService arms a timer that kills the whole app
        // (ForegroundServiceDidNotStartInTimeException, Play vitals 1.2.1) when the service doesn't reach
        // startForeground in time: a busy main thread on a slow phone, a refused foreground start, or stop() coming
        // before the service ran. From the background this throws instead, and the room plays on as without it.
        ctx.startService(intent)
        holdTimers(ctx)
        true
      } catch (e: Exception) {
        false
      }
    }

    // A room or a call is open (lib/webrtc-globals, lib/android-call-mode): put the phone back in call mode, where its
    // echo cancellation works, when something left it in normal mode. A phone call or another app's call keeps its own
    // mode. True when it was put back.
    Function("callMode") {
      val ctx = appContext.reactContext ?: return@Function false
      try {
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (am.mode == AudioManager.MODE_NORMAL) {
          am.mode = AudioManager.MODE_IN_COMMUNICATION
          true
        } else false
      } catch (e: Exception) {
        false
      }
    }

    Function("stop") {
      val ctx = appContext.reactContext ?: return@Function false
      releaseTimers(ctx)
      ctx.stopService(Intent(ctx, RoomAudioService::class.java))
    }
  }

  private companion object {
    const val KEEP_ALIVE_TASK = "SimilarKeepAlive"
  }
}
