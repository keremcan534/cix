package expo.modules.similarbeauty

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS (../index.ts): register() → true once the beauty effect is known to WebRTC; configure(values, look, lookStrength):
 * the panel's settings on the camera from its next frame; setZoom(1..3): the picture that much nearer; original(): the picture before the effects; stats();
 * registerMask() → true once the mask is (MaskEffect, right after the beauty effect on my camera);
 * setMask("off" | "eyes" | "mosaic" | "emoji").
 */
class SimilarBeautyModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SimilarBeauty")

    OnCreate {
      BeautyEngine.init(appContext.reactContext)
    }

    Function("register") {
      BeautyEngine.init(appContext.reactContext)
      BeautyEffect.register()
    }

    Function("configure") { values: List<Double>, look: List<Double>, lookStrength: Double ->
      BeautyEngine.configure(values.floats(), look.floats(), lookStrength.toFloat())
    }

    Function("setZoom") { times: Double ->
      BeautyEffect.setZoom(times.toFloat())
    }

    AsyncFunction("original") {
      BeautyEngine.original()
    }

    Function("stats") {
      BeautyEngine.stats()?.map { it.toDouble() }
    }

    Function("registerMask") {
      MaskEffect.register()
    }

    Function("setMask") { kind: String ->
      MaskEffect.setKind(kind)
    }
  }

  private fun List<Double>.floats() = FloatArray(size) { this[it].toFloat() }
}
