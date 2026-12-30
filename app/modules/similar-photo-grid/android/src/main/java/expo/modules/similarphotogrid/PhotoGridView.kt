package expo.modules.similarphotogrid

import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ext.SdkExtensions
import android.util.Log
import android.view.View
import android.webkit.MimeTypeMap
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Android's photo picker inside our own sheet. The phone draws it in its own process, so the app needs no photo
 * permission and sees only the photo that was tapped; that also means nothing of ours can stand inside or over it.
 * The tapped photo is copied into the cache at once: the right to read it ends when this view goes.
 *
 * Nothing here names the picker's classes: phones without them read this class too (they are in [PhoneGrid]).
 */
class PhotoGridView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPicking by EventDispatcher<Map<String, Any>>()
  private val onPick by EventDispatcher<Map<String, Any?>>()
  private val onFail by EventDispatcher<Map<String, Any?>>()

  var dark = false
  var accent = 0

  private val main = Handler(Looper.getMainLooper())
  private val files = Executors.newSingleThreadExecutor()
  private var grid: View? = null
  private var taken = false
  private var gone = false

  // React Native doesn't lay out what a native view adds to itself.
  override val shouldUseAndroidLayout = true

  /** Once per view; a changed colour or scheme shows the next time it opens. */
  fun open() {
    if (grid != null || gone) return
    // The picker asks its context for the screen it is on, which only an activity knows.
    val activity = appContext.currentActivity
    if (activity == null || !available()) return fail("unavailable")
    try {
      val made = PhoneGrid.make(activity, dark, accent, ::take, ::fail)
      grid = made
      addView(made, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    } catch (e: Throwable) {
      fail(e.toString())
    }
  }

  fun release() {
    gone = true
    removeAllViews()
    grid = null
    files.shutdown()
  }

  private fun fail(reason: String?) {
    // Closing the sheet ends the picker with an error of its own.
    if (gone) return
    Log.w("PhotoGrid", "the phone's own grid didn't open: $reason")
    // Not from inside the props' own update: the view isn't in place yet.
    main.post { if (!gone) onFail(mapOf("message" to reason)) }
  }

  private fun take(uri: Uri) {
    if (taken || gone) return
    taken = true
    onPicking(emptyMap())
    files.execute {
      val picked = try {
        val resolver = context.contentResolver
        val type = resolver.getType(uri) ?: "image/jpeg"
        val folder = File(context.cacheDir, "PhotoGrid").apply { mkdirs() }
        // The one picked before was made into its own JPEG by now.
        folder.listFiles()?.forEach { it.delete() }
        val file = File(folder, "${UUID.randomUUID()}.${MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"}")
        resolver.openInputStream(uri)!!.use { from -> file.outputStream().use { from.copyTo(it) } }
        mapOf("uri" to Uri.fromFile(file).toString(), "mimeType" to type)
      } catch (e: Throwable) {
        // A photo kept only in the cloud, with no connection. The sheet says so.
        null
      }
      main.post { if (!gone) onPick(picked ?: mapOf("uri" to null)) }
    }
  }

  companion object {
    /** Android 14 with the picker's 15th extension (Google Play updates it on its own), and later. */
    fun available(): Boolean =
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
        SdkExtensions.getExtensionVersion(Build.VERSION_CODES.UPSIDE_DOWN_CAKE) >= 15
  }
}
