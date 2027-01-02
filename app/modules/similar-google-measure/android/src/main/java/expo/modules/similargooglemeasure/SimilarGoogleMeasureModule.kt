package expo.modules.similargooglemeasure

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS: src/lib/google-measure. Every call answers instead of throwing: measuring never gets in the app's way. */
class SimilarGoogleMeasureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SimilarGoogleMeasure")

    Function("ready") { appContext.reactContext?.let { GoogleMeasure.ready(it) } ?: false }

    AsyncFunction("allow") { on: Boolean -> appContext.reactContext?.let { GoogleMeasure.allow(it, on) } ?: false }

    AsyncFunction("log") { name: String, kind: String? -> appContext.reactContext?.let { GoogleMeasure.log(it, name, kind) } ?: false }
  }
}
