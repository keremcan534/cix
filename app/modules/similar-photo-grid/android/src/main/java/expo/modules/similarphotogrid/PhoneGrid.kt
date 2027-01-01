package expo.modules.similarphotogrid

import android.annotation.SuppressLint
import android.app.Activity
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.photopicker.EmbeddedPhotoPickerFeatureInfo
import android.widget.photopicker.EmbeddedPhotoPickerProviderFactory
import android.widget.photopicker.EmbeddedPhotoPickerSession
import androidx.annotation.RequiresApi
import androidx.photopicker.embedded.EmbeddedPhotoPickerView
import androidx.photopicker.embedded.ExperimentalPhotoPickerApi

/** The picker's own classes, touched only after [PhotoGridView.available] said yes. */
@SuppressLint("NewApi")
@OptIn(ExperimentalPhotoPickerApi::class)
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
internal object PhoneGrid {
  fun make(activity: Activity, dark: Boolean, accent: Int, onPhoto: (Uri) -> Unit, onFail: (String?) -> Unit): View {
    val info = EmbeddedPhotoPickerFeatureInfo.Builder()
      .setMimeTypes(listOf("image/*"))
      .setMaxSelectionLimit(1)
      .setThemeNightMode(if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
      .apply {
        // A plain 0xFFRRGGBB, not Android's packed color. One it finds too dark or too light it refuses: then its own.
        if (accent != 0) runCatching { setAccentColor(accent.toLong() and 0xFFFFFFFFL) }
      }
      .build()
    return EmbeddedPhotoPickerView(activity).apply {
      addEmbeddedPhotoPickerStateChangeListener(object : EmbeddedPhotoPickerView.EmbeddedPhotoPickerStateChangeListener {
        // In full: folded up it can't be scrolled. (setPickerLaunchedInExpandedState is missing on phones with an older
        // picker, which this module also takes.)
        override fun onSessionOpened(newSession: EmbeddedPhotoPickerSession) = newSession.notifyPhotoPickerExpanded(true)

        override fun onSessionError(throwable: Throwable) = onFail(throwable.toString())

        override fun onUriPermissionGranted(uris: List<Uri>) {
          uris.firstOrNull()?.let(onPhoto)
        }

        override fun onUriPermissionRevoked(uris: List<Uri>) {}

        override fun onSelectionComplete() {}
      })
      setProvider(EmbeddedPhotoPickerProviderFactory.create(activity))
      setEmbeddedPhotoPickerFeatureInfo(info)
    }
  }
}
