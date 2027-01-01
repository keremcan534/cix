package expo.modules.similarroomservice

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log

/**
 * While my room camera is wanted (lib/cam-away-phone): the room's service holds the camera type, and the app hears
 *  - `state(held, locked)`: whether the camera may run in the background, and whether the phone is locked. Turned off by its
 *    button counts as locked at once. Dark at the ear during a call is neither: the phone stays awake then;
 *  - `free(front, still)`: one of the two cameras the room uses was let go, at once (`still` false) and again once NO camera
 *    of the phone has been in use for STILL_MS: another app on the back camera closes our front one too on most phones, and
 *    the front one then looks free but won't open. Said again after every such quiet, and back in the app, until that camera
 *    opens. The voice engine doesn't tell that another app took the camera from it, nor does it open it again; a camera that
 *    should be ours and is free says both (lib/livekit-engine).
 * Main thread only.
 */
internal class RoomCamera(
  context: Context,
  private val state: (Boolean, Boolean) -> Unit,
  private val free: (Boolean, Boolean) -> Unit,
) {
  private val app = context.applicationContext
  private val handler = Handler(Looper.getMainLooper())
  private val power = app.getSystemService(Context.POWER_SERVICE) as PowerManager
  private val keyguard = app.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
  private val cameras = app.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
  private var running = false
  private var told: Pair<Boolean, Boolean>? = null
  // The cameras the voice engine opens (the first of each side) → whether it is the front one.
  private val ours = HashMap<String, Boolean>()
  // Seen in use since the start: Android first tells of every camera that is free.
  private val used = HashSet<String>()
  // Every camera of the phone somebody uses now, whoever it is.
  private val busy = HashSet<String>()
  // The room's cameras let go and not opened since.
  private val loose = HashSet<Boolean>()
  private val quiet = Runnable {
    if (running && busy.isEmpty()) loose.toList().forEach { free(it, true) }
  }

  private val screen = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) = look()
  }

  private val use = object : CameraManager.AvailabilityCallback() {
    override fun onCameraUnavailable(cameraId: String) {
      busy.add(cameraId)
      handler.removeCallbacks(quiet)
      val front = ours[cameraId] ?: return
      used.add(cameraId)
      loose.remove(front)
    }

    override fun onCameraAvailable(cameraId: String) {
      busy.remove(cameraId)
      if (!running) return
      val front = ours[cameraId]
      if (front != null && used.remove(cameraId)) {
        loose.add(front)
        free(front, false)
      }
      waitQuiet()
    }
  }

  private fun waitQuiet() {
    handler.removeCallbacks(quiet)
    if (running && loose.isNotEmpty() && busy.isEmpty()) handler.postDelayed(quiet, STILL_MS)
  }

  /** Back in the app: a camera that wouldn't open behind it is offered once more. */
  fun front() {
    look()
    waitQuiet()
  }

  fun start() {
    if (running) return
    running = true
    // Only the system sends these; no export flag is asked for them.
    app.registerReceiver(screen, IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_USER_PRESENT)
    })
    try {
      cameras?.let { m ->
        for (id in m.cameraIdList) {
          val front = when (m.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING)) {
            CameraCharacteristics.LENS_FACING_FRONT -> true
            CameraCharacteristics.LENS_FACING_BACK -> false
            else -> continue
          }
          if (front !in ours.values) ours[id] = front
        }
        m.registerAvailabilityCallback(use, handler)
      }
    } catch (e: Exception) {
      Log.w(TAG, "the cameras are not watched: $e")
    }
    RoomAudioService.cameraChanged = { look() }
    RoomAudioService.cameraWanted = true
    RoomAudioService.instance?.refreshCamera()
    look()
  }

  fun stop() {
    if (!running) return
    running = false
    RoomAudioService.cameraChanged = null
    RoomAudioService.cameraWanted = false
    RoomAudioService.instance?.refreshCamera()
    handler.removeCallbacks(quiet)
    loose.clear()
    used.clear()
    busy.clear()
    try {
      app.unregisterReceiver(screen)
      cameras?.unregisterAvailabilityCallback(use)
    } catch (e: Exception) {
      // Never registered.
    }
  }

  /** Also on the way back to the app, where the lock is over whatever was heard. */
  fun look() {
    if (!running) return
    val now = Pair(RoomAudioService.cameraHeld, !power.isInteractive || keyguard.isKeyguardLocked)
    if (now == told) return
    told = now
    state(now.first, now.second)
  }

  private companion object {
    const val TAG = "SimilarRoomService"
    const val STILL_MS = 1_500L
  }
}
