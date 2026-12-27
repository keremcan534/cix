package expo.modules.similaradmeasure

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS: src/lib/ad-measure. Every call answers instead of throwing: measuring never gets in the app's way. */
class SimilarAdMeasureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SimilarAdMeasure")

    Function("ready") { appContext.reactContext?.let { TikTokMeasure.ready(it) } ?: false }

    Function("freshInstall") { appContext.reactContext?.let { TikTokMeasure.freshInstall(it) } ?: false }

    AsyncFunction("start") { install: Boolean -> appContext.reactContext?.let { TikTokMeasure.start(it, install) } ?: false }

    AsyncFunction("registration") { TikTokMeasure.registration() }

    AsyncFunction("stop") { TikTokMeasure.stop() }
  }
}
