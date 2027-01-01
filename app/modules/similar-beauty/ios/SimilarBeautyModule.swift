import ExpoModulesCore

/// JS (../index.ts): register() → true once the beauty effect is known to WebRTC; configure(values, look, lookStrength):
/// the panel's settings on the camera from its next frame; original(): the picture before the effects; stats().
/// The masks (registerMask, setMask) are Android's only.
public class SimilarBeautyModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SimilarBeauty")

    Function("register") { () -> Bool in
      SBBeauty.shared.registerEffect()
    }

    Function("configure") { (values: [Double], look: [Double], lookStrength: Double) in
      SBBeauty.shared.configureValues(
        values.map { NSNumber(value: $0) }, look: look.map { NSNumber(value: $0) }, strength: Float(lookStrength))
    }

    Function("setZoom") { (times: Double) in
      SBBeauty.shared.setZoom(Float(times))
    }

    AsyncFunction("original") { () -> String? in
      SBBeauty.shared.original()
    }

    Function("stats") { () -> [Double]? in
      SBBeauty.shared.stats()?.map { $0.doubleValue }
    }
  }
}
