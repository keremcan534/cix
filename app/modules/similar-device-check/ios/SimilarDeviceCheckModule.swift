import DeviceCheck
import ExpoModulesCore

/// JS: markToken() → Apple's one-time DeviceCheck token for this phone (base64), or nil when Apple gives none (no
/// network, the simulator). Only the server can ask Apple with it (server/api/device-marks.mjs); it holds no id.
public class SimilarDeviceCheckModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SimilarDeviceCheck")

    AsyncFunction("markToken") { (promise: Promise) in
      let device = DCDevice.current
      guard device.isSupported else {
        promise.resolve(nil)
        return
      }
      device.generateToken { token, _ in
        promise.resolve(token?.base64EncodedString())
      }
    }
  }
}
