package expo.modules.similarphonesound

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS (Telefon sesi, lib/phone-sound): available() on Android 10 and newer; start(texts) asks Android's own consent and
 * answers "on", "refused" (the user said no), "mic" (no microphone permission) or "error"; stop(); set(volume, voice);
 * status(); onStop { why } when it ends by itself ("user": the notification's button, "system": Android, "error").
 */
class SimilarPhoneSoundModule : Module() {
  private class Waiting(val texts: Map<String, String>, val promise: Promise)

  // The consent on screen, or the service starting after it: only touched on the main thread.
  private var waiting: Waiting? = null
  private val main = Handler(Looper.getMainLooper())
  // The service never said a word: whatever it still does must not run on unseen.
  private val late = Runnable {
    PhoneSoundService.started = null
    appContext.reactContext?.let { it.stopService(Intent(it, PhoneSoundService::class.java)) }
    answer("error")
  }

  private fun answer(result: String) {
    main.removeCallbacks(late)
    val w = waiting ?: return
    waiting = null
    w.promise.resolve(result)
  }

  override fun definition() = ModuleDefinition {
    Name("SimilarPhoneSound")

    Events("onStop")

    OnCreate {
      if (supported) PhoneSoundService.stopped = { why -> sendEvent("onStop", mapOf("why" to why)) }
    }

    OnDestroy {
      if (supported) {
        PhoneSoundService.stopped = null
        // The app's screens are gone: nobody could stop it from the app any more.
        appContext.reactContext?.let { it.stopService(Intent(it, PhoneSoundService::class.java)) }
      }
      main.post { answer("error") }
    }

    Function("available") { supported }

    AsyncFunction("start") { texts: Map<String, String>, promise: Promise ->
      val activity = appContext.currentActivity
      if (!supported || activity == null) {
        promise.resolve("error")
        return@AsyncFunction
      }
      if (PhoneSoundService.running) {
        promise.resolve("on")
        return@AsyncFunction
      }
      if (ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        promise.resolve("mic")
        return@AsyncFunction
      }
      // A second tap while the first consent is still open.
      if (waiting != null) {
        promise.resolve("refused")
        return@AsyncFunction
      }
      waiting = Waiting(texts, promise)
      try {
        activity.startActivityForResult(consentIntent(activity), REQUEST)
      } catch (e: Exception) {
        Log.w(TAG, "no consent screen", e)
        answer("error")
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode == REQUEST) {
        val consent = payload.data
        val w = waiting
        val ctx = appContext.reactContext
        if (payload.resultCode != Activity.RESULT_OK || consent == null) answer("refused")
        else if (w == null || ctx == null || !supported) answer("error")
        else {
          PhoneSoundService.started = { why -> answer(if (why == null) "on" else "error") }
          val intent = Intent(ctx, PhoneSoundService::class.java)
            .putExtra(PhoneSoundService.EXTRA_CONSENT, consent)
            .putExtra(PhoneSoundService.EXTRA_TITLE, w.texts["title"])
            .putExtra(PhoneSoundService.EXTRA_TEXT, w.texts["text"])
            .putExtra(PhoneSoundService.EXTRA_STOP, w.texts["stop"])
            .putExtra(PhoneSoundService.EXTRA_CHANNEL, w.texts["channel"])
          try {
            // A plain start, as the room's own service (SimilarRoomServiceModule.start): the app is on screen here.
            ctx.startService(intent)
            main.postDelayed(late, START_MS)
          } catch (e: Exception) {
            Log.w(TAG, "the service not started", e)
            PhoneSoundService.started = null
            answer("error")
          }
        }
      }
    }

    AsyncFunction("stop") {
      if (supported) appContext.reactContext?.let { it.stopService(Intent(it, PhoneSoundService::class.java)) }
      Unit
    }.runOnQueue(Queues.MAIN)

    Function("set") { volume: Double, voice: Boolean ->
      if (supported) {
        PhoneSoundService.mix.volume = volume.toFloat().coerceIn(0f, 1f)
        PhoneSoundService.mix.voice = voice
        main.post { PhoneSoundService.letGo() }
      }
      true
    }

    /** The running notification's words: paused, or going on again. */
    Function("say") { title: String, text: String ->
      if (supported) main.post { PhoneSoundService.say(title, text) }
      true
    }

    Function("status") {
      mapOf(
        "on" to (supported && PhoneSoundService.running),
        "level" to if (supported) PhoneSoundService.mix.takePeak().toDouble() else 0.0,
      )
    }
  }

  /** The whole phone only, where Android would also offer a single app: only that app's sound would come then. */
  private fun consentIntent(ctx: Context): Intent {
    val manager = ctx.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
    else manager.createScreenCaptureIntent()
  }

  private companion object {
    const val TAG = "SimilarPhoneSound"
    const val REQUEST = 47_208
    /** The service answers well within this; else the start failed. */
    const val START_MS = 8_000L
    val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
  }
}
