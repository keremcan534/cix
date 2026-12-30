package expo.modules.similarphotogrid

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS: available() → whether this phone can draw its photo picker inside an app;
 * <PhotoGridView dark accent onPicking onPick onFail />: one tap picks one photo.
 */
class SimilarPhotoGridModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SimilarPhotoGrid")

    Function("available") { PhotoGridView.available() }

    View(PhotoGridView::class) {
      Events("onPicking", "onPick", "onFail")

      Prop("dark") { view: PhotoGridView, dark: Boolean ->
        view.dark = dark
      }

      Prop("accent") { view: PhotoGridView, accent: Int ->
        view.accent = accent
      }

      OnViewDidUpdateProps { view: PhotoGridView ->
        view.open()
      }

      OnViewDestroys { view: PhotoGridView ->
        view.release()
      }
    }
  }
}
